"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { UserLevelInfo, UserLevelNumber } from "./user-level";

const AVATAR_URL_PATTERN = /^\/api\/ai\/avatars\/[a-zA-Z0-9-]+\.webp$/;

type DirectoryState = {
  avatars: Record<string, string>;
  adminIds: ReadonlySet<string>;
  levels: Record<string, UserLevelInfo>;
};

let state: DirectoryState = { avatars: {}, adminIds: new Set(), levels: {} };
let fetched = false;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getSnapshot() {
  return state;
}

function normalizeLevelEntry(raw: unknown): UserLevelInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const lvl = Number(obj.level);
  if (!Number.isInteger(lvl) || lvl < 1 || lvl > 6) return null;
  return {
    level: lvl as UserLevelNumber,
    title: typeof obj.title === "string" ? obj.title : `Lv.${lvl}`,
    xp: Number(obj.xp) || 0,
    minXp: Number(obj.minXp) || 0,
    nextLevelXp: obj.nextLevelXp === null ? null : Number(obj.nextLevelXp) || null,
    uploads: Number(obj.uploads) || 0,
    merges: Number(obj.merges) || 0,
    practiced: Number(obj.practiced) || 0,
  };
}

export function ensureAvatarDirectoryLoaded(force = false) {
  if (typeof window === "undefined" || (fetched && !force) || inflight) return;
  inflight = fetch("/api/ai/avatars")
    .then((res) => (res.ok ? (res.json() as Promise<{
      avatars?: Record<string, string>;
      adminIds?: string[];
      levels?: Record<string, unknown>;
    }>) : null))
    .then((data) => {
      fetched = true;
      if (!data) return;
      let changed = false;
      const nextAvatars: Record<string, string> = { ...state.avatars };
      if (data.avatars && typeof data.avatars === "object") {
        for (const [id, url] of Object.entries(data.avatars)) {
          if (typeof url === "string" && AVATAR_URL_PATTERN.test(url) && nextAvatars[id] !== url) {
            nextAvatars[id] = url;
            changed = true;
          }
        }
      }
      let nextAdmins = state.adminIds;
      if (Array.isArray(data.adminIds)) {
        const clean = data.adminIds.filter((id): id is string => typeof id === "string" && id.length > 0);
        if (clean.length !== state.adminIds.size || clean.some((id) => !state.adminIds.has(id))) {
          nextAdmins = new Set(clean);
          changed = true;
        }
      }
      const nextLevels: Record<string, UserLevelInfo> = { ...state.levels };
      if (data.levels && typeof data.levels === "object") {
        for (const [id, rawLevel] of Object.entries(data.levels)) {
          const parsed = normalizeLevelEntry(rawLevel);
          if (!parsed) continue;
          const prev = nextLevels[id];
          if (!prev || prev.level !== parsed.level || prev.xp !== parsed.xp) {
            nextLevels[id] = parsed;
            changed = true;
          }
        }
      }
      if (changed) {
        state = { avatars: nextAvatars, adminIds: nextAdmins, levels: nextLevels };
        emit();
      }
    })
    .catch(() => undefined)
    .finally(() => { inflight = null; });
}

export function setCachedAvatar(userId: string | null | undefined, avatarUrl: string | null | undefined) {
  if (!userId) return;
  const valid = typeof avatarUrl === "string" && AVATAR_URL_PATTERN.test(avatarUrl) ? avatarUrl : "";
  if (valid) {
    if (state.avatars[userId] === valid) return;
    state = { ...state, avatars: { ...state.avatars, [userId]: valid } };
    emit();
  } else if (Object.hasOwn(state.avatars, userId)) {
    const next = { ...state.avatars };
    delete next[userId];
    state = { ...state, avatars: next };
    emit();
  }
}

export function setCachedUserLevel(userId: string | null | undefined, levelInfo: UserLevelInfo | null | undefined) {
  if (!userId || !levelInfo) return;
  const prev = state.levels[userId];
  if (prev && prev.level === levelInfo.level && prev.xp === levelInfo.xp) return;
  state = { ...state, levels: { ...state.levels, [userId]: levelInfo } };
  emit();
}

export function useResolvedAvatarUrl(userId?: string | null, explicitUrl?: string | null): string | undefined {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    ensureAvatarDirectoryLoaded();
  }, []);
  if (explicitUrl && AVATAR_URL_PATTERN.test(explicitUrl)) return explicitUrl;
  if (userId && snap.avatars[userId] && AVATAR_URL_PATTERN.test(snap.avatars[userId])) return snap.avatars[userId];
  return undefined;
}

export function useIsAdminUser(userId?: string | null, explicit?: boolean): boolean {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    ensureAvatarDirectoryLoaded();
  }, []);
  if (explicit) return true;
  if (userId && snap.adminIds.has(userId)) return true;
  return false;
}

export function useUserLevel(userId?: string | null): UserLevelInfo | null {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    ensureAvatarDirectoryLoaded();
  }, []);
  if (!userId) return null;
  return snap.levels[userId] || null;
}
