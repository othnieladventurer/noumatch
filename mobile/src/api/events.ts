import Constants from "expo-constants";
import { Platform } from "react-native";

import * as session from "../auth/session";

/**
 * Small allowlisted mobile telemetry client.
 *
 * Only aggregate-safe event names and properties are sent. Events carry a
 * stable idempotency key and a server timestamp is added by the API.
 */
const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? "https://api.noumatch.com/api").replace(/\/+$/, "");

type AllowedProperty =
  | "screen"
  | "step"
  | "surface"
  | "decision"
  | "deck_size"
  | "batch"
  | "position"
  | "error_code"
  | "error_type"
  | "endpoint"
  | "method"
  | "status_code"
  | "duration_ms"
  | "push_type"
  | "outcome"
  | "reason_code"
  | "app_state"
  | "is_first_open"
  | "target_type"
  | "retry_count"
  | "network_state";

type EventName =
  | "app_open"
  | "session_start"
  | "session_end"
  | "screen_view"
  | "profile_ready"
  | "discovery_view"
  | "discovery_decision"
  | "discovery_unlock"
  | "app_error"
  | "api_error"
  | "push_received"
  | "push_opened";

export type TelemetryEvent = {
  event_type: EventName;
  idempotency_key: string;
  session_id: string;
  platform: string;
  os_version: string;
  app_version: string;
  app_build: string;
  environment: "release" | "expo_go" | "development";
  client_occurred_at: string;
  properties: Partial<Record<AllowedProperty, string | number | boolean>>;
};

let sessionId = "";
let sequence = 0;
let appSessionStarted = false;
let flushing = false;
const pending: TelemetryEvent[] = [];

function getEnvironment(): "release" | "expo_go" | "development" {
  const constants = Constants as unknown as {
    appOwnership?: string;
    executionEnvironment?: string;
  };
  const ownership = constants.executionEnvironment ?? constants.appOwnership ?? "";
  const isExpoGo = ownership === "storeClient" || ownership === "expo";
  if (isExpoGo) return "expo_go";
  if (typeof __DEV__ !== "undefined" && __DEV__) return "development";
  return "release";
}

function getMeta() {
  const constants = Constants as unknown as {
    expoConfig?: { version?: string; android?: { versionCode?: number }; ios?: { buildNumber?: string } } | null;
    nativeAppVersion?: string | null;
    nativeBuildVersion?: string | null;
  };
  const version =
    constants.nativeAppVersion ??
    constants.expoConfig?.version ??
    "unknown";
  const build =
    constants.nativeBuildVersion ??
    (constants.expoConfig?.android?.versionCode !== undefined
      ? String(constants.expoConfig.android.versionCode)
      : constants.expoConfig?.ios?.buildNumber ?? "");
  return {
    platform: Platform.OS,
    os_version: String(Platform.Version ?? ""),
    app_version: String(version),
    app_build: String(build),
    environment: getEnvironment(),
  };
}

function ensureSessionId(): string {
  if (!sessionId) {
    sessionId = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return sessionId;
}

function makeKey(eventType: EventName): string {
  sequence += 1;
  return `${ensureSessionId()}-${eventType}-${Date.now()}-${sequence}-${Math.random().toString(36).slice(2, 7)}`;
}

async function flush(): Promise<void> {
  if (flushing || pending.length === 0) return;
  const accessToken = await session.getAccessToken().catch(() => null);
  if (!accessToken) return;
  flushing = true;
  const batch = pending.splice(0, 25);
  try {
    const response = await fetch(`${API_BASE_URL}/users/mobile-events/`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ events: batch }),
    });
    if (!response.ok) {
      throw new Error(`Telemetry rejected (${response.status})`);
    }
  } catch {
    // Keep a short retry queue. Telemetry must never break the app.
    if (pending.length < 100) pending.unshift(...batch.slice(0, 25));
  } finally {
    flushing = false;
  }
}

export function trackEvent(
  eventType: EventName,
  properties: Partial<Record<AllowedProperty, string | number | boolean>> = {},
): void {
  try {
    const event: TelemetryEvent = {
      event_type: eventType,
      idempotency_key: makeKey(eventType),
      session_id: ensureSessionId(),
      ...getMeta(),
      client_occurred_at: new Date().toISOString(),
      properties,
    };
    if (pending.length < 100) pending.push(event);
    void flush();
  } catch {
    // Never surface telemetry failures to the user.
  }
}

export function startAppSession(): void {
  if (appSessionStarted) {
    return;
  }
  appSessionStarted = true;
  ensureSessionId();
  trackEvent("app_open", { app_state: "foreground", is_first_open: true });
}

export function trackScreen(screen: string): void {
  trackEvent("screen_view", { screen });
}

export function installGlobalErrorHandler(): void {
  try {
    const errorUtils = (globalThis as unknown as {
      ErrorUtils?: {
        getGlobalHandler?: () => (error: unknown, isFatal?: boolean) => void;
        setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
      };
    }).ErrorUtils;
    if (!errorUtils?.setGlobalHandler) return;
    const previous = errorUtils.getGlobalHandler?.();
    errorUtils.setGlobalHandler((error: unknown) => {
      const name = error instanceof Error ? error.name : "Error";
      trackEvent("app_error", { error_type: name || "Error" });
      if (typeof previous === "function") previous(error);
    });
  } catch {
    // Ignore if the runtime does not expose ErrorUtils.
  }
}
