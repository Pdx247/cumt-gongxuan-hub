"use client";

type LiveHandler<T = unknown> = (payload: T) => void;

const KNOWN_EVENTS = [
  "announcement",
  "notification",
  "dm",
  "unread_sync",
  "course_discussion",
  "question_comments",
  "question_meta",
  "issues",
  "banks",
  "vote",
] as const;

export type LiveEventName = (typeof KNOWN_EVENTS)[number];

const listeners = new Map<string, Set<LiveHandler>>();
const revalidateListeners = new Set<() => void>();

let es: EventSource | null = null;
let reconnectTimer: number | null = null;
let retryDelayMs = 1500;
let everConnected = false;
let hiddenAt = 0;
let windowHooksAttached = false;

function emitRevalidate() {
  for (const fn of revalidateListeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

function attachWindowHooks() {
  if (windowHooksAttached || typeof window === "undefined") return;
  windowHooksAttached = true;

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
    } else if (document.visibilityState === "visible") {
      const awayMs = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      if (!es || es.readyState === EventSource.CLOSED) {
        connectNow();
      }
      if (awayMs >= 5000) {
        emitRevalidate();
      }
    }
  });

  window.addEventListener("online", () => {
    if (!es || es.readyState === EventSource.CLOSED) {
      connectNow();
    }
    emitRevalidate();
  });
}

function closeCurrent() {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (es) {
    try { es.close(); } catch { /* ignore */ }
    es = null;
  }
}

function scheduleReconnect() {
  if (typeof window === "undefined") return;
  if (reconnectTimer !== null) return;
  const delay = retryDelayMs;
  retryDelayMs = Math.min(15_000, Math.round(retryDelayMs * 1.6));
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    if (document.visibilityState === "hidden") return;
    connectNow();
  }, delay);
}

function connectNow() {
  if (typeof window === "undefined" || typeof EventSource === "undefined") return;
  closeCurrent();
  attachWindowHooks();

  const source = new EventSource("/api/ai/events", { withCredentials: true });
  es = source;

  source.onopen = () => {
    const isReconnect = everConnected;
    everConnected = true;
    retryDelayMs = 1500;
    if (isReconnect) {
      emitRevalidate();
    }
  };

  source.onerror = () => {
    if (es !== source) return;
    closeCurrent();
    scheduleReconnect();
  };

  for (const name of KNOWN_EVENTS) {
    source.addEventListener(name, (rawEvent) => {
      const set = listeners.get(name);
      if (!set || set.size === 0) return;
      let parsed: unknown = {};
      try {
        parsed = JSON.parse((rawEvent as MessageEvent).data || "{}");
      } catch {
        parsed = {};
      }
      for (const fn of set) {
        try { fn(parsed); } catch { /* ignore */ }
      }
    });
  }
}

function ensureConnected() {
  if (typeof window === "undefined") return;
  attachWindowHooks();
  if (!es || es.readyState === EventSource.CLOSED) {
    connectNow();
  }
}

export function reconnectLiveEvents() {
  if (typeof window === "undefined") return;
  everConnected = false;
  retryDelayMs = 1500;
  connectNow();
}

export function subscribeLiveEvent<T = Record<string, unknown>>(
  eventName: LiveEventName,
  handler: LiveHandler<T>,
): () => void {
  ensureConnected();
  let set = listeners.get(eventName);
  if (!set) {
    set = new Set();
    listeners.set(eventName, set);
  }
  const wrapped = handler as LiveHandler;
  set.add(wrapped);
  return () => {
    set?.delete(wrapped);
  };
}

export function subscribeRevalidate(handler: () => void): () => void {
  ensureConnected();
  revalidateListeners.add(handler);
  return () => {
    revalidateListeners.delete(handler);
  };
}
