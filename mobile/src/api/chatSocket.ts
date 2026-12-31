import { API_BASE_URL } from "./client";

/**
 * WebSocket URL for a chat thread. The API base ends with "/api" and starts with
 * http(s); the socket lives at the origin root under "/ws/chat/<id>/".
 */
export function chatSocketUrl(conversationId: number, token: string): string {
  const wsBase = API_BASE_URL.replace(/^http/i, "ws").replace(/\/api$/, "");
  return `${wsBase}/ws/chat/${conversationId}/?token=${encodeURIComponent(token)}`;
}
