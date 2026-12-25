import * as SecureStore from "expo-secure-store";

const ACCESS_KEY = "noumatch.access";
const REFRESH_KEY = "noumatch.refresh";

export async function getAccessToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(ACCESS_KEY);
  } catch {
    // A broken keystore entry must not block the app from opening.
    return null;
  }
}

export async function getRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(REFRESH_KEY);
  } catch {
    return null;
  }
}

export async function saveTokens(tokens: { access: string; refresh?: string | null }): Promise<void> {
  await SecureStore.setItemAsync(ACCESS_KEY, tokens.access);
  if (tokens.refresh) {
    await SecureStore.setItemAsync(REFRESH_KEY, tokens.refresh);
  }
}

export async function clearTokens(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(ACCESS_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
  } catch {
    // Nothing to clear when the store is unavailable.
  }
}
