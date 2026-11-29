"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  RefreshCw,
  Square,
  Terminal,
  Trash2,
  Wallet,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import type { Course } from "./practice-dialog";
import DeepSeekMarkdown from "./deepseek-markdown";

type ToolStep = {
  id: string;
  name: string;
  label: string;
  argsPreview?: string;
  status: "running" | "done" | "error";
  summary?: string;
  durationMs?: number;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  meta?: string;
  tools?: ToolStep[];
};

type AgentMode = "agent" | "reasoner";

type ConversationSummary = {
  id: string;
  slug: string;
  title: string;
  mode: AgentMode;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
};

type BalanceInfo = {
  currency: string;
  totalBalance: string;
  grantedBalance: string;
  toppedUpBalance: string;
};

type BalanceState = {
  isAvailable: boolean;
  balances: BalanceInfo[];
  fetchedAt: string;
};

type Live2DCoreModel = {
  setParameterValueById?: (id: string, value: number) => void;
};

type Live2DRenderer = {
  useHighPrecisionMask?: (flag: boolean) => void;
  setClippingMaskBufferSize?: (size: number) => void;
};

type Live2DModelInstance = {
  width: number;
  height: number;
  x: number;
  y: number;
  anchor: { set: (x: number, y?: number) => void };
  scale: { set: (x: number, y?: number) => void };
  focus: (x: number, y: number) => void;
  expression?: (name?: string | number) => Promise<boolean>;
  motion?: (group: string, index?: number) => Promise<boolean>;
  destroy: (options?: Record<string, boolean>) => void;
  internalModel?: {
    coreModel?: Live2DCoreModel;
    renderer?: Live2DRenderer;
  };
};

type PixiTickerLike = {
  add: (fn: () => void) => void;
  remove: (fn: () => void) => void;
};

type PixiAppInstance = {
  stage: { addChild: (child: unknown) => void };
  ticker: PixiTickerLike;
  destroy: (removeView?: boolean, options?: Record<string, boolean>) => void;
};

type PixiNamespace = {
  Application: new (options: Record<string, unknown>) => PixiAppInstance;
  Ticker?: unknown;
  live2d?: {
    Live2DModel: {
      registerTicker?: (ticker: unknown) => void;
      from: (source: string, options?: Record<string, unknown>) => Promise<Live2DModelInstance>;
    };
  };
};

declare global {
  interface Window {
    PIXI?: PixiNamespace;
    Live2DCubismCore?: unknown;
  }
}

const VENDOR_SCRIPTS = [
  "/live2d/vendor/live2dcubismcore.min.js?v=5",
  "/live2d/vendor/pixi7.min.js",
  "/live2d/vendor/unsafe-eval7.min.js",
  "/live2d/vendor/cubism4-ls8.min.js",
] as const;

const MODEL_URL = "/live2d/deepseek-chan/model-v2.model3.json";
const STAGE_WIDTH = 250;
const STAGE_HEIGHT = 310;
const DESKTOP_MEDIA_QUERY = "(min-width: 960px) and (pointer: fine)";
const LAYOUT_STORAGE_KEY = "dsh_live2d_layout_v1";

let runtimePromise: Promise<PixiNamespace> | null = null;

function subscribeDesktopViewport(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia(DESKTOP_MEDIA_QUERY);
  mq.addEventListener("change", onStoreChange);
  return () => mq.removeEventListener("change", onStoreChange);
}

function getDesktopSnapshot() {
  return typeof window !== "undefined" && window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

function getDesktopServerSnapshot() {
  return false;
}

function readSavedLayout(): { panelWidth: number; panelHeight: number; sidebarWidth: number } {
  const defaults = { panelWidth: 780, panelHeight: 620, sidebarWidth: 224 };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<typeof defaults>;
    return {
      panelWidth: Number.isFinite(parsed.panelWidth) ? Math.min(1160, Math.max(540, Number(parsed.panelWidth))) : defaults.panelWidth,
      panelHeight: Number.isFinite(parsed.panelHeight) ? Math.min(920, Math.max(440, Number(parsed.panelHeight))) : defaults.panelHeight,
      sidebarWidth: Number.isFinite(parsed.sidebarWidth) ? Math.min(360, Math.max(160, Number(parsed.sidebarWidth))) : defaults.sidebarWidth,
    };
  } catch {
    return defaults;
  }
}

function saveLayout(layout: { panelWidth: number; panelHeight: number; sidebarWidth: number }) {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch { /* ignore */ }
}

function loadScriptSequential(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-live2d-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "1") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`加载 ${src} 失败`)), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.dataset.live2dSrc = src;
    script.onload = () => {
      script.dataset.loaded = "1";
      resolve();
    };
    script.onerror = () => reject(new Error(`加载 ${src} 失败`));
    document.head.appendChild(script);
  });
}

function ensureLive2DRuntime(): Promise<PixiNamespace> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.PIXI?.live2d?.Live2DModel && window.Live2DCubismCore) {
    return Promise.resolve(window.PIXI);
  }
  if (!runtimePromise) {
    runtimePromise = (async () => {
      for (const src of VENDOR_SCRIPTS) {
        await loadScriptSequential(src);
      }
      if (!window.PIXI?.live2d?.Live2DModel) {
        throw new Error("Live2D 运行时初始化失败");
      }
      if (window.PIXI.Ticker) {
        window.PIXI.live2d.Live2DModel.registerTicker?.(window.PIXI.Ticker);
      }
      return window.PIXI;
    })().catch((err) => {
      runtimePromise = null;
      throw err;
    });
  }
  return runtimePromise;
}

function formatShortTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (d.toDateString() === now.toDateString()) return `${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function currencySymbol(currency: string): string {
  if (currency === "CNY") return "¥";
  if (currency === "USD") return "$";
  return `${currency} `;
}

const SUGGESTIONS_COURSE = [
  { label: "质检当前题库", prompt: "请调用质检工具全面体检当前课程题库，列出缺失答案、异常答案和疑似重复题。" },
  { label: "高频考点与易错点", prompt: "帮我总结当前课程的高频考点、易混淆概念和最容易做错的题。" },
  { label: "查本课未处理 Issue", prompt: "查一下这门课有没有未处理的用户反馈 Issue，如果有帮我核对对应原题。" },
  { label: "今日实时数据", prompt: "查一下全站现在的实时刷题数据、活跃用户数，并按今日刷题量排一下前 5 门课。" },
];

const SUGGESTIONS_ALL = [
  { label: "全站实时概览", prompt: "帮我查一下全站现在的实时统计数据，并统计今天刷题量排名前 5 的课程。" },
  { label: "巡检未处理 Issue", prompt: "列出最近未处理的用户反馈 Issue，帮我按优先级分类汇总。" },
  { label: "题量 Top 10 与解析覆盖", prompt: "帮我列出全站题量最多的 10 门课程，并看看哪些题库最值得优先生成 AI 解析。" },
  { label: "用户与近 7 日趋势", prompt: "查一下当前管理员列表和被封禁账号情况，以及最近 7 天每天的刷题趋势。" },
];

function ToolTrajectory({ tools }: { tools: ToolStep[] }) {
  const [expanded, setExpanded] = useState(false);
  const running = tools.find((t) => t.status === "running");
  const hasErr = tools.some((t) => t.status === "error");

  return (
    <div className="dsh-tools">
      <button
        type="button"
        className="dsh-tools-trigger"
        onClick={() => setExpanded((v) => !v)}
      >
        {running ? (
          <Loader2 className="dsh-spin" aria-hidden="true" />
        ) : hasErr ? (
          <XCircle className="dsh-err" aria-hidden="true" />
        ) : (
          <Terminal aria-hidden="true" />
        )}
        <span className="dsh-tools-text">
          {running
            ? `Running ${running.name}…`
            : `${tools.length} tool call${tools.length > 1 ? "s" : ""}`}
        </span>
        {expanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
      </button>

      {(expanded || Boolean(running)) && (
        <div className="dsh-tools-list">
          {tools.map((step) => (
            <div key={step.id} className={`dsh-tool-row is-${step.status}`}>
              <div className="dsh-tool-row-top">
                {step.status === "running" ? (
                  <Loader2 className="dsh-spin" aria-hidden="true" />
                ) : step.status === "error" ? (
                  <XCircle className="dsh-err" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="dsh-ok" aria-hidden="true" />
                )}
                <code className="dsh-tool-name">{step.name}</code>
                <span className="dsh-tool-label">{step.label}</span>
                {typeof step.durationMs === "number" && (
                  <span className="dsh-tool-ms">{step.durationMs}ms</span>
                )}
              </div>
              {step.argsPreview && <div className="dsh-tool-args">{step.argsPreview}</div>}
              {step.summary && <div className="dsh-tool-out">{step.summary}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ThinkingTrace({ text, streaming }: { text: string; streaming: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="dsh-thinking">
      <button
        type="button"
        className="dsh-thinking-trigger"
        onClick={() => setExpanded((v) => !v)}
      >
        <Brain aria-hidden="true" />
        <span>{streaming ? "思考中…" : `已深度思考（${text.length} 字）`}</span>
        {expanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
      </button>
      {(expanded || streaming) && <div className="dsh-thinking-body">{text}</div>}
    </div>
  );
}

export default function DeepSeekChanLive2D({
  courses,
  activeSlug,
}: {
  courses: Course[];
  activeSlug: string;
}) {
  const isDesktop = useSyncExternalStore(
    subscribeDesktopViewport,
    getDesktopSnapshot,
    getDesktopServerSnapshot,
  );

  const [open, setOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [maximized, setMaximized] = useState(false);
  const [layout, setLayout] = useState(readSavedLayout);
  const [agentMode, setAgentMode] = useState<AgentMode>("agent");
  const [selectedSlug, setSelectedSlug] = useState<string>(activeSlug || "all");
  const [manualScope, setManualScope] = useState(false);

  // Per-bank conversations
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [convsLoading, setConvsLoading] = useState(false);
  const [activeConvId, setActiveConvId] = useState<string>("");

  // Live DeepSeek balance
  const [balance, setBalance] = useState<BalanceState | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [balanceError, setBalanceError] = useState("");

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [speakingText, setSpeakingText] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [statusBubble, setStatusBubble] = useState("");
  const [modelReady, setModelReady] = useState(false);
  const [modelError, setModelError] = useState("");
  const [rightOffset, setRightOffset] = useState(14);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modelRef = useRef<Live2DModelInstance | null>(null);
  const streamingRef = useRef(false);
  const speakingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const layoutRef = useRef(layout);

  const dragRef = useRef<{ active: boolean; moved: boolean; startX: number; startRight: number }>({
    active: false,
    moved: false,
    startX: 0,
    startRight: 14,
  });

  useEffect(() => { streamingRef.current = streaming; }, [streaming]);
  useEffect(() => { speakingRef.current = speakingText; }, [speakingText]);
  useEffect(() => { layoutRef.current = layout; }, [layout]);

  const effectiveSlug = useMemo(() => {
    if (manualScope) return selectedSlug;
    if (activeSlug && courses.some((c) => c.slug === activeSlug)) return activeSlug;
    return "all";
  }, [activeSlug, courses, manualScope, selectedSlug]);

  const activeCourse = useMemo(
    () => courses.find((c) => c.slug === effectiveSlug) || null,
    [courses, effectiveSlug],
  );

  // Live DeepSeek balance fetcher
  const refreshBalance = useCallback(async (fresh = false) => {
    try {
      const res = await authenticatedFetch(`/api/ai/admin/ai-balance${fresh ? "?fresh=1" : ""}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(err.error || `余额查询失败 (${res.status})`);
      }
      const data = await res.json() as BalanceState;
      setBalance(data);
      setBalanceError("");
    } catch (err) {
      setBalanceError(err instanceof Error ? err.message : "余额查询失败");
    } finally {
      setBalanceLoading(false);
    }
  }, []);

  const handleManualBalanceRefresh = useCallback(() => {
    setBalanceLoading(true);
    setBalanceError("");
    void refreshBalance(true);
  }, [refreshBalance]);

  useEffect(() => {
    if (!open || !isDesktop) return;
    let cancelled = false;
    void authenticatedFetch("/api/ai/admin/ai-balance", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          const err = await res.json().catch(() => ({})) as { error?: string };
          throw new Error(err.error || `余额查询失败 (${res.status})`);
        }
        return res.json() as Promise<BalanceState>;
      })
      .then((data) => {
        if (!cancelled) {
          setBalance(data);
          setBalanceError("");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setBalanceError(err instanceof Error ? err.message : "余额查询失败");
      });
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !streamingRef.current) {
        void refreshBalance(true);
      }
    }, 25_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, isDesktop, refreshBalance]);

  const selectConversation = useCallback(async (convId: string) => {
    if (streamingRef.current) return;
    if (!convId) {
      setActiveConvId("");
      setMessages([]);
      return;
    }
    try {
      const res = await authenticatedFetch(`/api/ai/admin/ai-conversations/${encodeURIComponent(convId)}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json() as { conversation?: ConversationSummary & { messages?: ChatMessage[] } };
      if (data.conversation) {
        setActiveConvId(data.conversation.id);
        setAgentMode(data.conversation.mode === "reasoner" ? "reasoner" : "agent");
        setMessages(Array.isArray(data.conversation.messages) ? data.conversation.messages : []);
      }
    } catch { /* ignore */ }
  }, []);

  // Load conversations for active course scope
  useEffect(() => {
    if (!open || !isDesktop) return;
    let cancelled = false;
    void authenticatedFetch(`/api/ai/admin/ai-conversations?slug=${encodeURIComponent(effectiveSlug)}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() as Promise<{ items?: ConversationSummary[] }> : null))
      .then(async (data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.items) ? data.items : [];
        setConversations(list);
        if (list.length > 0) {
          const latest = list[0];
          const detailRes = await authenticatedFetch(`/api/ai/admin/ai-conversations/${encodeURIComponent(latest.id)}`, {
            cache: "no-store",
          });
          if (cancelled) return;
          if (detailRes.ok) {
            const detail = await detailRes.json() as { conversation?: ConversationSummary & { messages?: ChatMessage[] } };
            if (detail.conversation) {
              setActiveConvId(detail.conversation.id);
              setAgentMode(detail.conversation.mode === "reasoner" ? "reasoner" : "agent");
              setMessages(Array.isArray(detail.conversation.messages) ? detail.conversation.messages : []);
              return;
            }
          }
        }
        setActiveConvId("");
        setMessages([]);
      })
      .catch(() => {
        if (!cancelled) {
          setConversations([]);
          setActiveConvId("");
          setMessages([]);
        }
      })
      .finally(() => {
        if (!cancelled) setConvsLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, isDesktop, effectiveSlug]);

  const startNewConversation = useCallback(() => {
    if (streamingRef.current) return;
    setActiveConvId("");
    setMessages([]);
    window.setTimeout(() => inputRef.current?.focus(), 40);
  }, []);

  const persistConversation = useCallback(async ({
    convId,
    slug,
    mode,
    msgs,
  }: {
    convId: string;
    slug: string;
    mode: AgentMode;
    msgs: ChatMessage[];
  }) => {
    const existing = conversations.find((c) => c.id === convId);
    const firstUser = msgs.find((m) => m.role === "user" && m.content.trim())?.content.trim() || "";
    const title = existing?.title || firstUser.replace(/\s+/g, " ").slice(0, 28) || "新对话";
    try {
      const res = await authenticatedFetch("/api/ai/admin/ai-conversations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: convId, slug, title, mode, messages: msgs }),
      });
      if (!res.ok) return;
      const data = await res.json() as { conversation?: ConversationSummary };
      const saved = data.conversation;
      if (saved) {
        setActiveConvId(saved.id);
        setConversations((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
      }
    } catch { /* ignore */ }
  }, [conversations]);

  const deleteConversation = useCallback(async (convId: string) => {
    if (streamingRef.current) return;
    try {
      const res = await authenticatedFetch(`/api/ai/admin/ai-conversations/${encodeURIComponent(convId)}`, {
        method: "DELETE",
      });
      if (!res.ok) return;
      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== convId);
        if (activeConvId === convId) {
          if (next.length > 0) {
            void selectConversation(next[0].id);
          } else {
            setActiveConvId("");
            setMessages([]);
          }
        }
        return next;
      });
    } catch { /* ignore */ }
  }, [activeConvId, selectConversation]);

  // Resizable sidebar splitter drag
  const handleSplitterPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startW = layoutRef.current.sidebarWidth;
    const onMove = (e: PointerEvent) => {
      const panelW = maximized ? Math.min(1180, window.innerWidth - STAGE_WIDTH - 48) : layoutRef.current.panelWidth;
      const maxSidebar = Math.min(380, Math.max(180, Math.floor(panelW * 0.48)));
      const nextSidebar = Math.min(maxSidebar, Math.max(160, Math.round(startW + (e.clientX - startX))));
      setLayout((prev) => ({ ...prev, sidebarWidth: nextSidebar }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      saveLayout(layoutRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Resizable outer Harness frame (left edge, top edge, or top-left corner)
  const startFrameResize = (edge: "left" | "top" | "corner") => (event: React.PointerEvent<HTMLDivElement>) => {
    if (maximized) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startW = layoutRef.current.panelWidth;
    const startH = layoutRef.current.panelHeight;
    const onMove = (e: PointerEvent) => {
      const maxW = Math.max(540, window.innerWidth - rightOffset - STAGE_WIDTH - 28);
      const maxH = Math.max(440, window.innerHeight - 36);
      setLayout((prev) => {
        const nextW = edge === "top"
          ? prev.panelWidth
          : Math.min(maxW, Math.max(540, Math.round(startW + (startX - e.clientX))));
        const nextH = edge === "left"
          ? prev.panelHeight
          : Math.min(maxH, Math.max(440, Math.round(startH + (startY - e.clientY))));
        const clampedSidebar = Math.min(prev.sidebarWidth, Math.max(160, Math.floor(nextW * 0.45)));
        return { panelWidth: nextW, panelHeight: nextH, sidebarWidth: clampedSidebar };
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      saveLayout(layoutRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Bypass MUI Dialog FocusTrap
  useEffect(() => {
    if (!open) return;
    const guardFocus = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current?.contains(target)) {
        event.stopImmediatePropagation();
      }
    };
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("focusin", guardFocus, true);
    window.addEventListener("keydown", onEsc);
    return () => {
      window.removeEventListener("focusin", guardFocus, true);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  // Initialize PixiJS 7 + Cubism 5 Live2D model
  useEffect(() => {
    if (!isDesktop) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let app: PixiAppInstance | null = null;
    let model: Live2DModelInstance | null = null;
    let lipPhase = 0;

    const tickLipSync = () => {
      const core = model?.internalModel?.coreModel;
      if (!core?.setParameterValueById) return;
      if (speakingRef.current) {
        lipPhase += 0.28;
        const mouth = 0.22 + 0.48 * Math.abs(Math.sin(lipPhase)) * (0.65 + 0.35 * Math.cos(lipPhase * 1.7));
        core.setParameterValueById("ParamMouthOpenY", mouth);
      } else if (lipPhase > 0) {
        lipPhase = 0;
        core.setParameterValueById("ParamMouthOpenY", 0);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!model) return;
      model.focus(event.clientX, event.clientY);
    };

    void ensureLive2DRuntime()
      .then(async (PIXI) => {
        if (disposed || !canvasRef.current) return;
        app = new PIXI.Application({
          view: canvasRef.current,
          width: STAGE_WIDTH,
          height: STAGE_HEIGHT,
          backgroundAlpha: 0,
          antialias: true,
          autoDensity: true,
          resolution: Math.min(window.devicePixelRatio || 1, 2),
        });
        const loaded = await PIXI.live2d!.Live2DModel.from(MODEL_URL, {
          autoInteract: false,
          autoUpdate: true,
          ticker: app.ticker,
        });
        if (disposed) {
          loaded.destroy({ children: true, texture: true, baseTexture: true });
          app.destroy(false, { children: true });
          return;
        }
        model = loaded;
        modelRef.current = loaded;

        try {
          loaded.internalModel?.renderer?.useHighPrecisionMask?.(true);
          loaded.internalModel?.renderer?.setClippingMaskBufferSize?.(512);
        } catch { /* ignore */ }

        const baseW = Math.max(1, loaded.width);
        const baseH = Math.max(1, loaded.height);
        const scale = Math.min((STAGE_WIDTH * 1.38) / baseW, (STAGE_HEIGHT * 1.32) / baseH);
        loaded.anchor.set(0.5, 0.5);
        loaded.scale.set(scale);
        loaded.x = STAGE_WIDTH * 0.5;
        loaded.y = STAGE_HEIGHT * 0.62;

        app.stage.addChild(loaded);
        app.ticker.add(tickLipSync);
        window.addEventListener("pointermove", onPointerMove, { passive: true });
        void loaded.motion?.("Idle", 0).catch(() => undefined);
        setModelReady(true);
        setModelError("");
      })
      .catch((err: unknown) => {
        if (!disposed) {
          setModelError(err instanceof Error ? err.message : "Live2D 加载失败");
        }
      });

    return () => {
      disposed = true;
      window.removeEventListener("pointermove", onPointerMove);
      if (app) app.ticker.remove(tickLipSync);
      modelRef.current = null;
      if (model) {
        try { model.destroy({ children: true, texture: true, baseTexture: true }); } catch { /* ignore */ }
      }
      if (app) {
        try { app.destroy(false, { children: true }); } catch { /* ignore */ }
      }
    };
  }, [isDesktop]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, open]);

  const setExpression = useCallback((name: string) => {
    void modelRef.current?.expression?.(name).catch(() => undefined);
  }, []);

  const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      startRight: rightOffset,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = event.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 6) {
      dragRef.current.moved = true;
      const maxRight = Math.max(12, window.innerWidth - STAGE_WIDTH - 12);
      const nextRight = Math.min(maxRight, Math.max(12, dragRef.current.startRight - dx));
      setRightOffset(nextRight);
    }
  };

  const handleStagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (!dragRef.current.active) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    if (wasMoved) return;

    setOpen((prev) => {
      const next = !prev;
      if (next) {
        void modelRef.current?.motion?.("Tap").catch(() => undefined);
        setExpression("happy");
        window.setTimeout(() => {
          if (!streamingRef.current) setExpression("point_off");
        }, 1800);
        window.setTimeout(() => inputRef.current?.focus(), 80);
      }
      return next;
    });
  };

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setSpeakingText(false);
    setExpression("point_off");
  }, [setExpression]);

  const sendMessage = useCallback(async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || streaming) return;

    const convId = activeConvId || `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    if (!activeConvId) setActiveConvId(convId);

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", content: text };
    const assistantId = `a-${Date.now() + 1}`;
    const nextHistory = [...messages, userMsg];
    let latestAssistant: ChatMessage = { id: assistantId, role: "assistant", content: "", tools: [] };
    setMessages([...nextHistory, latestAssistant]);
    if (!overrideText) setInput("");
    setStreaming(true);
    setSpeakingText(false);
    setExpression("loading");

    const controller = new AbortController();
    abortRef.current = controller;

    const commitAssistantUpdate = (updater: (prev: ChatMessage) => ChatMessage) => {
      latestAssistant = updater(latestAssistant);
      const snapshot = latestAssistant;
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? snapshot : m)));
    };

    try {
      const response = await authenticatedFetch("/api/ai/admin/ai-chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          slug: effectiveSlug,
          mode: agentMode,
          messages: nextHistory.slice(-14).map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      if (!response.ok || !response.body) {
        const errPayload = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(errPayload.error || `请求失败 (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let switchedToPoint = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() || "";

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          let evt: {
            type?: string;
            text?: string;
            scope?: string;
            included?: number;
            total?: number;
            mode?: string;
            agentMode?: string;
            toolsCount?: number;
            message?: string;
            id?: string;
            name?: string;
            label?: string;
            argsPreview?: string;
            ok?: boolean;
            durationMs?: number;
            summary?: string;
          };
          try { evt = JSON.parse(raw); } catch { continue; }

          if (evt.type === "meta") {
            const ctxTag = evt.mode === "single_full"
              ? `${evt.scope} · ${evt.total} 题`
              : `${evt.scope} · ${evt.included}/${evt.total} 题`;
            commitAssistantUpdate((m) => ({ ...m, meta: ctxTag }));
          } else if (evt.type === "tool_start" && evt.id && evt.name) {
            setSpeakingText(false);
            setExpression("loading");
            const step: ToolStep = {
              id: evt.id,
              name: evt.name,
              label: evt.label || evt.name,
              argsPreview: evt.argsPreview,
              status: "running",
            };
            commitAssistantUpdate((m) => ({ ...m, tools: [...(m.tools || []), step] }));
          } else if (evt.type === "tool_result" && evt.id) {
            const stepId = evt.id;
            commitAssistantUpdate((m) => ({
              ...m,
              tools: (m.tools || []).map((t) => (
                t.id === stepId
                  ? { ...t, status: evt.ok ? "done" : "error", durationMs: evt.durationMs, summary: evt.summary }
                  : t
              )),
            }));
          } else if (evt.type === "reasoning" && evt.text) {
            setSpeakingText(false);
            const rPiece = evt.text;
            commitAssistantUpdate((m) => ({ ...m, reasoning: (m.reasoning || "") + rPiece }));
          } else if (evt.type === "delta" && evt.text) {
            if (!switchedToPoint) {
              switchedToPoint = true;
              setExpression("point");
            }
            setSpeakingText(true);
            const piece = evt.text;
            commitAssistantUpdate((m) => ({ ...m, content: m.content + piece }));
          } else if (evt.type === "error") {
            throw new Error(evt.message || "流式输出中断");
          }
        }
      }
      setSpeakingText(false);
      setExpression("point_off");
    } catch (error) {
      setSpeakingText(false);
      if (controller.signal.aborted) {
        if (!latestAssistant.content) {
          commitAssistantUpdate((m) => ({ ...m, content: "（已停止生成）" }));
        }
      } else {
        setExpression("sweat");
        const errMsg = error instanceof Error ? error.message : "请求失败，请稍后重试";
        commitAssistantUpdate((m) => ({ ...m, content: `**出错了**：${errMsg}` }));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setStreaming(false);
      setSpeakingText(false);
      const finalMessages = [...nextHistory, latestAssistant];
      void persistConversation({ convId, slug: effectiveSlug, mode: agentMode, msgs: finalMessages });
      void refreshBalance(true);
    }
  }, [activeConvId, agentMode, effectiveSlug, input, messages, persistConversation, refreshBalance, setExpression, streaming]);

  if (!isDesktop || typeof document === "undefined") return null;

  const viewportW = typeof window !== "undefined" ? window.innerWidth : 1440;
  const viewportH = typeof window !== "undefined" ? window.innerHeight : 900;
  const availW = Math.max(540, viewportW - rightOffset - STAGE_WIDTH - 20);
  const frameW = maximized ? Math.min(1180, availW) : Math.min(layout.panelWidth, availW);
  const frameH = maximized ? Math.max(500, viewportH - 36) : Math.min(layout.panelHeight, viewportH - 36);
  const panelRight = Math.min(Math.max(16, viewportW - frameW - 16), rightOffset + STAGE_WIDTH + 6);
  const clampedSidebarW = Math.min(layout.sidebarWidth, Math.max(160, Math.floor(frameW * 0.45)));

  const suggestions = activeCourse ? SUGGESTIONS_COURSE : SUGGESTIONS_ALL;
  const currentConv = conversations.find((c) => c.id === activeConvId) || null;
  const primaryBal = balance?.balances?.[0] || null;
  const balanceTooltip = balance
    ? `${balance.isAvailable ? "余额充足" : "余额不足"} · ${balance.balances.map((b) => `${b.currency} ${currencySymbol(b.currency)}${b.totalBalance}（赠金 ${currencySymbol(b.currency)}${b.grantedBalance} / 充值 ${currencySymbol(b.currency)}${b.toppedUpBalance}）`).join(" | ")} · 更新于 ${formatShortTime(balance.fetchedAt)}（点击刷新）`
    : balanceError || "点击查询 DeepSeek 余额";

  const content = (
    <div ref={rootRef} className="ds-live2d-root" aria-label="DeepSeek Harness">
      {open && (
        <section
          ref={panelRef}
          className={`dsh-frame ${maximized ? "is-max" : ""}`}
          style={{ right: `${panelRight}px`, width: `${frameW}px`, height: `${frameH}px` }}
          aria-label="DeepSeek Harness 工作台"
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
              return;
            }
            e.stopPropagation();
          }}
          onKeyUp={(e) => e.stopPropagation()}
        >
          {/* Outer frame resize handles */}
          {!maximized && (
            <>
              <div className="dsh-resize-left" onPointerDown={startFrameResize("left")} title="拖动调整窗口宽度" />
              <div className="dsh-resize-top" onPointerDown={startFrameResize("top")} title="拖动调整窗口高度" />
              <div className="dsh-resize-corner" onPointerDown={startFrameResize("corner")} title="拖动调整窗口大小" />
            </>
          )}

          {/* Left Sidebar: Workspace Scope + Conversation History + Live Balance */}
          {sidebarOpen && (
            <aside className="dsh-sidebar" style={{ width: `${clampedSidebarW}px` }}>
              <div className="dsh-sidebar-head">
                <div className="dsh-brand">
                  <span className={`dsh-brand-dot ${streaming ? "is-busy" : ""}`} aria-hidden="true" />
                  <span>DeepSeek</span>
                  <em>dsh</em>
                </div>
                <button
                  type="button"
                  className="dsh-ghost-icon"
                  title="收起侧栏"
                  aria-label="收起侧栏"
                  onClick={() => setSidebarOpen(false)}
                >
                  <PanelLeft aria-hidden="true" />
                </button>
              </div>

              <div className="dsh-sidebar-controls">
                <select
                  className="dsh-bank-select"
                  aria-label="选择题库上下文"
                  disabled={streaming}
                  value={effectiveSlug}
                  onChange={(e) => {
                    setConvsLoading(true);
                    setSelectedSlug(e.target.value);
                    setManualScope(true);
                  }}
                >
                  <option value="all">全站题库（{courses.length} 门）</option>
                  {courses.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.course}（{c.questionCount}）
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className="dsh-new-btn"
                  disabled={streaming}
                  onClick={startNewConversation}
                >
                  <Plus aria-hidden="true" />
                  <span>新建对话</span>
                </button>
              </div>

              <div className="dsh-session-list" role="listbox" aria-label="历史对话">
                <div className="dsh-session-group-label">
                  <span>对话记录</span>
                  <span>{conversations.length}</span>
                </div>
                {convsLoading ? (
                  <div className="dsh-session-empty">加载中…</div>
                ) : conversations.length === 0 ? (
                  <div className="dsh-session-empty">暂无历史对话</div>
                ) : (
                  conversations.map((conv) => (
                    <div
                      key={conv.id}
                      className={`dsh-session-item ${conv.id === activeConvId ? "is-active" : ""}`}
                    >
                      <button
                        type="button"
                        className="dsh-session-btn"
                        disabled={streaming}
                        onClick={() => void selectConversation(conv.id)}
                        title={`${conv.title} · ${conv.messageCount} 条消息`}
                      >
                        <span className="dsh-session-title">{conv.title}</span>
                        <span className="dsh-session-time">{formatShortTime(conv.updatedAt)}</span>
                      </button>
                      <button
                        type="button"
                        className="dsh-session-del"
                        title="删除对话"
                        aria-label={`删除 ${conv.title}`}
                        disabled={streaming}
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteConversation(conv.id);
                        }}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="dsh-sidebar-foot">
                <button
                  type="button"
                  className={`dsh-balance-row ${balance && !balance.isAvailable ? "is-low" : ""} ${balanceError ? "is-err" : ""}`}
                  title={balanceTooltip}
                  disabled={balanceLoading}
                  onClick={handleManualBalanceRefresh}
                >
                  <Wallet aria-hidden="true" />
                  <span className="dsh-balance-label">余额</span>
                  <strong className="dsh-balance-val">
                    {primaryBal
                      ? `${currencySymbol(primaryBal.currency)}${primaryBal.totalBalance}`
                      : balanceLoading
                        ? "…"
                        : balanceError
                          ? "异常"
                          : "--"}
                  </strong>
                  <RefreshCw className={`dsh-bal-refresh ${balanceLoading ? "dsh-spin" : ""}`} aria-hidden="true" />
                </button>
                <div className="dsh-credit">Live2D: 神宫凉子 · 霓虹猫_NeonNeko</div>
              </div>
            </aside>
          )}

          {/* Draggable vertical splitter between sidebar and main stage */}
          {sidebarOpen && (
            <div
              className="dsh-splitter"
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整侧栏宽度"
              title="左右拖动调整侧栏比例"
              onPointerDown={handleSplitterPointerDown}
            />
          )}

          {/* Main Stage */}
          <div className="dsh-main">
            <header className="dsh-main-head">
              <div className="dsh-main-head-left">
                {!sidebarOpen && (
                  <button
                    type="button"
                    className="dsh-ghost-icon"
                    title="展开侧栏"
                    aria-label="展开侧栏"
                    onClick={() => setSidebarOpen(true)}
                  >
                    <PanelLeft aria-hidden="true" />
                  </button>
                )}
                <span className="dsh-main-title">
                  {currentConv ? currentConv.title : (activeCourse ? activeCourse.course : "新对话")}
                </span>
                {activeCourse && currentConv && (
                  <span className="dsh-main-sub">{activeCourse.course}</span>
                )}
              </div>
              <div className="dsh-main-head-right">
                {!sidebarOpen && primaryBal && (
                  <button
                    type="button"
                    className="dsh-mini-bal"
                    title={balanceTooltip}
                    onClick={handleManualBalanceRefresh}
                  >
                    {currencySymbol(primaryBal.currency)}{primaryBal.totalBalance}
                  </button>
                )}
                <button
                  type="button"
                  className="dsh-ghost-icon"
                  title={maximized ? "还原尺寸" : "最大化工作区"}
                  aria-label={maximized ? "还原尺寸" : "最大化工作区"}
                  onClick={() => setMaximized((v) => !v)}
                >
                  {maximized ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="dsh-ghost-icon"
                  title="关闭 (Esc)"
                  aria-label="关闭"
                  onClick={() => setOpen(false)}
                >
                  <X aria-hidden="true" />
                </button>
              </div>
            </header>

            <div className="dsh-stream" ref={listRef}>
              {messages.length === 0 ? (
                <div className="dsh-empty">
                  <div className="dsh-empty-mark" aria-hidden="true">DS</div>
                  <h3>{activeCourse ? activeCourse.course : "DeepSeek Harness"}</h3>
                  <p>
                    {activeCourse
                      ? `${activeCourse.questionCount} 道题已接入上下文 · 10 个超管工具就绪`
                      : `全站 ${courses.length} 门题库已接入 · 10 个超管工具就绪`}
                  </p>
                  <div className="dsh-chips">
                    {suggestions.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        className="dsh-chip"
                        onClick={() => void sendMessage(s.prompt)}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="dsh-thread">
                  {messages.map((msg, idx) => {
                    const isLastStreaming = streaming && idx === messages.length - 1 && msg.role === "assistant";
                    if (msg.role === "user") {
                      return (
                        <div key={msg.id} className="dsh-turn dsh-turn--user">
                          <div className="dsh-user-bubble">{msg.content}</div>
                        </div>
                      );
                    }
                    return (
                      <div key={msg.id} className="dsh-turn dsh-turn--assistant">
                        {msg.tools && msg.tools.length > 0 && <ToolTrajectory tools={msg.tools} />}
                        {msg.reasoning && (
                          <ThinkingTrace text={msg.reasoning} streaming={isLastStreaming && !msg.content} />
                        )}
                        <div className="dsh-assistant-body">
                          {msg.content ? (
                            <DeepSeekMarkdown content={msg.content} />
                          ) : isLastStreaming ? (
                            <span className="dsh-wait">
                              <Loader2 className="dsh-spin" aria-hidden="true" />
                              <span>{msg.tools?.some((t) => t.status === "running") ? "执行工具中…" : "正在生成…"}</span>
                            </span>
                          ) : null}
                        </div>
                        {msg.content && !isLastStreaming && (
                          <div className="dsh-turn-foot">
                            <button
                              type="button"
                              className="dsh-copy-action"
                              onClick={() => {
                                void navigator.clipboard?.writeText(msg.content).then(() => {
                                  setCopiedId(msg.id);
                                  window.setTimeout(() => setCopiedId(""), 1600);
                                });
                              }}
                            >
                              {copiedId === msg.id ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                              <span>{copiedId === msg.id ? "已复制" : "复制"}</span>
                            </button>
                            {msg.meta && <span className="dsh-turn-meta">{msg.meta}</span>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <form
              className="dsh-composer-wrap"
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
            >
              <div className="dsh-composer">
                <textarea
                  ref={inputRef}
                  rows={2}
                  maxLength={3000}
                  value={input}
                  placeholder={activeCourse ? `给 DeepSeek 发送消息（${activeCourse.course}）…` : "给 DeepSeek 发送消息…"}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                />
                <div className="dsh-composer-bar">
                  <div className="dsh-composer-toggles">
                    <button
                      type="button"
                      className={`dsh-mode-pill ${agentMode === "agent" ? "is-on" : ""}`}
                      disabled={streaming}
                      onClick={() => setAgentMode("agent")}
                      title="Agent Harness 工具模式（自动调用题库检索、质检、统计、SQL、修题等 10 个工具）"
                    >
                      <Wrench aria-hidden="true" />
                      <span>Agent · 10 工具</span>
                    </button>
                    <button
                      type="button"
                      className={`dsh-mode-pill ${agentMode === "reasoner" ? "is-on" : ""}`}
                      disabled={streaming}
                      onClick={() => setAgentMode("reasoner")}
                      title="DeepSeek-R1 深度思考模式"
                    >
                      <Brain aria-hidden="true" />
                      <span>深度思考</span>
                    </button>
                  </div>

                  {streaming ? (
                    <button
                      type="button"
                      className="dsh-submit is-stop"
                      title="停止生成"
                      aria-label="停止生成"
                      onClick={stopStreaming}
                    >
                      <Square aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="dsh-submit"
                      title="发送 (Enter)"
                      aria-label="发送"
                      disabled={!input.trim()}
                    >
                      <ArrowUp aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </section>
      )}

      <div
        className={`ds-live2d-stage ${open ? "is-open" : ""}`}
        style={{ right: `${rightOffset}px` }}
        role="button"
        tabIndex={0}
        aria-label={open ? "点击 DeepSeek-chan 收起对话" : "点击 DeepSeek-chan 打开 DeepSeek Harness"}
        title={modelError || "点击 DeepSeek-chan 对话（可左右拖动位置）"}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerEnter={() => {
          if (!open && modelReady) {
            setStatusBubble(activeCourse ? `点我聊《${activeCourse.course}》` : "点我打开 DeepSeek Harness");
          }
        }}
        onPointerLeave={() => setStatusBubble("")}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
      >
        {!open && statusBubble && (
          <div className="ds-hover-bubble" role="status">{statusBubble}</div>
        )}
        <canvas
          ref={canvasRef}
          className="ds-live2d-canvas"
          width={STAGE_WIDTH}
          height={STAGE_HEIGHT}
        />
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
