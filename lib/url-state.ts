import type { Mode } from "../components/practice-dialog";
import type { CategoryFilter } from "./question-categories";

export type OverlayView =
  | "practice"
  | "mock"
  | "browse"
  | "memorize"
  | "ranking"
  | "categories"
  | "upload"
  | "account"
  | "verify";

export const OVERLAY_PARAM_KEYS = [
  "view",
  "vbank",
  "vmode",
  "vfilter",
  "vcat",
  "ucourse",
  "utarget",
] as const;

const FILTER_STORAGE_PREFIX = "zhixuan-url-filter:";
const filterMemoryCache = new Map<string, CategoryFilter>();

export function saveEphemeralFilter(filter: CategoryFilter): string {
  const key = filter.id
    ? `${filter.id.slice(0, 40)}`
    : `flt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  filterMemoryCache.set(key, filter);
  try {
    sessionStorage.setItem(`${FILTER_STORAGE_PREFIX}${key}`, JSON.stringify(filter));
  } catch {
    /* ignore storage quota */
  }
  return key;
}

export function loadEphemeralFilter(key: string): CategoryFilter | null {
  if (!key) return null;
  const cached = filterMemoryCache.get(key);
  if (cached) return cached;
  try {
    const raw = sessionStorage.getItem(`${FILTER_STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CategoryFilter;
    if (parsed && Array.isArray(parsed.questionIds)) {
      filterMemoryCache.set(key, parsed);
      return parsed;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function extractBankSlugFromPath(pathname: string): string {
  const m = /^\/banks\/([^/]+)\/?$/.exec(pathname || "");
  if (!m) return "";
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

export function buildUrl(pathname: string, params: URLSearchParams): string {
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export function stripOverlayParams(
  pathname: string,
  searchParams: { toString(): string } | null | undefined,
): string {
  const next = new URLSearchParams(searchParams ? searchParams.toString() : "");
  for (const key of OVERLAY_PARAM_KEYS) {
    next.delete(key);
  }
  return buildUrl(pathname, next);
}

export function withOverlayParams(
  pathname: string,
  searchParams: { toString(): string } | null | undefined,
  overlay: {
    view: OverlayView;
    vbank?: string;
    vmode?: string;
    vfilter?: string;
    vcat?: string;
    ucourse?: string;
    utarget?: string;
  },
): string {
  const next = new URLSearchParams(searchParams ? searchParams.toString() : "");
  for (const key of OVERLAY_PARAM_KEYS) {
    next.delete(key);
  }
  next.set("view", overlay.view);
  const pathBankSlug = extractBankSlugFromPath(pathname);
  if (overlay.vbank && overlay.vbank !== pathBankSlug) {
    next.set("vbank", overlay.vbank);
  }
  if (overlay.vmode) next.set("vmode", overlay.vmode);
  if (overlay.vfilter) next.set("vfilter", overlay.vfilter);
  if (overlay.vcat) next.set("vcat", overlay.vcat);
  if (overlay.ucourse) next.set("ucourse", overlay.ucourse);
  if (overlay.utarget) next.set("utarget", overlay.utarget);
  return buildUrl(pathname, next);
}

export function modeToParam(mode: Mode): "seq" | "random" | "mock" {
  if (mode === "随机练习") return "random";
  if (mode === "模拟考试") return "mock";
  return "seq";
}

export function paramToMode(param: string | null): Mode {
  if (param === "random") return "随机练习";
  if (param === "mock") return "模拟考试";
  return "顺序练习";
}

export function getViewFromUrl(fullUrl: string): string {
  const qIdx = fullUrl.indexOf("?");
  if (qIdx < 0) return "";
  const sp = new URLSearchParams(fullUrl.slice(qIdx + 1));
  return sp.get("view") || "";
}
