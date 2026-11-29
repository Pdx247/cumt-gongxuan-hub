"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import {
  ArrowLeft, ArrowUpRight, BookOpen, Check, ExternalLink, Folder, Megaphone, Palette, Pencil, Plus,
  Search, ShieldCheck, Sparkles, Trash2, Users, X,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { useApp } from "./app-shell";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import ListPagination from "./list-pagination";
import AdminUsersPanel from "./admin-users-panel";
import AdminSkinsPanel from "./admin-skins-panel";
import AdminAnnouncementPanel from "./admin-announcement-panel";
import type { Bank, Question } from "./practice-dialog";

type QuestionType = Question["type"];

const TYPE_OPTIONS: { value: QuestionType; label: string }[] = [
  { value: "single_choice", label: "单选题" },
  { value: "multiple_choice", label: "多选题" },
  { value: "true_false", label: "判断题" },
  { value: "fill_blank", label: "填空题" },
  { value: "short_answer", label: "简答题" },
];

const TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: "单选题",
  multiple_choice: "多选题",
  true_false: "判断题",
  fill_blank: "填空题",
  short_answer: "简答题",
};

const PAGE_SIZE = 15;
const OPTION_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

type OptionRow = { key: string; value: string };

type AiExpJob = {
  slug: string;
  status: "running" | "completed" | "failed";
  totalQuestions: number;
  completed: number;
  failed: number;
  startedAt: string;
  finishedAt: string | null;
  error: string;
};

type AiExpStatus = {
  slug: string;
  totalQuestions: number;
  coveredCount: number;
  job: AiExpJob | null;
};

type AiExpEntry = {
  explanation: string;
  model?: string;
  updatedAt?: string;
};

type EditDraft = {
  id: string;
  type: QuestionType;
  section: string;
  question: string;
  options: OptionRow[];
  answers: string[];
  textAnswers: string;
  explanation: string;
  note: string;
};

function makeDraft(q: Question): EditDraft {
  const entries = Object.entries(q.options || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => ({ key, value }));
  const isText = q.type === "fill_blank" || q.type === "short_answer";
  return {
    id: q.id,
    type: q.type,
    section: q.section || "",
    question: q.question || "",
    options: entries,
    answers: Array.isArray(q.answers) ? [...q.answers] : [],
    textAnswers: isText ? (q.answers || []).join("\n") : "",
    explanation: q.explanation || "",
    note: "",
  };
}

export default function AdminConsole() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    user,
    courses,
    coursesLoaded,
    pushUrl,
    goBack,
    openBank,
    openUserProfile,
    handleBankRenamed,
    handleBankDeleted,
    refreshCourses,
    showToast,
    adminSkin,
    setAdminSkin,
  } = useApp();

  const isSuperAdmin = Boolean(user?.isSuperAdmin);
  const rawAdminTab = searchParams?.get("tab") || "banks";
  const adminTab: "banks" | "users" | "skins" | "announcement" =
    rawAdminTab === "users" || rawAdminTab === "skins" || rawAdminTab === "announcement"
      ? rawAdminTab
      : "banks";
  const urlBankSlug = searchParams?.get("bank") || "";

  const updateAdminUrl = useCallback((nextTab: "banks" | "users" | "skins" | "announcement", nextBank = "") => {
    const params = new URLSearchParams();
    if (nextTab !== "banks") params.set("tab", nextTab);
    if (nextTab === "banks" && nextBank) params.set("bank", nextBank);
    const qs = params.toString();
    pushUrl(qs ? `/admin?${qs}` : "/admin", { scroll: false });
  }, [pushUrl]);

  const [bankSearch, setBankSearch] = useState("");
  const [bankData, setBankData] = useState<Bank | null>(null);
  const [loadingBank, setLoadingBank] = useState(false);
  const [bankError, setBankError] = useState("");

  // Rename state
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameNote, setRenameNote] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);

  // Bank delete confirm & AI dedup
  const [confirmDeleteBank, setConfirmDeleteBank] = useState(false);
  const [deletingBank, setDeletingBank] = useState(false);
  const [dedupBusy, setDedupBusy] = useState(false);
  const [lastCommit, setLastCommit] = useState<{ slug: string; commitId: string; summary: string } | null>(null);

  // Super-admin AI explanations status & map
  const [aiExpStatus, setAiExpStatus] = useState<AiExpStatus | null>(null);
  const [aiExpMap, setAiExpMap] = useState<Record<string, AiExpEntry>>({});
  const [aiExpStarting, setAiExpStarting] = useState(false);

  // Batch dedup across all banks
  type BatchDedupItem = {
    slug: string;
    course: string;
    status: "ok" | "error";
    beforeCount?: number;
    afterCount?: number;
    removedCount?: number;
    commitId?: string;
    error?: string;
  };
  const [confirmBatchDedup, setConfirmBatchDedup] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0, currentCourse: "" });
  const [batchItems, setBatchItems] = useState<BatchDedupItem[]>([]);
  const batchAbortRef = useRef(false);

  // Question list filter/search/pagination
  const [qSearch, setQSearch] = useState("");
  const [qTypeFilter, setQTypeFilter] = useState<string>("all");
  const [qPage, setQPage] = useState(1);
  const qScrollRef = useRef<HTMLDivElement | null>(null);

  // Question edit modal
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [savingQuestion, setSavingQuestion] = useState(false);
  const [editError, setEditError] = useState("");

  // Question delete inline confirmation
  const [confirmDeleteQId, setConfirmDeleteQId] = useState<string | null>(null);
  const [deletingQId, setDeletingQId] = useState<string | null>(null);

  const effectiveSlug = useMemo(() => {
    if (urlBankSlug && courses.some((c) => c.slug === urlBankSlug)) return urlBankSlug;
    return courses[0]?.slug || "";
  }, [urlBankSlug, courses]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.slug === effectiveSlug) || null,
    [courses, effectiveSlug],
  );

  const filteredBanks = useMemo(() => {
    const kw = bankSearch.trim().toLowerCase();
    if (!kw) return courses;
    return courses.filter((c) => c.course.toLowerCase().includes(kw) || c.slug.toLowerCase().includes(kw));
  }, [courses, bankSearch]);

  const loadBankQuestions = useCallback((slug: string) => {
    if (!slug) return;
    setLoadingBank(true);
    setBankError("");
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("题库内容加载失败");
        return res.json() as Promise<Bank>;
      })
      .then((data) => {
        setBankData(data);
        setLoadingBank(false);
      })
      .catch((err: unknown) => {
        setBankError(err instanceof Error ? err.message : "题库加载失败");
        setLoadingBank(false);
      });
  }, []);

  useEffect(() => {
    if (!effectiveSlug) return;
    const controller = new AbortController();
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(effectiveSlug)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("题库内容加载失败");
        return res.json() as Promise<Bank>;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setBankData(data);
          setBankError("");
          setLoadingBank(false);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setBankError(err instanceof Error ? err.message : "题库加载失败");
          setLoadingBank(false);
        }
      });
    return () => controller.abort();
  }, [effectiveSlug]);

  useEffect(() => {
    if (!effectiveSlug || !isSuperAdmin) return;
    const controller = new AbortController();
    void Promise.all([
      authenticatedFetch(`/api/ai/admin/banks/${encodeURIComponent(effectiveSlug)}/ai-explanations/status`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then((res) => (res.ok ? (res.json() as Promise<AiExpStatus>) : null))
        .catch(() => null),
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(effectiveSlug)}/ai-explanations`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ items?: Record<string, AiExpEntry> }>) : null))
        .catch(() => null),
    ]).then(([statusData, mapData]) => {
      if (controller.signal.aborted) return;
      if (statusData) setAiExpStatus(statusData);
      if (mapData?.items && typeof mapData.items === "object") setAiExpMap(mapData.items);
      else setAiExpMap({});
    });
    return () => controller.abort();
  }, [effectiveSlug, isSuperAdmin]);

  const activeAiExpStatus = aiExpStatus?.slug === effectiveSlug ? aiExpStatus : null;
  const isAiExpRunning = Boolean(activeAiExpStatus?.job?.status === "running");

  useEffect(() => {
    if (!isSuperAdmin || !effectiveSlug || !isAiExpRunning) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void authenticatedFetch(`/api/ai/admin/banks/${encodeURIComponent(effectiveSlug)}/ai-explanations/status`, {
        cache: "no-store",
      })
        .then((res) => (res.ok ? (res.json() as Promise<AiExpStatus>) : null))
        .then((next) => {
          if (cancelled || !next) return;
          setAiExpStatus(next);
          if (next.job?.status !== "running") {
            void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(effectiveSlug)}/ai-explanations`, {
              cache: "no-store",
            })
              .then((res) => (res.ok ? (res.json() as Promise<{ items?: Record<string, AiExpEntry> }>) : null))
              .then((mapData) => {
                if (!cancelled && mapData?.items) setAiExpMap(mapData.items);
              })
              .catch(() => undefined);
            if (next.job?.status === "completed") {
              showToast(`AI 解析生成完成：${next.coveredCount}/${next.totalQuestions} 题`);
            } else if (next.job?.status === "failed") {
              showToast(next.job.error || "AI 解析生成失败");
            }
          }
        })
        .catch(() => undefined);
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [effectiveSlug, isAiExpRunning, isSuperAdmin, showToast]);

  const openCommitHref = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    router.push(href);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const selectBank = (slug: string) => {
    updateAdminUrl("banks", slug);
    setBankData(null);
    setLoadingBank(true);
    setBankError("");
    setRenaming(false);
    setConfirmDeleteBank(false);
    setConfirmDeleteQId(null);
    setLastCommit(null);
    setAiExpStatus(null);
    setAiExpMap({});
    setQSearch("");
    setQTypeFilter("all");
    setQPage(1);
  };

  const activeBank = bankData?.slug === effectiveSlug ? bankData : null;

  const filteredQuestions = useMemo(() => {
    const list = activeBank?.questions || [];
    const kw = qSearch.trim().toLowerCase();
    return list.filter((q) => {
      if (qTypeFilter === "pending") {
        if (q.answers.some((a) => a.trim())) return false;
      } else if (qTypeFilter !== "all" && q.type !== qTypeFilter) {
        return false;
      }
      if (!kw) return true;
      const optText = Object.values(q.options || {}).join(" ");
      return `${q.question} ${q.section || ""} ${optText} ${q.id}`.toLowerCase().includes(kw);
    });
  }, [activeBank, qSearch, qTypeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredQuestions.length / PAGE_SIZE));
  const safePage = Math.min(qPage, totalPages);
  const visibleQuestions = filteredQuestions.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const startRename = () => {
    if (!selectedCourse) return;
    setRenameDraft(selectedCourse.course);
    setRenameNote("");
    setRenaming(true);
    setConfirmDeleteBank(false);
  };

  const submitRename = async () => {
    if (!selectedCourse || renameBusy) return;
    const trimmed = renameDraft.trim().slice(0, 80);
    if (!trimmed) { showToast("题库名称不能为空"); return; }
    if (trimmed === selectedCourse.course) { setRenaming(false); return; }
    setRenameBusy(true);
    try {
      const res = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(selectedCourse.slug)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ course: trimmed, note: renameNote.trim() }),
      });
      const data = await res.json().catch(() => ({})) as { commit?: { id?: string; summary?: string }; error?: string };
      if (!res.ok) throw new Error(data.error || "重命名失败");
      handleBankRenamed(selectedCourse.slug, trimmed);
      setBankData((cur) => (cur && cur.slug === selectedCourse.slug ? { ...cur, course: trimmed } : cur));
      setRenaming(false);
      if (data.commit?.id) {
        setLastCommit({ slug: selectedCourse.slug, commitId: data.commit.id, summary: data.commit.summary || `已重命名为《${trimmed}》` });
      }
      showToast(`已将题库重命名为《${trimmed}》并记录到变更历史`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重命名失败");
    } finally {
      setRenameBusy(false);
    }
  };

  const runBankDedup = async () => {
    if (!selectedCourse || dedupBusy || batchRunning) return;
    setDedupBusy(true);
    try {
      const res = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(selectedCourse.slug)}/dedup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({})) as {
        removedCount?: number;
        beforeCount?: number;
        afterCount?: number;
        dsCheckedCount?: number;
        commit?: { id?: string; summary?: string };
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "查重失败");
      loadBankQuestions(selectedCourse.slug);
      refreshCourses();
      const removedCount = data.removedCount || 0;
      const summary = removedCount > 0
        ? `查重完成，移除 ${removedCount} 题（${data.beforeCount}→${data.afterCount}）`
        : "查重完成，无重复题";
      if (data.commit?.id) {
        setLastCommit({ slug: selectedCourse.slug, commitId: data.commit.id, summary });
      }
      showToast(summary);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "查重失败");
    } finally {
      setDedupBusy(false);
    }
  };

  const runBatchDedupAll = async () => {
    if (batchRunning || dedupBusy || !courses.length) return;
    setConfirmBatchDedup(false);
    setBatchRunning(true);
    batchAbortRef.current = false;
    const targets = [...courses];
    setBatchItems([]);
    setBatchProgress({ done: 0, total: targets.length, currentCourse: targets[0]?.course || "" });
    let totalRemoved = 0;

    for (let i = 0; i < targets.length; i += 1) {
      if (batchAbortRef.current) break;
      const target = targets[i];
      setBatchProgress({ done: i, total: targets.length, currentCourse: target.course });
      try {
        const res = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(target.slug)}/dedup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => ({})) as {
          beforeCount?: number;
          afterCount?: number;
          removedCount?: number;
          commit?: { id?: string };
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "查重失败");
        const removed = data.removedCount || 0;
        totalRemoved += removed;
        setBatchItems((prev) => [
          {
            slug: target.slug,
            course: target.course,
            status: "ok",
            beforeCount: data.beforeCount,
            afterCount: data.afterCount,
            removedCount: removed,
            commitId: data.commit?.id,
          },
          ...prev,
        ]);
      } catch (err) {
        setBatchItems((prev) => [
          {
            slug: target.slug,
            course: target.course,
            status: "error",
            error: err instanceof Error ? err.message : "查重失败",
          },
          ...prev,
        ]);
      }
      setBatchProgress({ done: i + 1, total: targets.length, currentCourse: target.course });
    }

    setBatchRunning(false);
    refreshCourses();
    if (effectiveSlug) loadBankQuestions(effectiveSlug);
    showToast(
      batchAbortRef.current
        ? `已停止全库查重，共移除 ${totalRemoved} 题`
        : `全库查重完成，共移除 ${totalRemoved} 题`,
    );
  };

  const triggerAiExplanations = async () => {
    if (!selectedCourse || !isSuperAdmin || aiExpStarting || isAiExpRunning) return;
    const fullyCovered = Boolean(
      activeAiExpStatus
      && activeAiExpStatus.totalQuestions > 0
      && activeAiExpStatus.coveredCount >= activeAiExpStatus.totalQuestions,
    );
    if (fullyCovered) {
      const ok = window.confirm(`《${selectedCourse.course}》全部 ${activeAiExpStatus?.totalQuestions} 题已有 AI 解析，确定覆盖重新生成吗？`);
      if (!ok) return;
    }
    setAiExpStarting(true);
    try {
      const res = await authenticatedFetch(
        `/api/ai/admin/banks/${encodeURIComponent(selectedCourse.slug)}/ai-explanations/generate`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ overwrite: fullyCovered }),
        },
      );
      const data = await res.json().catch(() => ({})) as { slug?: string; job?: AiExpJob; error?: string };
      if (!res.ok) throw new Error(data.error || "启动 AI 解析失败");
      if (data.job) {
        setAiExpStatus({
          slug: selectedCourse.slug,
          totalQuestions: data.job.totalQuestions,
          coveredCount: fullyCovered ? 0 : (activeAiExpStatus?.coveredCount ?? 0),
          job: data.job,
        });
      }
      showToast(`后台已开始为《${selectedCourse.course}》生成 AI 解析`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "启动 AI 解析失败");
    } finally {
      setAiExpStarting(false);
    }
  };

  const submitDeleteBank = async () => {
    if (!selectedCourse || deletingBank) return;
    setDeletingBank(true);
    try {
      const res = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(selectedCourse.slug)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || "删除题库失败");
      const name = selectedCourse.course;
      const slug = selectedCourse.slug;
      setConfirmDeleteBank(false);
      setAdminTargetSlug("");
      setSelectedSlug("");
      setBankData(null);
      handleBankDeleted(slug);
      showToast(`已删除题库《${name}》`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除题库失败");
    } finally {
      setDeletingBank(false);
    }
  };

  const openEditor = (q: Question) => {
    setEditError("");
    setDraft(makeDraft(q));
  };

  const updateDraftType = (nextType: QuestionType) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const isText = nextType === "fill_blank" || nextType === "short_answer";
      let nextOptions = prev.options;
      if (!isText && nextOptions.length < 2) {
        nextOptions = nextType === "true_false"
          ? [{ key: "A", value: "正确" }, { key: "B", value: "错误" }]
          : [{ key: "A", value: "" }, { key: "B", value: "" }, { key: "C", value: "" }, { key: "D", value: "" }];
      }
      const nextAnswers = isText
        ? prev.answers
        : nextType === "multiple_choice"
          ? prev.answers.filter((a) => nextOptions.some((o) => o.key === a))
          : prev.answers.filter((a) => nextOptions.some((o) => o.key === a)).slice(0, 1);
      return {
        ...prev,
        type: nextType,
        options: nextOptions,
        answers: nextAnswers,
        textAnswers: isText ? (prev.textAnswers || prev.answers.join("\n")) : prev.textAnswers,
      };
    });
  };

  const toggleDraftAnswer = (optKey: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      if (prev.type === "multiple_choice") {
        const has = prev.answers.includes(optKey);
        const next = has ? prev.answers.filter((k) => k !== optKey) : [...prev.answers, optKey].sort();
        return { ...prev, answers: next };
      }
      return { ...prev, answers: prev.answers.includes(optKey) ? [] : [optKey] };
    });
  };

  const addDraftOption = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      const used = new Set(prev.options.map((o) => o.key));
      let nextKey = "";
      for (const ch of OPTION_LETTERS) {
        if (!used.has(ch)) { nextKey = ch; break; }
      }
      if (!nextKey) nextKey = `O${prev.options.length + 1}`;
      return { ...prev, options: [...prev.options, { key: nextKey, value: "" }] };
    });
  };

  const removeDraftOption = (idx: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const removedKey = prev.options[idx]?.key;
      const nextOpts = prev.options.filter((_, i) => i !== idx);
      return {
        ...prev,
        options: nextOpts,
        answers: prev.answers.filter((a) => a !== removedKey),
      };
    });
  };

  const saveQuestionEdit = async () => {
    if (!draft || !activeBank || savingQuestion) return;
    const isText = draft.type === "fill_blank" || draft.type === "short_answer";
    const optionsObj: Record<string, string> = {};
    if (!isText) {
      for (const row of draft.options) {
        const k = row.key.trim();
        const v = row.value.trim();
        if (k && v) optionsObj[k] = v;
      }
    }
    const answers = isText
      ? draft.textAnswers.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      : draft.answers.filter((k) => Object.hasOwn(optionsObj, k));

    setSavingQuestion(true);
    setEditError("");
    try {
      const res = await authenticatedFetch(
        `/api/ai/banks/${encodeURIComponent(activeBank.slug)}/questions/${encodeURIComponent(draft.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: draft.type,
            section: draft.section.trim(),
            question: draft.question.trim(),
            options: optionsObj,
            answers,
            explanation: draft.explanation.trim(),
            note: draft.note.trim(),
          }),
        },
      );
      const data = await res.json().catch(() => ({})) as { ok?: boolean; changed?: boolean; question?: Question; commit?: { id?: string; summary?: string }; error?: string };
      if (!res.ok) throw new Error(data.error || "保存题目失败");
      if (data.question) {
        setBankData((cur) => (cur && cur.slug === activeBank.slug
          ? { ...cur, questions: cur.questions.map((item) => (item.id === draft.id ? data.question! : item)) }
          : cur));
      }
      refreshCourses();
      if (data.commit?.id) {
        setLastCommit({ slug: activeBank.slug, commitId: data.commit.id, summary: data.commit.summary || "题目已更新" });
      }
      setDraft(null);
      showToast(data.changed === false ? "题目内容未变化" : "题目已更新，可点击上方按钮在新页面查看 Diff");
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "保存题目失败");
    } finally {
      setSavingQuestion(false);
    }
  };

  const confirmDeleteQuestion = async (questionId: string) => {
    if (!activeBank || deletingQId) return;
    setDeletingQId(questionId);
    try {
      const res = await authenticatedFetch(
        `/api/ai/banks/${encodeURIComponent(activeBank.slug)}/questions/${encodeURIComponent(questionId)}`,
        { method: "DELETE" },
      );
      const data = await res.json().catch(() => ({})) as { questionCount?: number; commit?: { id?: string; summary?: string }; error?: string };
      if (!res.ok) throw new Error(data.error || "删除题目失败");
      setBankData((cur) => (cur && cur.slug === activeBank.slug
        ? { ...cur, questionCount: data.questionCount ?? Math.max(0, cur.questions.length - 1), questions: cur.questions.filter((item) => item.id !== questionId) }
        : cur));
      setConfirmDeleteQId(null);
      refreshCourses();
      if (data.commit?.id) {
        setLastCommit({ slug: activeBank.slug, commitId: data.commit.id, summary: data.commit.summary || "已删除题目" });
      }
      showToast("题目已删除，可点击上方按钮在新页面查看 Diff");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除题目失败");
    } finally {
      setDeletingQId(null);
    }
  };

  return (
    <div className="admin-page">
      <div className="admin-container">
        <header className="admin-topbar">
          <div className="admin-title-group">
            <button type="button" className="profile-back-btn" onClick={() => goBack("/")}>
              <ArrowLeft aria-hidden="true" />
              <span>返回</span>
            </button>
            <span className="admin-badge-pill">
              <ShieldCheck aria-hidden="true" />
              <span>{isSuperAdmin ? "超级管理员后台" : "管理员后台"}</span>
            </span>
            <div className="admin-mode-tabs" role="tablist" aria-label="后台模块">
              <button
                type="button"
                role="tab"
                aria-selected={adminTab === "banks"}
                className={adminTab === "banks" ? "active" : ""}
                onClick={() => updateAdminUrl("banks", urlBankSlug)}
              >
                <Folder aria-hidden="true" />
                <span>题库管理</span>
              </button>
              {isSuperAdmin && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={adminTab === "users"}
                  className={adminTab === "users" ? "active" : ""}
                  onClick={() => updateAdminUrl("users")}
                >
                  <Users aria-hidden="true" />
                  <span>用户管理</span>
                </button>
              )}
              <button
                type="button"
                role="tab"
                aria-selected={adminTab === "announcement"}
                className={adminTab === "announcement" ? "active" : ""}
                onClick={() => updateAdminUrl("announcement")}
              >
                <Megaphone aria-hidden="true" />
                <span>滚动公告</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={adminTab === "skins"}
                className={adminTab === "skins" ? "active" : ""}
                onClick={() => updateAdminUrl("skins")}
              >
                <Palette aria-hidden="true" />
                <span>外观皮肤</span>
              </button>
            </div>
          </div>
          {adminTab === "banks" && (
            <div className="admin-topbar-right">
              <span className="admin-summary-meta">共 {courses.length} 门题库 · 每次更新均可独立链接查看 Diff</span>
              <button
                type="button"
                className="admin-btn dedup"
                disabled={batchRunning || dedupBusy || courses.length === 0}
                onClick={() => setConfirmBatchDedup((v) => !v)}
              >
                <Sparkles aria-hidden="true" />
                <span>{batchRunning ? `全库查重中 (${batchProgress.done}/${batchProgress.total})` : "一键全库查重"}</span>
              </button>
            </div>
          )}
        </header>

        {isSuperAdmin && adminTab === "users" ? (
          <AdminUsersPanel onViewUser={openUserProfile} onToast={showToast} />
        ) : adminTab === "announcement" ? (
          <AdminAnnouncementPanel onToast={showToast} />
        ) : adminTab === "skins" ? (
          <AdminSkinsPanel activeSkin={adminSkin} onSelectSkin={setAdminSkin} />
        ) : (
        <>

        {confirmBatchDedup && !batchRunning && (
          <div className="admin-batch-panel" role="region" aria-label="确认全库查重">
            <div className="admin-batch-head">
              <strong><Sparkles aria-hidden="true" />对全部 {courses.length} 门题库依次执行 LCS + DeepSeek 智能查重？</strong>
              <div className="admin-commit-banner-actions">
                <button type="button" className="admin-btn" onClick={() => setConfirmBatchDedup(false)}>取消</button>
                <button type="button" className="admin-btn dedup" onClick={() => void runBatchDedupAll()}>开始一键全库查重</button>
              </div>
            </div>
            <span className="admin-summary-meta">逐库扫描并由后台 DeepSeek 判重，查重完成后自动生成独立 Diff 页面并标记为「管理员更新」。</span>
          </div>
        )}

        {(batchRunning || batchItems.length > 0) && (
          <section className="admin-batch-panel" aria-label="全库查重进度与结果">
            <div className="admin-batch-head">
              <strong>
                <Sparkles aria-hidden="true" />
                {batchRunning
                  ? `正在查重 (${batchProgress.done}/${batchProgress.total})：${batchProgress.currentCourse}`
                  : `全库查重结果（已处理 ${batchItems.length} 门题库）`}
              </strong>
              <div className="admin-commit-banner-actions">
                {batchRunning ? (
                  <button type="button" className="admin-btn danger" onClick={() => { batchAbortRef.current = true; }}>停止后续</button>
                ) : (
                  <button type="button" className="admin-btn" onClick={() => setBatchItems([])}>收起结果</button>
                )}
              </div>
            </div>
            {batchProgress.total > 0 && (
              <div className="admin-batch-progress">
                <i style={{ width: `${Math.round((batchProgress.done / batchProgress.total) * 100)}%` }} />
              </div>
            )}
            {batchItems.length > 0 && (
              <ul className="admin-batch-list">
                {batchItems.map((item) => (
                  <li key={item.slug} className={item.status === "error" ? "error" : undefined}>
                    <span>{item.course}</span>
                    <span className="admin-batch-meta">
                      {item.status === "error" ? (
                        <span>失败：{item.error}</span>
                      ) : (
                        <>
                          <span>
                            {item.removedCount
                              ? `移除 ${item.removedCount} 道（${item.beforeCount}→${item.afterCount}）`
                              : `无重复（${item.afterCount} 题）`}
                          </span>
                          {item.commitId && (
                            <a
                              href={`/banks/${encodeURIComponent(item.slug)}/commits/${encodeURIComponent(item.commitId)}`}
                              className="git-detail-toggle git-diff-link"
                              onClick={(event) => openCommitHref(event, `/banks/${encodeURIComponent(item.slug)}/commits/${encodeURIComponent(item.commitId!)}`)}
                            >
                              <span>查看 Diff</span>
                              <ArrowUpRight aria-hidden="true" />
                            </a>
                          )}
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <div className="admin-workspace">
          <aside className="admin-sidebar" aria-label="全部题库列表">
            <label className="admin-search-box">
              <Search aria-hidden="true" />
              <input
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
                placeholder="搜索题库名称…"
              />
            </label>
            <ul className="admin-bank-list">
              {!coursesLoaded ? (
                <li className="admin-list-empty">正在加载题库…</li>
              ) : filteredBanks.length === 0 ? (
                <li className="admin-list-empty">没有匹配的题库</li>
              ) : filteredBanks.map((course) => (
                <li key={course.slug}>
                  <button
                    type="button"
                    className={`admin-bank-item ${course.slug === effectiveSlug ? "active" : ""}`}
                    onClick={() => selectBank(course.slug)}
                  >
                    <Folder aria-hidden="true" />
                    <div className="admin-bank-item-copy">
                      <strong>{course.course}</strong>
                      <small>{course.questionCount} 题 · {course.uploadedBy?.name || "历史导入"}</small>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="admin-editor-pane">
            {!selectedCourse ? (
              <div className="admin-empty-pane">请选择左侧任意题库开始管理</div>
            ) : (
              <>
                <div className="admin-bank-header">
                  {renaming ? (
                    <form
                      className="admin-rename-box"
                      onSubmit={(e) => { e.preventDefault(); void submitRename(); }}
                    >
                      <div className="admin-rename-inputs">
                        <input
                          value={renameDraft}
                          maxLength={80}
                          autoFocus
                          disabled={renameBusy}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          placeholder="输入新的题库名称"
                        />
                        <input
                          value={renameNote}
                          maxLength={200}
                          disabled={renameBusy}
                          onChange={(e) => setRenameNote(e.target.value)}
                          placeholder="修改备注（选填，将公开显示在变更记录中）"
                        />
                      </div>
                      <div className="admin-rename-actions">
                        <button type="submit" className="admin-btn primary" disabled={renameBusy}>
                          <Check aria-hidden="true" />{renameBusy ? "保存中…" : "保存名称"}
                        </button>
                        <button type="button" className="admin-btn" disabled={renameBusy} onClick={() => setRenaming(false)}>
                          <X aria-hidden="true" />取消
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="admin-bank-heading">
                        <h1>{selectedCourse.course}</h1>
                        <div className="admin-bank-sub">
                          <span>共 {activeBank ? activeBank.questions.length : selectedCourse.questionCount} 题</span>
                          <span>·</span>
                          <span className="admin-uploader-inline">
                            <UserAvatar user={selectedCourse.uploadedBy || { name: "历史导入" }} size={16} />
                            <span><UserDisplayName userId={selectedCourse.uploadedBy?.id} name={selectedCourse.uploadedBy?.name || "历史导入"} /></span>
                          </span>
                          {isSuperAdmin && activeAiExpStatus && (
                            <>
                              <span>·</span>
                              <span>AI 解析 {activeAiExpStatus.coveredCount}/{activeAiExpStatus.totalQuestions}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="admin-bank-actions">
                        <button type="button" className="admin-btn" onClick={() => openBank(selectedCourse)}>
                          <ExternalLink aria-hidden="true" />查看详情页
                        </button>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            className="admin-btn ai-exp"
                            disabled={aiExpStarting || isAiExpRunning || !activeBank?.questions.length}
                            onClick={() => void triggerAiExplanations()}
                          >
                            <BookOpen aria-hidden="true" />
                            {aiExpStarting
                              ? "启动中…"
                              : isAiExpRunning
                                ? `生成 AI 解析中 (${activeAiExpStatus?.job?.completed ?? 0}/${activeAiExpStatus?.job?.totalQuestions ?? selectedCourse.questionCount})`
                                : activeAiExpStatus && activeAiExpStatus.totalQuestions > 0 && activeAiExpStatus.coveredCount >= activeAiExpStatus.totalQuestions
                                  ? "重生成 AI 解析"
                                  : activeAiExpStatus && activeAiExpStatus.coveredCount > 0
                                    ? "补全 AI 解析"
                                    : "一键添加 AI 解析"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="admin-btn dedup"
                          disabled={dedupBusy || batchRunning}
                          onClick={() => void runBankDedup()}
                        >
                          <Sparkles aria-hidden="true" />{dedupBusy ? "AI 查重中…" : "一键查重"}
                        </button>
                        <button type="button" className="admin-btn primary" onClick={startRename}>
                          <Pencil aria-hidden="true" />改题库名
                        </button>
                        <button
                          type="button"
                          className="admin-btn danger"
                          onClick={() => setConfirmDeleteBank((v) => !v)}
                        >
                          <Trash2 aria-hidden="true" />删除题库
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {isSuperAdmin && activeAiExpStatus?.job && (activeAiExpStatus.job.status === "running" || activeAiExpStatus.job.status === "failed") && (
                  <div className={`admin-ai-exp-bar ${activeAiExpStatus.job.status === "failed" ? "is-failed" : ""}`} role="status">
                    <div className="admin-ai-exp-row">
                      <span>
                        {activeAiExpStatus.job.status === "running"
                          ? `后台 DeepSeek 正在生成 AI 解析：${activeAiExpStatus.job.completed} / ${activeAiExpStatus.job.totalQuestions} 题${activeAiExpStatus.job.failed ? `（失败 ${activeAiExpStatus.job.failed}）` : ""}`
                          : `AI 解析生成失败：${activeAiExpStatus.job.error || "请稍后重试"}`}
                      </span>
                      {activeAiExpStatus.job.status === "running" && activeAiExpStatus.job.totalQuestions > 0 && (
                        <b>{Math.min(100, Math.round((activeAiExpStatus.job.completed / activeAiExpStatus.job.totalQuestions) * 100))}%</b>
                      )}
                    </div>
                    {activeAiExpStatus.job.status === "running" && activeAiExpStatus.job.totalQuestions > 0 && (
                      <div className="admin-ai-exp-track">
                        <i style={{ width: `${Math.min(100, Math.round((activeAiExpStatus.job.completed / activeAiExpStatus.job.totalQuestions) * 100))}%` }} />
                      </div>
                    )}
                  </div>
                )}

                {lastCommit && lastCommit.slug === selectedCourse.slug && (
                  <div className="admin-commit-banner" role="status">
                    <span className="admin-commit-banner-text">
                      <Sparkles aria-hidden="true" />
                      <span>{lastCommit.summary}</span>
                    </span>
                    <div className="admin-commit-banner-actions">
                      <a
                        href={`/banks/${encodeURIComponent(lastCommit.slug)}/commits/${encodeURIComponent(lastCommit.commitId)}`}
                        className="admin-diff-jump"
                        onClick={(event) => openCommitHref(event, `/banks/${encodeURIComponent(lastCommit.slug)}/commits/${encodeURIComponent(lastCommit.commitId)}`)}
                      >
                        <span>在新页面查看 Diff</span>
                        <ArrowUpRight aria-hidden="true" />
                      </a>
                      <button type="button" className="admin-btn" onClick={() => setLastCommit(null)}>关闭</button>
                    </div>
                  </div>
                )}

                {confirmDeleteBank && (
                  <div className="admin-danger-banner" role="alert">
                    <span>确定彻底删除《{selectedCourse.course}》及全部题目、刷题进度与评论？此操作不可撤销。</span>
                    <div>
                      <button type="button" className="admin-btn" disabled={deletingBank} onClick={() => setConfirmDeleteBank(false)}>取消</button>
                      <button type="button" className="admin-btn danger-solid" disabled={deletingBank} onClick={() => void submitDeleteBank()}>
                        {deletingBank ? "删除中…" : "确认删除"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="admin-q-toolbar">
                  <label className="admin-search-box">
                    <Search aria-hidden="true" />
                    <input
                      value={qSearch}
                      onChange={(e) => { setQSearch(e.target.value); setQPage(1); }}
                      placeholder="按题干、选项、章节或题目 ID 搜索…"
                    />
                  </label>
                  <select
                    className="admin-type-select"
                    value={qTypeFilter}
                    aria-label="按题型筛选"
                    onChange={(e) => { setQTypeFilter(e.target.value); setQPage(1); }}
                  >
                    <option value="all">全部题型</option>
                    {TYPE_OPTIONS.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                    <option value="pending">答案待核对</option>
                  </select>
                  <span className="admin-q-count">匹配 {filteredQuestions.length} 题</span>
                </div>

                {loadingBank && !activeBank ? (
                  <div className="admin-empty-pane">正在加载题目列表…</div>
                ) : bankError ? (
                  <div className="admin-empty-pane">
                    <p>{bankError}</p>
                    <button type="button" className="admin-btn" onClick={() => loadBankQuestions(effectiveSlug)}>重试</button>
                  </div>
                ) : visibleQuestions.length === 0 ? (
                  <div className="admin-empty-pane">当前筛选条件下没有题目</div>
                ) : (
                  <>
                    <div className="admin-q-scroll" ref={qScrollRef}>
                      <ol className="admin-q-list">
                        {visibleQuestions.map((q) => {
                          const globalIndex = (activeBank?.questions.indexOf(q) ?? -1) + 1;
                          const optEntries = Object.entries(q.options || {}).sort(([a], [b]) => a.localeCompare(b));
                          const answerSet = new Set((q.answers || []).map((a) => a.trim().toUpperCase()));
                          const isConfirming = confirmDeleteQId === q.id;
                          return (
                            <li key={q.id} className={`admin-q-card ${isConfirming ? "confirming" : ""}`}>
                              <div className="admin-q-head">
                                <div className="admin-q-meta">
                                  <span className="admin-q-no">#{globalIndex}</span>
                                  <span className="admin-q-type">{TYPE_LABELS[q.type] || q.type}</span>
                                  {q.section && <span className="admin-q-section">{q.section}</span>}
                                  <code className="admin-q-id">{q.id}</code>
                                </div>
                                <div className="admin-q-btns">
                                  <button type="button" className="admin-icon-btn" onClick={() => openEditor(q)}>
                                    <Pencil aria-hidden="true" /><span>编辑</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-icon-btn danger"
                                    onClick={() => setConfirmDeleteQId(isConfirming ? null : q.id)}
                                  >
                                    <Trash2 aria-hidden="true" /><span>删除</span>
                                  </button>
                                </div>
                              </div>

                              <p className="admin-q-stem">{q.question}</p>

                              {optEntries.length > 0 && (
                                <ul className="admin-q-options">
                                  {optEntries.map(([k, v]) => (
                                    <li key={k} className={answerSet.has(k.trim().toUpperCase()) ? "is-correct" : undefined}>
                                      <b>{k}</b>
                                      <span>{v}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}

                              <div className="admin-q-footer">
                                <span className={`admin-q-ans ${q.answers.length ? "" : "pending"}`}>
                                  答案：{q.answers.length ? q.answers.join("、") : "待核对"}
                                </span>
                                {q.explanation?.trim() && (
                                  <span className="admin-q-exp">解析：{q.explanation}</span>
                                )}
                                {isSuperAdmin && aiExpMap[q.id]?.explanation && (
                                  <span className="admin-q-ai-exp">AI 解析：{aiExpMap[q.id].explanation}</span>
                                )}
                              </div>

                              {isConfirming && (
                                <div className="admin-inline-confirm" role="alert">
                                  <span>确认删除第 #{globalIndex} 题？删除记录将写入题库变更历史。</span>
                                  <div>
                                    <button type="button" className="admin-btn" disabled={deletingQId === q.id} onClick={() => setConfirmDeleteQId(null)}>取消</button>
                                    <button
                                      type="button"
                                      className="admin-btn danger-solid"
                                      disabled={deletingQId === q.id}
                                      onClick={() => void confirmDeleteQuestion(q.id)}
                                    >
                                      {deletingQId === q.id ? "删除中…" : "确认删除"}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                    <div className="admin-q-pager">
                      <ListPagination
                        page={safePage}
                        pageSize={PAGE_SIZE}
                        total={filteredQuestions.length}
                        onPage={(nextPage) => {
                          setQPage(nextPage);
                          qScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      />
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        </div>
        </>
        )}
      </div>

      <Dialog
        open={Boolean(draft)}
        onClose={() => { if (!savingQuestion) setDraft(null); }}
        fullWidth
        maxWidth="md"
        slotProps={{ paper: { className: "soft-dialog admin-edit-dialog" } }}
      >
        {draft && (
          <>
            <DialogTitle>
              <div className="dialog-heading">
                <span className="dialog-icon"><Pencil /></span>
                <div>
                  <strong>编辑题目</strong>
                  <small>{selectedCourse?.course} · ID: {draft.id}</small>
                </div>
                <button type="button" aria-label="关闭编辑弹窗" disabled={savingQuestion} onClick={() => setDraft(null)}>
                  <X />
                </button>
              </div>
            </DialogTitle>
            <DialogContent>
              <div className="admin-edit-form">
                <div className="admin-form-row-2">
                  <label className="admin-field">
                    <span>题型</span>
                    <select
                      value={draft.type}
                      disabled={savingQuestion}
                      onChange={(e) => updateDraftType(e.target.value as QuestionType)}
                    >
                      {TYPE_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                  </label>
                  <label className="admin-field">
                    <span>章节 / 小节</span>
                    <input
                      value={draft.section}
                      maxLength={200}
                      disabled={savingQuestion}
                      onChange={(e) => setDraft({ ...draft, section: e.target.value })}
                      placeholder="例如：第一章 导论"
                    />
                  </label>
                </div>

                <label className="admin-field">
                  <span>题干</span>
                  <textarea
                    rows={3}
                    maxLength={4000}
                    disabled={savingQuestion}
                    value={draft.question}
                    onChange={(e) => setDraft({ ...draft, question: e.target.value })}
                    placeholder="输入完整题干"
                  />
                </label>

                {draft.type === "fill_blank" || draft.type === "short_answer" ? (
                  <label className="admin-field">
                    <span>参考答案（多个答案请换行分隔）</span>
                    <textarea
                      rows={3}
                      maxLength={4000}
                      disabled={savingQuestion}
                      value={draft.textAnswers}
                      onChange={(e) => setDraft({ ...draft, textAnswers: e.target.value })}
                      placeholder="输入参考答案"
                    />
                  </label>
                ) : (
                  <div className="admin-field">
                    <div className="admin-options-head">
                      <span>选项与正确答案（点击左侧字母标为正确答案）</span>
                      <button type="button" className="admin-mini-add" disabled={savingQuestion} onClick={addDraftOption}>
                        <Plus aria-hidden="true" />添加选项
                      </button>
                    </div>
                    <div className="admin-options-editor">
                      {draft.options.map((opt, idx) => {
                        const isAns = draft.answers.includes(opt.key);
                        return (
                          <div key={`${opt.key}-${idx}`} className={`admin-opt-row ${isAns ? "is-correct" : ""}`}>
                            <button
                              type="button"
                              className={`admin-opt-toggle ${isAns ? "active" : ""}`}
                              title={isAns ? "取消设为正确答案" : "设为正确答案"}
                              aria-pressed={isAns}
                              disabled={savingQuestion}
                              onClick={() => toggleDraftAnswer(opt.key)}
                            >
                              {opt.key}
                            </button>
                            <input
                              value={opt.value}
                              maxLength={2000}
                              disabled={savingQuestion}
                              onChange={(e) => {
                                const next = [...draft.options];
                                next[idx] = { ...next[idx], value: e.target.value };
                                setDraft({ ...draft, options: next });
                              }}
                              placeholder={`选项 ${opt.key} 内容`}
                            />
                            {draft.options.length > 2 && (
                              <button
                                type="button"
                                className="admin-opt-del"
                                aria-label={`删除选项 ${opt.key}`}
                                disabled={savingQuestion}
                                onClick={() => removeDraftOption(idx)}
                              >
                                <X aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <label className="admin-field">
                  <span>题目解析</span>
                  <textarea
                    rows={2}
                    maxLength={4000}
                    disabled={savingQuestion}
                    value={draft.explanation}
                    onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
                    placeholder="选填：输入解析说明"
                  />
                </label>

                <label className="admin-field">
                  <span>修改备注（将展示在题库公开变更记录中）</span>
                  <input
                    value={draft.note}
                    maxLength={200}
                    disabled={savingQuestion}
                    onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                    placeholder="例如：修正错别字 / 核正标准答案"
                  />
                </label>

                {editError && <p className="auth-error" role="alert">{editError}</p>}

                <div className="admin-edit-actions">
                  <button type="button" className="admin-btn" disabled={savingQuestion} onClick={() => setDraft(null)}>取消</button>
                  <button type="button" className="admin-btn primary" disabled={savingQuestion} onClick={() => void saveQuestionEdit()}>
                    <Check aria-hidden="true" />{savingQuestion ? "保存中…" : "保存并发布修改"}
                  </button>
                </div>
              </div>
            </DialogContent>
          </>
        )}
      </Dialog>
    </div>
  );
}
