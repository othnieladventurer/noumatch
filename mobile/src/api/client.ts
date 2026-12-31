import * as session from "../auth/session";
import { trackEvent } from "./events";

// The Django API mounts every app under /api/ (api/urls.py), so the base URL
// already includes the prefix and request paths start at "/users/...".
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? "https://api.noumatch.com/api").replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

/** Account restriction info the API returns with code `account_restricted` or `account_limited`. */
export type AccountRestrictionNotice = {
  code: "account_restricted" | "account_limited";
  actionType?: string;
  actionTypeLabel?: string;
  reason?: string;
  expiresAt?: string | null;
};

type AccountNoticeListener = (notice: AccountRestrictionNotice) => void;

const accountNoticeListeners = new Set<AccountNoticeListener>();

export function subscribeAccountNotice(listener: AccountNoticeListener): () => void {
  accountNoticeListeners.add(listener);
  return () => {
    accountNoticeListeners.delete(listener);
  };
}

function emitAccountNotice(data: unknown): void {
  if (!data || typeof data !== "object") return;
  const record = data as Record<string, unknown>;
  const rawCode = record.code;
  const detailText = `${typeof record.detail === "string" ? record.detail : ""} ${typeof record.error === "string" ? record.error : ""}`;
  // Auth failures (401/403) can carry only a message; map them back to the same code.
  const blockedByAuth =
    /account (is |was )?restricted/i.test(detailText) ||
    /user is inactive/i.test(detailText) ||
    /user account is disabled/i.test(detailText);
  const code: AccountRestrictionNotice["code"] | null =
    rawCode === "account_restricted" || rawCode === "account_limited"
      ? rawCode
      : rawCode === "user_inactive" || blockedByAuth
        ? "account_restricted"
        : null;
  if (!code) return;
  const restriction =
    record.restriction && typeof record.restriction === "object"
      ? (record.restriction as Record<string, unknown>)
      : record;
  const notice: AccountRestrictionNotice = {
    code,
    actionType: typeof restriction.action_type === "string" ? restriction.action_type : undefined,
    actionTypeLabel:
      typeof restriction.action_type_label === "string" ? restriction.action_type_label : undefined,
    reason: typeof restriction.reason === "string" ? restriction.reason : undefined,
    expiresAt: typeof restriction.expires_at === "string" ? restriction.expires_at : null,
  };
  accountNoticeListeners.forEach((listener) => {
    try {
      listener(notice);
    } catch {
      // A broken listener must not break API error handling.
    }
  });
}

/** Returns the API error `code` (e.g. `account_limited`) when present. */
export function apiErrorCode(error: unknown): string | null {
  if (error instanceof ApiError && error.data && typeof error.data === "object") {
    const code = (error.data as Record<string, unknown>).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  auth?: boolean;
};

function buildHeaders(accessToken: string | null, body: unknown): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (body !== undefined && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
  return headers;
}

function send(path: string, options: RequestOptions, accessToken: string | null): Promise<Response> {
  const body = options.body;
  const payload =
    body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body);

  return fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    headers: buildHeaders(accessToken, body),
    body: payload,
  });
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function apiErrorMessage(error: unknown, fallback = "Une erreur est survenue. Réessayez."): string {
  if (error instanceof ApiError) {
    const data = error.data;
    if (data && typeof data === "object") {
      const record = data as Record<string, unknown>;
      if (record.code === "account_restricted") {
        return "Votre compte est restreint. Contactez le support pour un examen.";
      }
      if (record.code === "account_limited") {
        return "Votre compte est limité : cette action n'est pas disponible pour le moment.";
      }
      if (typeof record.detail === "string") return record.detail;
      if (typeof record.error === "string") return record.error;
      if (typeof record.message === "string") return record.message;
      for (const value of Object.values(record)) {
        if (Array.isArray(value) && typeof value[0] === "string") return value[0];
        if (typeof value === "string") return value;
      }
    }
  }
  return fallback;
}

let refreshInFlight: Promise<string | null> | null = null;

export function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refresh = await session.getRefreshToken();
      if (!refresh) return null;

      // The API rotates refresh tokens and blacklists the used one,
      // so the freshly returned pair must replace the stored one.
      const response = await send(
        "/users/token/refresh/",
        { method: "POST", body: { refresh } },
        null,
      );

      if (!response.ok) {
        // A restricted account fails the refresh with a 403; tell the app so it
        // can show the "Compte restreint" screen instead of a plain error.
        emitAccountNotice(await parseBody(response));
        await session.clearTokens();
        return null;
      }

      const data = (await parseBody(response)) as { access?: string; refresh?: string } | null;
      if (!data?.access) {
        await session.clearTokens();
        return null;
      }

      await session.saveTokens({ access: data.access, refresh: data.refresh ?? null });
      return data.access;
    })().finally(() => {
      refreshInFlight = null;
    });
  }

  return refreshInFlight;
}

export async function request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const auth = options.auth !== false;
  const startedAt = Date.now();
  const endpoint = path.split("?")[0];
  const method = options.method ?? "GET";
  let accessToken = auth ? await session.getAccessToken() : null;
  let response: Response;
  try {
    response = await send(path, options, accessToken);

    if (response.status === 401 && auth) {
      const nextToken = await refreshAccessToken();
      if (nextToken) {
        accessToken = nextToken;
        response = await send(path, options, accessToken);
      }
    }
  } catch (error) {
    trackEvent("api_error", {
      endpoint,
      method,
      status_code: 0,
      duration_ms: Date.now() - startedAt,
      error_code: "network_error",
    });
    throw error;
  }

  const data = await parseBody(response);

  if (!response.ok) {
    emitAccountNotice(data);
    if (response.status >= 500 && auth) {
      trackEvent("api_error", {
        endpoint,
        method,
        status_code: response.status,
        duration_ms: Date.now() - startedAt,
      });
    }
    const message =
      data && typeof data === "object" && typeof (data as Record<string, unknown>).detail === "string"
        ? String((data as Record<string, unknown>).detail)
        : `Erreur ${response.status}`;
    throw new ApiError(message, response.status, data);
  }

  return data as T;
}
