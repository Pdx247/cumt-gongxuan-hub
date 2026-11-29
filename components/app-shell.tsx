"use client";

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type Dispatch, type ReactNode, type SetStateAction,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Snackbar } from "@mui/material";
import { Bell, BookOpen, Bookmark, CalendarSearch, Check, CircleDot, Heart, Lock, LogIn, Palette, XCircle } from "lucide-react";
import AccountDialog from "./account-dialog";
import StudentVerifyDialog from "./student-verify-dialog";
import AnnouncementDialog, {
  ANNOUNCEMENT_SESSION_KEY,
  ANNOUNCEMENT_STORAGE_KEY,
  ANNOUNCEMENT_VERSION,
} from "./announcement-dialog";
import TopAnnouncementBar from "./top-announcement-bar";
import { MESSAGES_SYNC_EVENT } from "./messages-page";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import BankUploadDialog from "./bank-upload-dialog";
import BankLeaderboard from "./bank-leaderboard";
import MemorizationDialog from "./memorization-dialog";
import BankBrowseDialog from "./bank-browse-dialog";
import BankCategoriesDialog from "./bank-categories-dialog";
import MockExamDialog from "./mock-exam-dialog";
import DeepSeekChanLive2D from "./deepseek-chan-live2d";
import PracticeDialog, {
  type AppUser, type Course, type Mode, type PracticeRequest, type Study,
} from "./practice-dialog";
import { type ExamLookupResult } from "./exam-lookup";
import { setCachedAvatar } from "../lib/avatar-directory";
import { authenticatedFetch, advanceAuthGeneration, SESSION_EXPIRED_EVENT } from "../lib/authenticated-fetch";
import { reconnectLiveEvents, subscribeLiveEvent, subscribeRevalidate } from "../lib/live-events";
import { type CategoryFilter } from "../lib/question-categories";
import { ADMIN_SKINS, getAdminSkinMeta, normalizeAdminSkin, type AdminSkinId } from "../lib/admin-skins";
import {
  extractBankSlugFromPath,
  getViewFromUrl,
  loadEphemeralFilter,
  modeToParam,
  paramToMode,
  saveEphemeralFilter,
  stripOverlayParams,
  withOverlayParams,
  type OverlayView,
} from "../lib/url-state";

export type BankLayout = "list" | "grid";
export type BankSort = "updated" | "questions" | "name";
type MemorizeRequest = { course: { slug: string; course: string }; categoryFilter?: CategoryFilter | null };

const EMPTY_STUDY: Study = { favorites: [], mistakes: [], answered: 0, correct: 0, lastIndex: {} };

export type AppContextValue = {
  user: AppUser | null;
  authReady: boolean;
  courses: Course[];
  coursesLoaded: boolean;
  study: Study;
  setStudy: Dispatch<SetStateAction<Study>>;
  serverProgress: Record<string, number>;
  examResult: ExamLookupResult | null;
  setExamResult: Dispatch<SetStateAction<ExamLookupResult | null>>;
  myExams: ExamLookupResult | null;
  openStudentVerify: () => void;
  profileRefreshToken: number;
  bankLayout: BankLayout;
  changeBankLayout: (next: BankLayout) => void;
  pushUrl: (href: string, opts?: { scroll?: boolean }) => void;
  replaceUrl: (href: string, opts?: { scroll?: boolean }) => void;
  goBack: (fallbackHref?: string) => void;
  goLibrary: () => void;
  goExams: () => void;
  goRedBlack: () => void;
  goIssues: (bankSlug?: string, openNew?: boolean) => void;
  goSponsor: () => void;
  goFavorites: () => void;
  goMistakes: () => void;
  openBank: (course: { slug: string; course?: string }) => void;
  openOwnProfile: () => void;
  openUserProfile: (target: { id: string; name?: string }) => void;
  openAccount: () => void;
  openUpload: (initialCourse?: string, initialTarget?: string) => void;
  startPractice: (course: { slug: string; course: string }, mode: Mode, categoryFilter?: CategoryFilter | null) => void;
  startUnpracticed: (course: { slug: string; course: string }, unpracticedIds: string[]) => void;
  startMemorize: (course: { slug: string; course: string }, categoryFilter?: CategoryFilter | null) => void;
  startBrowse: (course: { slug: string; course: string }) => void;
  showRanking: (course: Course) => void;
  showCategories: (course: Course) => void;
  handleBankRenamed: (slug: string, nextCourse: string) => void;
  handleBankDeleted: (slug: string) => void;
  logoutFromProfile: () => Promise<void>;
  searchLibrary: (courseName: string) => void;
  showToast: (message: string) => void;
  hangerEligible: boolean;
  hangerActive: boolean;
  toggleHangerMode: () => void;
  adminSkin: AdminSkinId;
  setAdminSkin: (skin: AdminSkinId) => void;
  openAdmin: (slug?: string, tab?: "banks" | "users" | "skins" | "announcement") => void;
  openMessages: (opts?: { tab?: "notifications" | "dm"; peerId?: string }) => void;
  unreadMessageCount: number;
  openAnnouncement: () => void;
  refreshCourses: () => void;
};

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppShell");
  return ctx;
}

export function RequireAuthGate({
  title = "登录后即可查看",
  description = "请登录账号后继续访问此页面，登录后将自动留在本页。",
  children,
}: {
  title?: string;
  description?: string;
  children: (user: AppUser) => ReactNode;
}) {
  const { authReady, user, openAccount, goLibrary } = useApp();

  if (!authReady) {
    return (
      <div className="auth-gate-page">
        <div className="auth-gate-card" role="status">
          <span className="auth-gate-icon"><Lock aria-hidden="true" /></span>
          <h1>正在确认登录状态…</h1>
          <p>请稍候片刻</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="auth-gate-page">
        <div className="auth-gate-card">
          <span className="auth-gate-icon"><Lock aria-hidden="true" /></span>
          <h1>{title}</h1>
          <p>{description}</p>
          <div className="auth-gate-actions">
            <button type="button" className="auth-gate-primary" onClick={openAccount}>
              <LogIn aria-hidden="true" />
              <span>登录 / 注册账号</span>
            </button>
            <button type="button" className="auth-gate-secondary" onClick={goLibrary}>
              返回公开题库
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children(user)}</>;
}

export default function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const searchStr = searchParams ? searchParams.toString() : "";
  const fullUrl = searchStr ? `${pathname}?${searchStr}` : pathname;

  const [courses, setCourses] = useState<Course[]>([]);
  const [coursesLoaded, setCoursesLoaded] = useState(false);
  const [bankLayout, setBankLayout] = useState<BankLayout>("list");
  const [study, setStudy] = useState<Study>(EMPTY_STUDY);
  const [serverProgress, setServerProgress] = useState<Record<string, number>>({});
  const [studyReady, setStudyReady] = useState(false);
  const [uploadSession, setUploadSession] = useState(0);
  const [examResult, setExamResult] = useState<ExamLookupResult | null>(null);
  const [myExams, setMyExams] = useState<ExamLookupResult | null>(null);
  const [authPromptOpen, setAuthPromptOpen] = useState(false);
  const [profileRefreshToken, setProfileRefreshToken] = useState(0);
  const [user, setUser] = useState<AppUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminSkinState, setAdminSkinState] = useState<AdminSkinId>("default");
  const [skinMenuOpen, setSkinMenuOpen] = useState(false);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [toast, setToast] = useState("");
  const skinMenuRef = useRef<HTMLDivElement>(null);

  const currentUser = useRef<AppUser | null>(null);
  const authResolved = useRef(false);
  const pendingAction = useRef<(() => void) | null>(null);
  const activeAction = useRef<(() => void) | null>(null);
  const pathnameRef = useRef(pathname);
  const searchStrRef = useRef(searchStr);
  const fullUrlRef = useRef(fullUrl);
  const navStackRef = useRef<string[]>([fullUrl]);
  const navIndexRef = useRef<number>(0);
  const isPopNavRef = useRef<boolean>(false);
  const isReplaceNavRef = useRef<boolean>(false);

  useEffect(() => {
    const onPopState = () => {
      isPopNavRef.current = true;
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    pathnameRef.current = pathname;
    searchStrRef.current = searchStr;
    fullUrlRef.current = fullUrl;

    const stack = navStackRef.current;
    const idx = navIndexRef.current;

    if (isPopNavRef.current) {
      isPopNavRef.current = false;
      if (idx > 0 && stack[idx - 1] === fullUrl) {
        navIndexRef.current = idx - 1;
      } else if (idx + 1 < stack.length && stack[idx + 1] === fullUrl) {
        navIndexRef.current = idx + 1;
      } else {
        const backIdx = stack.lastIndexOf(fullUrl, Math.max(0, idx - 1));
        if (backIdx >= 0) {
          navIndexRef.current = backIdx;
        } else {
          const fwdIdx = stack.indexOf(fullUrl, idx + 1);
          if (fwdIdx >= 0) {
            navIndexRef.current = fwdIdx;
          } else {
            navStackRef.current = [...stack.slice(0, idx + 1), fullUrl];
            navIndexRef.current = navStackRef.current.length - 1;
          }
        }
      }
      return;
    }

    if (isReplaceNavRef.current) {
      isReplaceNavRef.current = false;
      stack[idx] = fullUrl;
      return;
    }

    if (stack[idx] !== fullUrl) {
      const nextStack = stack.slice(0, idx + 1);
      nextStack.push(fullUrl);
      if (nextStack.length > 80) nextStack.shift();
      navStackRef.current = nextStack;
      navIndexRef.current = nextStack.length - 1;
    }
  }, [pathname, searchStr, fullUrl]);

  const pushUrl = useCallback((href: string, opts?: { scroll?: boolean }) => {
    if (href !== fullUrlRef.current) {
      router.push(href, { scroll: Boolean(opts?.scroll) });
    }
    if (opts?.scroll) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [router]);

  const replaceUrl = useCallback((href: string, opts?: { scroll?: boolean }) => {
    if (href !== fullUrlRef.current) {
      isReplaceNavRef.current = true;
      router.replace(href, { scroll: Boolean(opts?.scroll) });
    }
    if (opts?.scroll) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [router]);

  const goBack = useCallback((fallbackHref = "/") => {
    if (navIndexRef.current > 0) {
      router.back();
    } else {
      pushUrl(fallbackHref, { scroll: true });
    }
  }, [pushUrl, router]);

  const pushOverlay = useCallback((overlay: {
    view: OverlayView;
    vbank?: string;
    vmode?: string;
    vfilter?: string;
    vcat?: string;
    ucourse?: string;
    utarget?: string;
  }) => {
    const nextUrl = withOverlayParams(pathnameRef.current, searchStrRef.current, overlay);
    pushUrl(nextUrl, { scroll: false });
  }, [pushUrl]);

  const loadServerProgress = useCallback(() => {
    if (!currentUser.current) { setServerProgress({}); return; }
    void authenticatedFetch("/api/ai/auth/progress", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() as Promise<{ progress?: Record<string, number> }> : null))
      .then((data) => { if (data?.progress && typeof data.progress === "object") setServerProgress(data.progress); })
      .catch(() => undefined);
  }, []);

  const closeOverlays = useCallback(() => {
    const stripped = stripOverlayParams(pathnameRef.current, searchStrRef.current);
    if (stripped !== fullUrlRef.current) {
      replaceUrl(stripped, { scroll: false });
    }
    loadServerProgress();
    setProfileRefreshToken((count) => count + 1);
  }, [loadServerProgress, replaceUrl]);

  // URL-derived overlay views (single source of truth = URL)
  const activeView = (searchParams?.get("view") || "") as OverlayView | "";
  const urlVbank = searchParams?.get("vbank") || "";
  const urlVmode = searchParams?.get("vmode") || "";
  const urlVfilter = searchParams?.get("vfilter") || "";
  const urlVcat = searchParams?.get("vcat") || "";
  const urlUcourse = searchParams?.get("ucourse") || "";
  const urlUtarget = searchParams?.get("utarget") || "";

  const resolvedBankSlug = urlVbank || extractBankSlugFromPath(pathname);
  const resolvedCourse = useMemo(
    () => (resolvedBankSlug ? courses.find((item) => item.slug === resolvedBankSlug) || null : null),
    [courses, resolvedBankSlug],
  );
  const resolvedCourseRef = useMemo(
    () => resolvedCourse || (resolvedBankSlug ? { slug: resolvedBankSlug, course: resolvedBankSlug } : null),
    [resolvedCourse, resolvedBankSlug],
  );
  const resolvedFilter = useMemo(
    () => (urlVfilter ? loadEphemeralFilter(urlVfilter) : null),
    [urlVfilter],
  );

  const practice = useMemo<PracticeRequest | null>(() => {
    if ((activeView !== "practice" && activeView !== "mock") || !resolvedCourseRef) return null;
    const mode: Mode = activeView === "mock" ? "模拟考试" : paramToMode(urlVmode);
    return {
      course: { slug: resolvedCourseRef.slug, course: resolvedCourseRef.course },
      mode,
      startIndex: 0,
      categoryFilter: resolvedFilter,
    };
  }, [activeView, resolvedCourseRef, urlVmode, resolvedFilter]);

  const browsing = useMemo<{ slug: string; course: string } | null>(() => {
    if (activeView !== "browse" || !resolvedCourseRef) return null;
    return { slug: resolvedCourseRef.slug, course: resolvedCourseRef.course };
  }, [activeView, resolvedCourseRef]);

  const memorizing = useMemo<MemorizeRequest | null>(() => {
    if (activeView !== "memorize" || !resolvedCourseRef) return null;
    return {
      course: { slug: resolvedCourseRef.slug, course: resolvedCourseRef.course },
      categoryFilter: resolvedFilter,
    };
  }, [activeView, resolvedCourseRef, resolvedFilter]);

  const ranking = activeView === "ranking" ? resolvedCourse : null;
  const categoriesCourse = activeView === "categories" ? resolvedCourse : null;
  const uploadOpen = activeView === "upload";
  const accountOpen = authPromptOpen || activeView === "account";
  const studentVerifyOpen = activeView === "verify";

  // Refresh progress whenever browser Back exits a study overlay
  const prevViewRef = useRef<string>(activeView);
  useEffect(() => {
    const prev = prevViewRef.current;
    prevViewRef.current = activeView;
    if (
      (prev === "practice" || prev === "mock" || prev === "memorize" || prev === "browse")
      && activeView !== prev
      && currentUser.current
    ) {
      queueMicrotask(() => {
        loadServerProgress();
        setProfileRefreshToken((count) => count + 1);
      });
    }
  }, [activeView, loadServerProgress]);

  const loadCourses = useCallback(() => fetch("/api/ai/banks", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() as Promise<Course[]> : Promise.reject()))
    .then((items: Course[]) => {
      setCourses(Array.isArray(items) ? items : []);
      setCoursesLoaded(true);
    })
    .catch(() => {
      setCourses([]);
      setCoursesLoaded(true);
    }), []);

  const updateUser = useCallback((next: AppUser | null) => {
    if (currentUser.current?.id !== next?.id) advanceAuthGeneration();
    currentUser.current = next;
    authResolved.current = true;
    setAuthReady(true);
    setUser(next);
    if (next) {
      setCachedAvatar(next.id, next.avatarUrl);
      if (next.isAdmin) {
        let resolved: AdminSkinId = normalizeAdminSkin(next.skin);
        if (!next.skin) {
          try {
            const saved = localStorage.getItem(`zhixuan-admin-skin:${next.id}`);
            if (saved) resolved = normalizeAdminSkin(saved);
            else if (localStorage.getItem(`zhixuan-hanger-mode:${next.id}`) === "1") resolved = "hanger";
          } catch { resolved = "default"; }
        } else {
          try { localStorage.setItem(`zhixuan-admin-skin:${next.id}`, resolved); } catch { /* ignore */ }
        }
        setAdminSkinState(resolved);
      } else {
        setAdminSkinState("default");
      }
      setAuthPromptOpen(false);
      loadServerProgress();
      setProfileRefreshToken((count) => count + 1);
      const action = pendingAction.current;
      pendingAction.current = null;
      action?.();
    } else {
      setAdminSkinState("default");
      setSkinMenuOpen(false);
      setServerProgress({});
      setMyExams(null);
      setAuthPromptOpen(false);
      pendingAction.current = null;
      activeAction.current = null;
      closeOverlays();
      const currentPath = pathnameRef.current;
      if (currentPath !== "/" && currentPath !== "/exams" && currentPath !== "/sponsor" && currentPath !== "/issues" && !currentPath.startsWith("/issues/")) {
        replaceUrl("/", { scroll: true });
      }
    }
  }, [closeOverlays, loadServerProgress, replaceUrl]);

  useEffect(() => {
    let stored = EMPTY_STUDY;
    try { stored = { ...EMPTY_STUDY, ...JSON.parse(localStorage.getItem("zhixuan-study") || "{}") }; } catch { stored = EMPTY_STUDY; }
    let savedLayout: BankLayout = "list";
    try { if (localStorage.getItem("zhixuan-bank-layout") === "grid") savedLayout = "grid"; } catch { savedLayout = "list"; }
    queueMicrotask(() => { setStudy(stored); setStudyReady(true); setBankLayout(savedLayout); });
    void loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    void fetch("/api/ai/auth/me", { signal: controller.signal, cache: "no-store" })
      .then((response) => (response.ok ? response.json() as Promise<{ user: AppUser }> : null))
      .then((data) => {
        if (disposed) return;
        if (data?.user) updateUser(data.user);
        else {
          authResolved.current = true;
          setAuthReady(true);
          if (pendingAction.current) setAuthPromptOpen(true);
        }
      })
      .catch(() => {
        if (!disposed) {
          authResolved.current = true;
          setAuthReady(true);
          if (pendingAction.current) setAuthPromptOpen(true);
        }
      })
      .finally(() => window.clearTimeout(timeout));
    return () => { disposed = true; window.clearTimeout(timeout); controller.abort(); };
  }, [updateUser]);

  useEffect(() => {
    const expire = () => {
      if (!currentUser.current) return;
      pendingAction.current = activeAction.current;
      activeAction.current = null;
      currentUser.current = null;
      advanceAuthGeneration();
      setUser(null);
      setServerProgress({});
      closeOverlays();
      setAuthPromptOpen(true);
      setToast("登录已失效，请重新登录");
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, expire);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expire);
  }, [closeOverlays]);

  useEffect(() => {
    if (studyReady) localStorage.setItem("zhixuan-study", JSON.stringify(study));
  }, [study, studyReady]);

  const changeBankLayout = useCallback((next: BankLayout) => {
    setBankLayout(next);
    try { localStorage.setItem("zhixuan-bank-layout", next); } catch { /* ignore storage errors */ }
  }, []);

  const requireAccount = useCallback((action: () => void) => {
    const open = () => {
      activeAction.current = open;
      action();
    };
    if (!authResolved.current) {
      pendingAction.current = open;
      setToast("正在确认登录状态，请稍候…");
    } else if (!currentUser.current) {
      pendingAction.current = open;
      setAuthPromptOpen(true);
    } else {
      open();
    }
  }, []);

  const closePrivate = useCallback(() => {
    activeAction.current = null;
    loadServerProgress();
    setProfileRefreshToken((count) => count + 1);
    const curView = getViewFromUrl(fullUrlRef.current);
    if (!curView) return;
    const stripped = stripOverlayParams(pathnameRef.current, searchStrRef.current);
    if (navIndexRef.current > 0) {
      const prevUrl = navStackRef.current[navIndexRef.current - 1] || "";
      if (getViewFromUrl(prevUrl) !== curView) {
        router.back();
        return;
      }
      pushUrl(stripped, { scroll: false });
      return;
    }
    replaceUrl(stripped, { scroll: false });
  }, [loadServerProgress, pushUrl, replaceUrl, router]);

  const navigatePublic = useCallback((href: string) => {
    pendingAction.current = null;
    activeAction.current = null;
    setAuthPromptOpen(false);
    pushUrl(href, { scroll: true });
  }, [pushUrl]);

  const goLibrary = useCallback(() => navigatePublic("/"), [navigatePublic]);
  const goExams = useCallback(() => navigatePublic("/exams"), [navigatePublic]);
  const goRedBlack = useCallback(() => navigatePublic("/red-black"), [navigatePublic]);
  const goIssues = useCallback((bankSlug = "", openNew = false) => {
    const params = new URLSearchParams();
    if (bankSlug) params.set("bank", bankSlug);
    if (openNew) params.set("new", "1");
    const qs = params.toString();
    navigatePublic(qs ? `/issues?${qs}` : "/issues");
  }, [navigatePublic]);
  const goSponsor = useCallback(() => navigatePublic("/sponsor"), [navigatePublic]);
  const goFavorites = useCallback(() => requireAccount(() => {
    pushUrl("/favorites", { scroll: true });
  }), [pushUrl, requireAccount]);
  const goMistakes = useCallback(() => requireAccount(() => {
    pushUrl("/mistakes", { scroll: true });
  }), [pushUrl, requireAccount]);

  const openBank = useCallback((course: { slug: string; course?: string }) => {
    if (!course?.slug) return;
    setAuthPromptOpen(false);
    requireAccount(() => {
      pushUrl(`/banks/${encodeURIComponent(course.slug)}`, { scroll: true });
    });
  }, [pushUrl, requireAccount]);

  const openAccount = useCallback(() => {
    if (!authResolved.current) {
      setToast("正在确认登录状态，请稍候…");
      return;
    }
    if (currentUser.current) {
      pushOverlay({ view: "account" });
    } else {
      setAuthPromptOpen(true);
    }
  }, [pushOverlay]);

  const openStudentVerify = useCallback(() => {
    requireAccount(() => pushOverlay({ view: "verify" }));
  }, [pushOverlay, requireAccount]);

  const verifiedStudentId = user?.studentVerification?.studentId || "";
  useEffect(() => {
    if (!verifiedStudentId) {
      queueMicrotask(() => setMyExams(null));
      return;
    }
    const controller = new AbortController();
    void authenticatedFetch("/api/ai/auth/my-exams", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ verified?: boolean; examData?: ExamLookupResult | null }>) : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        const examData = data?.examData || null;
        setMyExams(examData);
        if (examData) {
          setExamResult((prev) => prev || examData);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [verifiedStudentId]);

  const openOwnProfile = useCallback(() => {
    if (!authResolved.current) { setToast("正在确认登录状态，请稍候…"); return; }
    if (!currentUser.current) { setAuthPromptOpen(true); return; }
    pushUrl("/profile", { scroll: true });
  }, [pushUrl]);

  const openUserProfile = useCallback((target: { id: string; name?: string }) => {
    if (!target?.id) return;
    requireAccount(() => {
      const href = target.id === currentUser.current?.id
        ? "/profile"
        : `/u/${encodeURIComponent(target.id)}`;
      pushUrl(href, { scroll: true });
    });
  }, [pushUrl, requireAccount]);

  const openUpload = useCallback((initialCourse = "", initialTarget = "") => {
    setAuthPromptOpen(false);
    requireAccount(() => {
      setUploadSession((count) => count + 1);
      pushOverlay({
        view: "upload",
        ucourse: initialCourse || undefined,
        utarget: initialTarget || undefined,
      });
    });
  }, [pushOverlay, requireAccount]);

  const startPractice = useCallback((course: { slug: string; course: string }, mode: Mode, categoryFilter?: CategoryFilter | null) => {
    requireAccount(() => {
      const filterKey = categoryFilter ? saveEphemeralFilter(categoryFilter) : "";
      if (mode === "模拟考试") {
        pushOverlay({ view: "mock", vbank: course.slug });
      } else {
        pushOverlay({
          view: "practice",
          vbank: course.slug,
          vmode: modeToParam(mode),
          vfilter: filterKey || undefined,
        });
      }
    });
  }, [pushOverlay, requireAccount]);

  const startUnpracticed = useCallback((course: { slug: string; course: string }, unpracticedIds: string[]) => {
    if (!unpracticedIds.length) { setToast("本题库所有题目均已练习完毕"); return; }
    startPractice(course, "顺序练习", {
      id: `unpracticed-${course.slug}-${unpracticedIds.length}`,
      name: "未练/新增题目",
      color: "emerald",
      questionIds: unpracticedIds,
    });
  }, [startPractice]);

  const startMemorize = useCallback((course: { slug: string; course: string }, categoryFilter?: CategoryFilter | null) => {
    requireAccount(() => {
      const filterKey = categoryFilter ? saveEphemeralFilter(categoryFilter) : "";
      pushOverlay({
        view: "memorize",
        vbank: course.slug,
        vfilter: filterKey || undefined,
      });
    });
  }, [pushOverlay, requireAccount]);

  const startBrowse = useCallback((course: { slug: string; course: string }) => {
    requireAccount(() => pushOverlay({ view: "browse", vbank: course.slug }));
  }, [pushOverlay, requireAccount]);

  const showRanking = useCallback((course: Course) => {
    requireAccount(() => pushOverlay({ view: "ranking", vbank: course.slug }));
  }, [pushOverlay, requireAccount]);

  const showCategories = useCallback((course: Course) => {
    requireAccount(() => pushOverlay({ view: "categories", vbank: course.slug }));
  }, [pushOverlay, requireAccount]);

  const logoutFromProfile = useCallback(async () => {
    try {
      const response = await fetch("/api/ai/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      updateUser(null);
      setToast("已退出登录");
    } catch {
      setToast("退出登录失败，请稍后重试");
    }
  }, [updateUser]);

  const searchLibrary = useCallback((courseName: string) => {
    const clean = courseName.trim();
    navigatePublic(clean ? `/?q=${encodeURIComponent(clean)}` : "/");
  }, [navigatePublic]);

  const handleBankRenamed = useCallback((slug: string, nextCourse: string) => {
    setCourses((current) => current.map((item) => (item.slug === slug ? { ...item, course: nextCourse } : item)));
    void loadCourses();
  }, [loadCourses]);

  const handleBankDeleted = useCallback((slug: string) => {
    setCourses((current) => current.filter((item) => item.slug !== slug));
    setServerProgress((current) => {
      if (!Object.hasOwn(current, slug)) return current;
      const next = { ...current };
      delete next[slug];
      return next;
    });
    setStudy((current) => {
      if (!Object.hasOwn(current.lastIndex, slug)) return current;
      const nextLastIndex = { ...current.lastIndex };
      delete nextLastIndex[slug];
      return { ...current, lastIndex: nextLastIndex };
    });
    const encoded = `/banks/${encodeURIComponent(slug)}`;
    if (pathnameRef.current === encoded || pathnameRef.current === `/banks/${slug}`) {
      replaceUrl("/", { scroll: true });
    } else if (resolvedBankSlug === slug) {
      closeOverlays();
    }
    void loadCourses();
  }, [closeOverlays, loadCourses, replaceUrl, resolvedBankSlug]);

  const practicedBankCount = useMemo(() => {
    const activeSlugs = new Set(courses.map((course) => course.slug));
    let count = 0;
    for (const slug of activeSlugs) {
      if ((serverProgress[slug] || 0) > 0 || (study.lastIndex[slug] || 0) > 0) count += 1;
    }
    return count;
  }, [courses, serverProgress, study.lastIndex]);

  const skinEligible = Boolean(user?.isAdmin);
  const adminSkin: AdminSkinId = skinEligible ? adminSkinState : "default";
  const activeSkinMeta = getAdminSkinMeta(adminSkin);
  const hangerEligible = skinEligible;
  const hangerActive = adminSkin === "hanger";

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("hanger-mode");
    if (activeSkinMeta.glass) {
      root.dataset.skin = adminSkin;
      root.classList.add("skin-glass");
    } else {
      delete root.dataset.skin;
      root.classList.remove("skin-glass");
    }
    return () => {
      delete root.dataset.skin;
      root.classList.remove("skin-glass");
      root.classList.remove("hanger-mode");
    };
  }, [adminSkin, activeSkinMeta.glass]);

  useEffect(() => {
    if (!skinMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (skinMenuRef.current && !skinMenuRef.current.contains(event.target as Node)) {
        setSkinMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [skinMenuOpen]);

  const setAdminSkin = useCallback((nextSkin: AdminSkinId) => {
    const current = currentUser.current;
    if (!current?.isAdmin) return;
    const clean = normalizeAdminSkin(nextSkin);
    setAdminSkinState(clean);
    setSkinMenuOpen(false);
    try {
      localStorage.setItem(`zhixuan-admin-skin:${current.id}`, clean);
    } catch { /* ignore */ }
    const meta = getAdminSkinMeta(clean);
    setToast(`已切换皮肤：${meta.name}`);
    void authenticatedFetch("/api/ai/auth/skin", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ skin: clean }),
    }).catch(() => undefined);
  }, []);

  const toggleHangerMode = useCallback(() => {
    setAdminSkin(adminSkin === "hanger" ? "default" : "hanger");
  }, [adminSkin, setAdminSkin]);

  const openAdmin = useCallback((slug = "", tab?: "banks" | "users" | "skins" | "announcement") => {
    if (!currentUser.current?.isAdmin) return;
    const params = new URLSearchParams();
    if (tab && tab !== "banks") params.set("tab", tab);
    if (slug) params.set("bank", slug);
    const qs = params.toString();
    pushUrl(qs ? `/admin?${qs}` : "/admin", { scroll: true });
  }, [pushUrl]);

  const openMessages = useCallback((opts?: { tab?: "notifications" | "dm"; peerId?: string }) => {
    requireAccount(() => {
      const params = new URLSearchParams();
      if (opts?.tab) params.set("tab", opts.tab);
      if (opts?.peerId) params.set("peer", opts.peerId);
      const qs = params.toString();
      const target = qs ? `/messages?${qs}` : "/messages";
      pushUrl(target, { scroll: true });
    });
  }, [pushUrl, requireAccount]);

  // Reconnect SSE stream whenever auth user changes so server binds live push to userId
  useEffect(() => {
    if (!authReady) return;
    reconnectLiveEvents();
  }, [authReady, user?.id]);

  // Live catalog sync when any bank is uploaded, merged, renamed, edited, or deleted
  useEffect(() => {
    const unsubBanks = subscribeLiveEvent("banks", () => {
      void loadCourses();
    });
    const unsubReval = subscribeRevalidate(() => {
      void loadCourses();
      if (currentUser.current) loadServerProgress();
    });
    return () => {
      unsubBanks();
      unsubReval();
    };
  }, [loadCourses, loadServerProgress]);

  useEffect(() => {
    if (!user) {
      queueMicrotask(() => setUnreadMessageCount(0));
      return;
    }
    let disposed = false;
    const fetchUnread = () => {
      void authenticatedFetch("/api/ai/messages/unread-count", { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<{ totalUnread?: number }>) : null))
        .then((data) => {
          if (!disposed && data && typeof data.totalUnread === "number") {
            setUnreadMessageCount(data.totalUnread);
          }
        })
        .catch(() => undefined);
    };
    fetchUnread();
    const unsubNotif = subscribeLiveEvent<{ title?: string }>("notification", (payload) => {
      fetchUnread();
      if (pathnameRef.current !== "/messages" && payload?.title) {
        setToast(`新回复通知：${payload.title}`);
      }
    });
    const unsubDm = subscribeLiveEvent<{ senderId?: string; senderName?: string }>("dm", (payload) => {
      fetchUnread();
      if (
        pathnameRef.current !== "/messages"
        && payload?.senderId
        && payload.senderId !== currentUser.current?.id
      ) {
        setToast(`收到来自 ${payload.senderName || "同学"} 的站内私信`);
      }
    });
    const unsubUnreadSync = subscribeLiveEvent("unread_sync", fetchUnread);
    const unsubReval = subscribeRevalidate(fetchUnread);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") fetchUnread();
    }, 60_000);
    window.addEventListener(MESSAGES_SYNC_EVENT, fetchUnread);
    return () => {
      disposed = true;
      unsubNotif();
      unsubDm();
      unsubUnreadSync();
      unsubReval();
      window.clearInterval(timer);
      window.removeEventListener(MESSAGES_SYNC_EVENT, fetchUnread);
    };
  }, [user]);

  const openAnnouncement = useCallback(() => {
    setAnnouncementOpen(true);
  }, []);

  const dismissAnnouncementForever = useCallback(() => {
    setAnnouncementOpen(false);
    try {
      localStorage.setItem(ANNOUNCEMENT_STORAGE_KEY, ANNOUNCEMENT_VERSION);
      sessionStorage.setItem(ANNOUNCEMENT_SESSION_KEY, ANNOUNCEMENT_VERSION);
    } catch { /* ignore */ }
  }, []);

  const dismissAnnouncementSession = useCallback(() => {
    setAnnouncementOpen(false);
    try {
      sessionStorage.setItem(ANNOUNCEMENT_SESSION_KEY, ANNOUNCEMENT_VERSION);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    let shouldOpen = true;
    try {
      if (
        localStorage.getItem(ANNOUNCEMENT_STORAGE_KEY) === ANNOUNCEMENT_VERSION
        || sessionStorage.getItem(ANNOUNCEMENT_SESSION_KEY) === ANNOUNCEMENT_VERSION
      ) {
        shouldOpen = false;
      }
    } catch {
      shouldOpen = false;
    }
    if (!shouldOpen) return;
    const id = window.setTimeout(() => setAnnouncementOpen(true), 260);
    return () => window.clearTimeout(id);
  }, []);

  const refreshCourses = useCallback(() => {
    void loadCourses();
    setProfileRefreshToken((count) => count + 1);
  }, [loadCourses]);

  const contextValue = useMemo<AppContextValue>(() => ({
    user,
    authReady,
    courses,
    coursesLoaded,
    study,
    setStudy,
    serverProgress,
    examResult,
    setExamResult,
    myExams,
    openStudentVerify,
    profileRefreshToken,
    bankLayout,
    changeBankLayout,
    pushUrl,
    replaceUrl,
    goBack,
    goLibrary,
    goExams,
    goRedBlack,
    goIssues,
    goSponsor,
    goFavorites,
    goMistakes,
    openBank,
    openOwnProfile,
    openUserProfile,
    openAccount,
    openUpload,
    startPractice,
    startUnpracticed,
    startMemorize,
    startBrowse,
    showRanking,
    showCategories,
    handleBankRenamed,
    handleBankDeleted,
    logoutFromProfile,
    searchLibrary,
    showToast: setToast,
    hangerEligible,
    hangerActive,
    toggleHangerMode,
    adminSkin,
    setAdminSkin,
    openAdmin,
    openMessages,
    unreadMessageCount,
    openAnnouncement,
    refreshCourses,
  }), [
    user, authReady, courses, coursesLoaded, study, serverProgress, examResult, myExams, openStudentVerify,
    profileRefreshToken, bankLayout, changeBankLayout, pushUrl, replaceUrl, goBack,
    goLibrary, goExams, goRedBlack, goIssues, goSponsor, goFavorites, goMistakes, openBank,
    openOwnProfile, openUserProfile, openAccount, openUpload, startPractice,
    startUnpracticed, startMemorize, startBrowse, showRanking, showCategories, handleBankRenamed,
    handleBankDeleted, logoutFromProfile, searchLibrary, hangerEligible, hangerActive,
    toggleHangerMode, adminSkin, setAdminSkin, openAdmin, openMessages, unreadMessageCount, openAnnouncement, refreshCourses,
  ]);

  const isLibraryActive = pathname === "/" || pathname.startsWith("/banks/");
  const isExamsActive = pathname === "/exams";
  const isIssuesActive = pathname === "/issues" || pathname.startsWith("/issues/");
  const isSponsorActive = pathname === "/sponsor";
  const isFavoritesActive = pathname === "/favorites";
  const isMistakesActive = pathname === "/mistakes";
  const isSelfProfileActive = pathname === "/profile" || (Boolean(user) && pathname === `/u/${encodeURIComponent(user!.id)}`);

  return (
    <AppContext.Provider value={contextValue}>
      {activeSkinMeta.glass && (
        <div className="skin-glass-stage" aria-hidden="true">
          <div className="skin-glass-orb skin-glass-orb-1" />
          <div className="skin-glass-orb skin-glass-orb-2" />
          <div className="skin-glass-orb skin-glass-orb-3" />
        </div>
      )}
      <div className="site-shell">
        <TopAnnouncementBar
          isAdmin={Boolean(user?.isAdmin)}
          onEdit={() => openAdmin("", "announcement")}
        />
        <header className="site-header">
          <div className="header-inner">
            <button className="brand" onClick={goLibrary}>
              <span>C</span>
              <strong>cumt公选课备考平台</strong>
            </button>
            <nav>
              <button className={isLibraryActive ? "active" : ""} onClick={goLibrary}>公开题库</button>
              <button className={isExamsActive ? "active" : ""} onClick={goExams}>考场查询</button>
              <button className={isFavoritesActive ? "active" : ""} onClick={goFavorites}>收藏夹</button>
              <button className={isMistakesActive ? "active" : ""} onClick={goMistakes}>错题集</button>
              <button className={isIssuesActive ? "active" : ""} onClick={() => goIssues()}>Issue 区</button>
              <button className={isSponsorActive ? "active" : ""} onClick={goSponsor}>赞助支持</button>
              {user?.isAdmin && (
                <button className={pathname === "/admin" ? "active" : ""} onClick={() => openAdmin()}>管理后台</button>
              )}
            </nav>
            <div className="header-right-actions">
              <button
                type="button"
                className={`header-issue-mobile ${isIssuesActive ? "active" : ""}`}
                aria-label="Issue 区"
                onClick={() => goIssues()}
              >
                <CircleDot aria-hidden="true" />
                <span>Issue</span>
              </button>
              <button
                type="button"
                className={`header-sponsor-mobile ${isSponsorActive ? "active" : ""}`}
                aria-label="赞助支持"
                onClick={goSponsor}
              >
                <Heart aria-hidden="true" />
                <span>赞助</span>
              </button>
              {skinEligible && (
                <div className="skin-switcher-wrap" ref={skinMenuRef}>
                  <button
                    type="button"
                    className={`skin-switcher-btn ${activeSkinMeta.glass ? "active" : ""}`}
                    aria-expanded={skinMenuOpen}
                    aria-haspopup="menu"
                    title="管理员皮肤切换"
                    onClick={() => setSkinMenuOpen((open) => !open)}
                  >
                    <Palette aria-hidden="true" />
                    <span>{adminSkin === "default" ? "皮肤" : activeSkinMeta.name}</span>
                    <i className="skin-switcher-dot" style={{ background: activeSkinMeta.accent }} aria-hidden="true" />
                  </button>
                  {skinMenuOpen && (
                    <div className="skin-switcher-menu" role="menu" aria-label="选择管理员皮肤">
                      <div className="skin-switcher-menu-title">管理员专属皮肤</div>
                      {ADMIN_SKINS.map((skin) => (
                        <button
                          key={skin.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={adminSkin === skin.id}
                          className={`skin-switcher-option ${adminSkin === skin.id ? "active" : ""}`}
                          onClick={() => setAdminSkin(skin.id)}
                        >
                          <span
                            className="skin-switcher-swatch"
                            style={{ background: `linear-gradient(135deg, ${skin.orbA}, ${skin.accent})` }}
                          />
                          <span className="skin-switcher-opt-copy">
                            <span>{skin.name}</span>
                            <small>{skin.badge}</small>
                          </span>
                          {adminSkin === skin.id && <Check className="skin-switcher-check" aria-hidden="true" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {user && (
                <button
                  type="button"
                  className={`header-msg-btn ${pathname === "/messages" ? "active" : ""}`}
                  aria-label={unreadMessageCount > 0 ? `消息中心（${unreadMessageCount} 条未读）` : "消息中心"}
                  title="站内消息与回复通知"
                  onClick={() => openMessages()}
                >
                  <Bell aria-hidden="true" />
                  {unreadMessageCount > 0 && (
                    <em className="header-msg-badge">{unreadMessageCount > 99 ? "99+" : unreadMessageCount}</em>
                  )}
                </button>
              )}
              <button
                className="account-button"
                disabled={!authReady}
                aria-label={user ? `个人主页：${user.name}` : authReady ? "登录账号" : "正在确认登录状态"}
                onClick={openOwnProfile}
              >
                <UserAvatar user={user} />
                <b>{user ? <UserDisplayName userId={user.id} name={user.name} /> : (authReady ? "登录" : "确认中…")}</b>
                {user && <UserLevelBadge userId={user.id} size="xs" />}
              </button>
            </div>
          </div>
        </header>

        <main>{children}</main>

        <nav className="mobile-nav">
          <button className={isLibraryActive ? "active" : ""} onClick={goLibrary}>
            <BookOpen /><span>公开题库</span>
          </button>
          <button className={isExamsActive ? "active" : ""} onClick={goExams}>
            <CalendarSearch /><span>查考场</span>
          </button>
          <button className={isFavoritesActive ? "active" : ""} onClick={goFavorites}>
            <Bookmark /><span>收藏</span>
          </button>
          <button className={isMistakesActive ? "active" : ""} onClick={goMistakes}>
            <XCircle /><span>错题</span>
          </button>
          <button
            className={isSelfProfileActive ? "active" : ""}
            disabled={!authReady}
            aria-label={user ? `个人主页：${user.name}` : "登录账号"}
            onClick={openOwnProfile}
          >
            <UserAvatar user={user} size={21} /><span>我的</span>
          </button>
        </nav>

        {authReady && user && categoriesCourse && (
          <BankCategoriesDialog
            key={`${categoriesCourse.slug}:${user.id}`}
            course={categoriesCourse}
            selectedCategoryId={urlVcat || null}
            onSelectCategory={(catId) => {
              if (catId) {
                pushOverlay({ view: "categories", vbank: categoriesCourse.slug, vcat: catId });
              } else if (
                navIndexRef.current > 0
                && getViewFromUrl(navStackRef.current[navIndexRef.current - 1] || "") === "categories"
              ) {
                router.back();
              } else {
                replaceUrl(
                  withOverlayParams(pathnameRef.current, searchStrRef.current, {
                    view: "categories",
                    vbank: categoriesCourse.slug,
                  }),
                  { scroll: false },
                );
              }
            }}
            onClose={closePrivate}
            onPracticeCategory={(course, filter) => startPractice(course, "顺序练习", filter)}
            onMemorizeCategory={(course, filter) => startMemorize(course, filter)}
            onViewUser={openUserProfile}
            onToast={setToast}
          />
        )}

        {authReady && user && ranking && (
          <BankLeaderboard
            key={`${ranking.slug}:${user.id}`}
            course={ranking}
            user={user}
            onClose={closePrivate}
            onLogin={openAccount}
            onPractice={() => startPractice(ranking, "顺序练习")}
            onPracticeUnpracticed={(ids) => startUnpracticed(ranking, ids)}
            onViewUser={openUserProfile}
          />
        )}

        {authReady && user && practice && practice.mode === "模拟考试" && (
          <MockExamDialog
            key={`${practice.course.slug}:mock:${user.id}`}
            course={practice.course}
            favorites={study.favorites}
            onToggleFavorite={(questionId) => {
              const nextFav = !study.favorites.includes(questionId);
              setStudy((old) => ({
                ...old,
                favorites: old.favorites.includes(questionId)
                  ? old.favorites.filter((id) => id !== questionId)
                  : [...old.favorites, questionId],
              }));
              void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(practice.course.slug)}/questions/${encodeURIComponent(questionId)}/favorite`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ favorited: nextFav }),
              }).catch(() => undefined);
            }}
            onExamComplete={({ answered, correct, wrongIds, correctIds }) => {
              setStudy((old) => ({
                ...old,
                answered: old.answered + answered,
                correct: old.correct + correct,
                mistakes: [...new Set([...old.mistakes.filter((id) => !correctIds.includes(id)), ...wrongIds])],
              }));
              setProfileRefreshToken((count) => count + 1);
            }}
            onProgressSynced={() => {
              loadServerProgress();
              setProfileRefreshToken((count) => count + 1);
            }}
            onClose={closePrivate}
            onToast={setToast}
          />
        )}

        {authReady && user && practice && practice.mode !== "模拟考试" && (
          <PracticeDialog
            key={`${practice.course.slug}:${practice.mode}:${practice.categoryFilter?.id || "all"}:${user.id}`}
            practice={practice}
            study={study}
            user={user}
            onLogin={openAccount}
            onStudy={setStudy}
            onClose={closePrivate}
            onViewUser={openUserProfile}
            onToast={setToast}
          />
        )}

        {authReady && user && browsing && (
          <BankBrowseDialog
            key={`browse:${browsing.slug}:${user.id}`}
            course={browsing}
            user={user}
            favorites={study.favorites}
            mistakes={study.mistakes}
            onToggleFavorite={(questionId) => setStudy((old) => ({
              ...old,
              favorites: old.favorites.includes(questionId)
                ? old.favorites.filter((id) => id !== questionId)
                : [...old.favorites, questionId],
            }))}
            onMergeFavorites={(ids) => setStudy((old) => {
              const merged = [...new Set([...old.favorites, ...ids])];
              return merged.length === old.favorites.length ? old : { ...old, favorites: merged };
            })}
            onLogin={openAccount}
            onViewUser={openUserProfile}
            onClose={closePrivate}
            onToast={setToast}
          />
        )}

        {authReady && user && memorizing && (
          <MemorizationDialog
            key={`${memorizing.course.slug}:${memorizing.categoryFilter?.id || "all"}:${user.id}`}
            course={memorizing.course}
            categoryFilter={memorizing.categoryFilter}
            user={user}
            onClose={closePrivate}
            onLogin={openAccount}
            onToast={setToast}
            onAttempt={(questionId, correct) => setStudy((old) => ({
              ...old,
              answered: old.answered + 1,
              correct: old.correct + (correct ? 1 : 0),
              mistakes: correct
                ? old.mistakes.filter((id) => id !== questionId)
                : [...new Set([...old.mistakes, questionId])],
            }))}
          />
        )}

        {authReady && user && (
          <BankUploadDialog
            key={`${uploadSession}:${urlUcourse}:${urlUtarget}`}
            open={uploadOpen}
            user={user}
            courses={courses}
            initialCourseName={urlUcourse}
            initialTargetSlug={urlUtarget}
            onLogin={openAccount}
            onClose={closePrivate}
            onRefresh={() => { void loadCourses(); setProfileRefreshToken((count) => count + 1); }}
            onComplete={(message) => {
              void loadCourses();
              closePrivate();
              setToast(message);
            }}
          />
        )}

        <AccountDialog
          key={user?.id || "guest"}
          open={accountOpen}
          user={user}
          courses={courses}
          practicedBankCount={practicedBankCount}
          onUser={updateUser}
          onClose={() => {
            setAuthPromptOpen(false);
            if (!currentUser.current) pendingAction.current = null;
            if (activeView === "account") closePrivate();
          }}
          onToast={setToast}
          onBankRenamed={handleBankRenamed}
          onBankDeleted={handleBankDeleted}
          onOpenCourse={(course) => openBank(course)}
          onOpenUpload={() => openUpload()}
          onOpenStudentVerify={() => {
            setAuthPromptOpen(false);
            pushOverlay({ view: "verify" });
          }}
        />

        <StudentVerifyDialog
          open={studentVerifyOpen}
          user={user}
          myExams={myExams}
          onClose={closePrivate}
          onVerified={(nextUser, examData) => {
            updateUser(nextUser);
            setMyExams(examData);
            if (examData) setExamResult(examData);
          }}
          onGoExams={goExams}
          onToast={setToast}
        />

        <AnnouncementDialog
          open={announcementOpen}
          onDismissForever={dismissAnnouncementForever}
          onDismissSession={dismissAnnouncementSession}
          onGoIssues={() => {
            dismissAnnouncementSession();
            goIssues();
          }}
          onGoSponsor={() => {
            dismissAnnouncementSession();
            goSponsor();
          }}
          onOpenUpload={() => {
            dismissAnnouncementSession();
            openUpload();
          }}
        />

        {authReady && user?.isSuperAdmin && (
          <DeepSeekChanLive2D
            courses={courses}
            activeSlug={
              practice?.course.slug
              || memorizing?.course.slug
              || browsing?.slug
              || (pathname === "/admin" ? (searchParams?.get("bank") || "") : "")
              || extractBankSlugFromPath(pathname)
            }
          />
        )}

        <Snackbar open={!!toast} autoHideDuration={2600} onClose={() => setToast("")} message={toast} />
      </div>
    </AppContext.Provider>
  );
}
