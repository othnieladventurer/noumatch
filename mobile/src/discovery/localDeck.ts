import * as SecureStore from "expo-secure-store";

import type { UserProfile } from "../api/app";

const INITIAL_LIMIT = 20;
const MAX_LIMIT = 40;
const UNLOCK_SIZE = 5;
const ACTIONS_PER_UNLOCK = 3;
const LIKE_LIMIT = 10;
const DURATION_MS = 24 * 60 * 60 * 1000;

type SavedDeck = {
  ids: number[];
  expiresAt: number;
  lastOrder: number[];
  seenIds: number[];
  decisionIds: number[];
  likesUsed: number;
};

function deckKey(viewerId: number) {
  return `noumatch.discoveryDeck.v1.${viewerId}`;
}

async function readDeck(viewerId: number): Promise<SavedDeck | null> {
  try {
    const raw = await SecureStore.getItemAsync(deckKey(viewerId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDeck>;
    if (!Array.isArray(parsed.ids) || typeof parsed.expiresAt !== "number") return null;
    return {
      ids: parsed.ids.filter((id): id is number => Number.isInteger(id)),
      expiresAt: parsed.expiresAt,
      lastOrder: Array.isArray(parsed.lastOrder) ? parsed.lastOrder : [],
      seenIds: Array.isArray(parsed.seenIds) ? parsed.seenIds : [],
      decisionIds: Array.isArray(parsed.decisionIds) ? parsed.decisionIds : [],
      likesUsed: Number.isInteger(parsed.likesUsed) ? parsed.likesUsed! : 0,
    };
  } catch {
    return null;
  }
}

async function saveDeck(viewerId: number, deck: SavedDeck) {
  try {
    await SecureStore.setItemAsync(deckKey(viewerId), JSON.stringify(deck));
  } catch {
    // Keep the feed usable if device storage is unavailable.
  }
}

export async function canUseLocalLike(viewerId: number): Promise<boolean> {
  const saved = await readDeck(viewerId);
  return !saved || saved.expiresAt <= Date.now() || saved.likesUsed < LIKE_LIMIT;
}

export async function recordLocalDiscoveryDecision(viewerId: number, profileId: number, like: boolean) {
  const saved = await readDeck(viewerId);
  if (!saved || saved.expiresAt <= Date.now()) return;
  if (saved.ids.includes(profileId) && !saved.decisionIds.includes(profileId)) {
    saved.decisionIds.push(profileId);
  }
  if (like) saved.likesUsed += 1;
  await saveDeck(viewerId, saved);
}

function shuffle(ids: number[]): number[] {
  const result = [...ids];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

/** Local limit for Expo Go while the hosted API still returns uncapped pages. */
export async function loadLocalDiscoveryDeck(viewerId: number, candidates: UserProfile[], unlock = false) {
  const now = Date.now();
  let saved = await readDeck(viewerId);

  if (!saved || saved.expiresAt <= now) {
    const seen = new Set(saved?.seenIds ?? []);
    const fresh = shuffle(candidates.map((profile) => profile.id).filter((id) => !seen.has(id)));
    const previous = shuffle(candidates.map((profile) => profile.id).filter((id) => seen.has(id)));
    const ids = [...fresh, ...previous].slice(0, INITIAL_LIMIT);
    saved = {
      ids,
      expiresAt: now + DURATION_MS,
      lastOrder: [],
      seenIds: [...new Set([...(saved?.seenIds ?? []), ...ids])].slice(-200),
      decisionIds: [],
      likesUsed: 0,
    };
  } else if (saved.ids.length < INITIAL_LIMIT) {
    const existing = new Set(saved.ids);
    const fresh = shuffle(candidates.map((profile) => profile.id).filter((id) => !existing.has(id)));
    const additions = fresh.slice(0, INITIAL_LIMIT - saved.ids.length);
    saved.ids = [...saved.ids, ...additions];
    saved.seenIds = [...new Set([...saved.seenIds, ...additions])].slice(-200);
  }

  const unlockedBatches = Math.max(0, Math.floor((saved.ids.length - INITIAL_LIMIT) / UNLOCK_SIZE));
  const actionsNeeded = Math.max(0, (unlockedBatches + 1) * ACTIONS_PER_UNLOCK - saved.decisionIds.length);
  if (unlock && actionsNeeded === 0 && saved.ids.length < MAX_LIMIT) {
    const existing = new Set(saved.ids);
    const additions = shuffle(candidates.map((profile) => profile.id).filter((id) => !existing.has(id)))
      .slice(0, Math.min(UNLOCK_SIZE, MAX_LIMIT - saved.ids.length));
    saved.ids = [...saved.ids, ...additions];
    saved.seenIds = [...new Set([...saved.seenIds, ...additions])].slice(-200);
  }

  const byId = new Map(candidates.map((profile) => [profile.id, profile]));
  let order = shuffle(saved.ids.filter((id) => byId.has(id)));
  if (order.length > 1 && order.every((id, index) => id === saved.lastOrder[index])) {
    order = [...order.slice(1), order[0]];
  }
  saved.lastOrder = order;

  await saveDeck(viewerId, saved);

  const nextBatch = Math.max(0, Math.floor((saved.ids.length - INITIAL_LIMIT) / UNLOCK_SIZE));

  return {
    profiles: order.map((id) => byId.get(id)!).filter(Boolean),
    deckSize: saved.ids.length,
    resetAt: new Date(saved.expiresAt).toISOString(),
    dailyLimit: MAX_LIMIT,
    actionsTaken: saved.decisionIds.length,
    actionsNeeded: Math.max(0, (nextBatch + 1) * ACTIONS_PER_UNLOCK - saved.decisionIds.length),
  };
}
