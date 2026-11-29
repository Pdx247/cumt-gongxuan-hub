"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle, TextField } from "@mui/material";
import {
  BookOpen, Camera, Check, ExternalLink, Folder, GraduationCap, LockKeyhole, LogOut,
  Mail, Pencil, Plus, Trash2, Upload, UserRound, X,
} from "lucide-react";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import { authenticatedFetch } from "../lib/authenticated-fetch";

type AccountUser = {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  avatarUrl?: string | null;
  isCumtVerified?: boolean;
  studentVerification?: { studentId: string; cumtEmail: string; verifiedAt: string } | null;
};
export type ConsoleCourse = {
  slug: string;
  course: string;
  sourceFile: string;
  generatedAt: string;
  questionCount: number;
  uploadedBy?: { id: string; name: string } | null;
  contributors?: { id: string; name: string }[];
};
type AccountProps = {
  open: boolean;
  user: AccountUser | null;
  courses: readonly ConsoleCourse[];
  practicedBankCount: number;
  onUser: (user: AccountUser | null) => void;
  onClose: () => void;
  onToast: (text: string) => void;
  onBankRenamed: (slug: string, course: string) => void;
  onBankDeleted: (slug: string) => void;
  onOpenCourse: (course: ConsoleCourse) => void;
  onOpenUpload: () => void;
  onOpenStudentVerify?: () => void;
};
type ConsoleTab = "profile" | "banks";
type AuthOptions = { status: "loading" } | { status: "error" } | { status: "ready"; emailCodeLogin: boolean };
type AuthResponse = { user?: AccountUser; message?: string; retryAfter?: number; expiresIn?: number };
type Cooldowns = Record<string, number>;
const COOLDOWN_KEY = "cumt-email-code-cooldowns-v2";
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const normalizeEmail = (value: string) => value.trim().toLowerCase();

function readCooldowns(): Cooldowns {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(COOLDOWN_KEY) || sessionStorage.getItem("cumt-login-code-cooldowns-v1") || "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).flatMap(([key, deadline]) => {
      const scoped = /^(login|registration):(.+)$/.exec(key);
      const email = scoped ? scoped[2] : key;
      return validEmail(email) && typeof deadline === "number" && Number.isFinite(deadline) && deadline > Date.now() ? [[scoped ? key : `login:${email}`, deadline]] : [];
    }));
  } catch { return {}; }
}

function retrySeconds(response: Response, data: AuthResponse, fallback = 60) {
  const header = response.headers.get("Retry-After");
  const seconds = header ? (/^\d+(\.\d+)?$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000) : data.retryAfter;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : fallback;
}

function recordCooldown(email: string, seconds: number) {
  const receivedAt = Date.now();
  const cooldowns = { ...readCooldowns(), [email]: receivedAt + seconds * 1000 };
  try { sessionStorage.setItem(COOLDOWN_KEY, JSON.stringify(cooldowns)); } catch { /* The caller retains the cooldown when storage is unavailable. */ }
  return { cooldowns, receivedAt };
}

async function postAuth(path: string, body?: object, signal?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`/api/ai/auth/${path}`, {
      method: "POST",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({})) as AuthResponse;
    return { response, data };
  } finally { window.clearTimeout(timer); signal?.removeEventListener("abort", abort); }
}

export default function AccountDialog({
  open,
  user,
  courses,
  practicedBankCount,
  onUser,
  onClose,
  onToast,
  onBankRenamed,
  onBankDeleted,
  onOpenCourse,
  onOpenUpload,
  onOpenStudentVerify,
}: AccountProps) {
  const [tab, setTab] = useState<ConsoleTab>("profile");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [nameBusy, setNameBusy] = useState(false);
  const [nameError, setNameError] = useState("");
  const [renamingSlug, setRenamingSlug] = useState<string | null>(null);
  const [bankNameDraft, setBankNameDraft] = useState("");
  const [bankBusySlug, setBankBusySlug] = useState<string | null>(null);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);
  const [bankError, setBankError] = useState("");
  const avatarInput = useRef<HTMLInputElement>(null);
  const previewUrl = useRef("");
  const avatarPending = useRef(false);
  const logoutPending = useRef(false);
  const alive = useRef(true);
  const accountRequest = useRef<AbortController | null>(null);

  const myBanks = useMemo(() => {
    if (!user) return [];
    return courses
      .filter((course) => course.uploadedBy?.id === user.id)
      .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt));
  }, [courses, user]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      accountRequest.current?.abort();
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    };
  }, []);

  const clearAvatar = () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = "";
    setAvatarPreview(""); setAvatarFile(null);
    if (avatarInput.current) avatarInput.current.value = "";
  };

  const close = () => {
    if (!avatarPending.current) { clearAvatar(); setAvatarError(""); }
    setError("");
    setEditingName(false);
    setNameError("");
    setRenamingSlug(null);
    setConfirmDeleteSlug(null);
    setBankError("");
    onClose();
  };

  const chooseAvatar = (file: File | undefined) => {
    if (!file || avatarPending.current || logoutPending.current) return;
    clearAvatar(); setAvatarError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setAvatarError("请选择 JPEG、PNG 或 WebP 图片。"); return; }
    if (!file.size || file.size > 5 * 1024 * 1024) { setAvatarError("请选择不超过 5 MB 的有效图片。"); return; }
    const preview = URL.createObjectURL(file);
    previewUrl.current = preview;
    setAvatarPreview(preview); setAvatarFile(file);
  };

  const uploadAvatar = async () => {
    if (!user || !avatarFile || avatarPending.current || logoutPending.current) return;
    avatarPending.current = true;
    setAvatarBusy(true); setAvatarError("");
    const controller = new AbortController();
    accountRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    try {
      const body = new FormData(); body.append("file", avatarFile);
      const response = await authenticatedFetch("/api/ai/auth/avatar", { method: "POST", body, signal: controller.signal });
      const data = await response.json() as { user?: AccountUser };
      if (!alive.current) return;
      if (!response.ok || !data.user) {
        if (response.status === 401) return;
        if (response.status === 413) throw new Error("图片过大，请选择不超过 5 MB 的图片。");
        if (response.status === 400 || response.status === 415) throw new Error("图片无法处理，请选择 JPEG、PNG 或 WebP 图片，像素不超过 1600 万。");
        if (response.status === 429) throw new Error("上传过于频繁，请稍后再试。");
        throw new Error("头像上传失败，请稍后重试。");
      }
      onUser(data.user); clearAvatar(); onToast("头像已更新");
    } catch (reason) { if (alive.current) setAvatarError(controller.signal.aborted ? "上传超时，请检查网络后重试。" : reason instanceof Error && reason.name === "Error" ? reason.message : "上传未完成，请检查网络后重试。"); }
    finally {
      window.clearTimeout(timeout); avatarPending.current = false;
      if (accountRequest.current === controller) accountRequest.current = null;
      if (alive.current) setAvatarBusy(false);
    }
  };

  const startEditName = () => {
    if (!user || nameBusy) return;
    setNameDraft(user.name);
    setNameError("");
    setEditingName(true);
  };

  const saveName = async () => {
    if (!user || nameBusy) return;
    const trimmed = nameDraft.trim().slice(0, 30);
    if (!trimmed) { setNameError("昵称不能为空"); return; }
    if (trimmed === user.name) { setEditingName(false); setNameError(""); return; }
    setNameBusy(true); setNameError("");
    try {
      const response = await authenticatedFetch("/api/ai/auth/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await response.json().catch(() => ({})) as { user?: AccountUser; error?: string };
      if (!alive.current) return;
      if (!response.ok || !data.user) {
        if (response.status === 401) return;
        throw new Error(data.error || "昵称修改失败，请稍后重试");
      }
      onUser(data.user);
      setEditingName(false);
      onToast("昵称已更新");
    } catch (reason) {
      if (alive.current) setNameError(reason instanceof Error ? reason.message : "昵称修改失败");
    } finally {
      if (alive.current) setNameBusy(false);
    }
  };

  const startRenameBank = (bank: ConsoleCourse) => {
    if (bankBusySlug) return;
    setConfirmDeleteSlug(null);
    setBankError("");
    setRenamingSlug(bank.slug);
    setBankNameDraft(bank.course);
  };

  const saveBankName = async (bank: ConsoleCourse) => {
    if (bankBusySlug) return;
    const trimmed = bankNameDraft.trim().slice(0, 80);
    if (!trimmed) { setBankError("题库名称不能为空"); return; }
    if (trimmed === bank.course) { setRenamingSlug(null); setBankError(""); return; }
    setBankBusySlug(bank.slug); setBankError("");
    try {
      const response = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(bank.slug)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ course: trimmed }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!alive.current) return;
      if (!response.ok) {
        if (response.status === 401) return;
        throw new Error(data.error || "重命名失败，请稍后重试");
      }
      setRenamingSlug(null);
      onBankRenamed(bank.slug, trimmed);
      onToast(`已重命名为《${trimmed}》`);
    } catch (reason) {
      if (alive.current) setBankError(reason instanceof Error ? reason.message : "重命名失败");
    } finally {
      if (alive.current) setBankBusySlug(null);
    }
  };

  const deleteBank = async (bank: ConsoleCourse) => {
    if (bankBusySlug) return;
    setBankBusySlug(bank.slug); setBankError("");
    try {
      const response = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(bank.slug)}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!alive.current) return;
      if (!response.ok) {
        if (response.status === 401) return;
        throw new Error(data.error || "删除失败，请稍后重试");
      }
      setConfirmDeleteSlug(null);
      setRenamingSlug((current) => (current === bank.slug ? null : current));
      onBankDeleted(bank.slug);
      onToast(`已删除《${bank.course}》`);
    } catch (reason) {
      if (alive.current) setBankError(reason instanceof Error ? reason.message : "删除失败");
    } finally {
      if (alive.current) setBankBusySlug(null);
    }
  };

  const logout = async () => {
    if (logoutPending.current || avatarPending.current || bankBusySlug) return;
    logoutPending.current = true;
    setBusy(true); setError("");
    const controller = new AbortController();
    accountRequest.current = controller;
    try {
      const { response } = await postAuth("logout", undefined, controller.signal);
      if (!alive.current) return;
      if (!response.ok) throw new Error();
      clearAvatar(); onUser(null); onClose(); onToast("已退出登录");
    } catch { if (alive.current) setError("退出登录失败，请稍后重试。"); }
    finally {
      logoutPending.current = false;
      if (accountRequest.current === controller) accountRequest.current = null;
      if (alive.current) setBusy(false);
    }
  };

  return <Dialog open={open} onClose={close} fullWidth maxWidth={user ? "sm" : "xs"} slotProps={{ paper: { className: `soft-dialog account-dialog ${user ? "console-dialog" : ""}` } }}>
    <DialogTitle><div className="dialog-heading"><span className="dialog-icon">{user ? <UserRound /> : <LockKeyhole />}</span><div><strong>{user ? "个人控制台" : "欢迎回来"}</strong><small>{user ? user.email : "cumt公选课备考平台"}</small></div><button aria-label="关闭个人控制台" onClick={close}><X /></button></div></DialogTitle>
    <DialogContent>{user ? <div className="account-panel">
      <div className="console-tabs" role="tablist" aria-label="控制台功能">
        <button type="button" role="tab" aria-selected={tab === "profile"} className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")}>
          <UserRound aria-hidden="true" />账号资料
        </button>
        <button type="button" role="tab" aria-selected={tab === "banks"} className={tab === "banks" ? "active" : ""} onClick={() => setTab("banks")}>
          <Folder aria-hidden="true" />我的题库
          <span className="console-tab-badge">{myBanks.length}</span>
        </button>
      </div>

      {tab === "profile" ? <div className="console-profile-tab">
        <section className="console-profile-card" aria-label="个人信息">
          <div className="console-avatar-row">
            <UserAvatar user={user} size={68} preview={avatarPreview || undefined} />
            <div className="console-identity">
              {editingName ? <form className="console-name-form" onSubmit={(event) => { event.preventDefault(); void saveName(); }}>
                <input
                  type="text"
                  value={nameDraft}
                  maxLength={30}
                  disabled={nameBusy}
                  aria-label="新昵称"
                  autoFocus
                  onChange={(event) => { setNameDraft(event.target.value); setNameError(""); }}
                />
                <button type="submit" className="console-inline-save" disabled={nameBusy || !nameDraft.trim()} aria-label="保存昵称"><Check /></button>
                <button type="button" className="console-inline-cancel" disabled={nameBusy} aria-label="取消修改昵称" onClick={() => { setEditingName(false); setNameError(""); }}><X /></button>
              </form> : <div className="console-name-display">
                <strong><UserDisplayName userId={user.id} name={user.name} /></strong>
                <button type="button" className="console-icon-btn" aria-label="修改昵称" title="修改昵称" onClick={startEditName}><Pencil /></button>
              </div>}
              <span className="console-email-line"><Mail aria-hidden="true" />{user.email}</span>
              {nameError && <p className="auth-error" role="alert">{nameError}</p>}
            </div>
          </div>

          <input ref={avatarInput} type="file" className="avatar-file-input" accept="image/jpeg,image/png,image/webp" aria-label="选择头像图片" disabled={busy || avatarBusy} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; chooseAvatar(file); }} />
          <div className="account-avatar-actions">
            <button type="button" disabled={busy || avatarBusy} onClick={() => avatarInput.current?.click()}><Camera aria-hidden="true" />{avatarFile ? "重选图片" : "更换头像"}</button>
            {avatarFile && <>
              <button type="button" className="avatar-save" disabled={busy || avatarBusy} onClick={() => void uploadAvatar()}><Upload aria-hidden="true" />{avatarBusy ? "上传中…" : "确认上传"}</button>
              <button type="button" disabled={busy || avatarBusy} onClick={clearAvatar}>取消</button>
            </>}
          </div>
          {avatarFile && <p className="account-avatar-filename" title={avatarFile.name}>{avatarFile.name}</p>}
          {avatarError && <p className="auth-error" role="alert">{avatarError}</p>}
        </section>

        <div className="console-stats-row">
          <button type="button" className="console-stat-card clickable" onClick={() => setTab("banks")}>
            <span><Folder aria-hidden="true" />我提交的题库</span>
            <strong>{myBanks.length}</strong>
          </button>
          <div className="console-stat-card">
            <span><BookOpen aria-hidden="true" />已练习题库</span>
            <strong>{practicedBankCount}</strong>
          </div>
        </div>

        {onOpenStudentVerify && (
          <button type="button" className={`console-verify-card ${user.studentVerification ? "is-verified" : ""}`} onClick={onOpenStudentVerify}>
            <span className="console-verify-icon"><GraduationCap aria-hidden="true" /></span>
            <div className="console-verify-copy">
              <strong>{user.studentVerification ? "已通过 CUMT 学号实名认证" : "CUMT 学号实名认证（可选）"}</strong>
              <small>
                {user.studentVerification
                  ? `学号 ${user.studentVerification.studentId} · 首页已自动置顶您的考试`
                  : "绑定 @cumt.edu.cn 邮箱后，首页自动置顶您的考试题库"}
              </small>
            </div>
            <span className="console-verify-action">{user.studentVerification ? "查看" : "去认证"}</span>
          </button>
        )}

        <button className="logout-button" disabled={busy || avatarBusy} onClick={() => void logout()}><LogOut />{busy ? "正在退出…" : "退出登录"}</button>
        {error && <p className="auth-error" role="alert">{error}</p>}
      </div> : <div className="console-banks-tab">
        <div className="console-banks-toolbar">
          <span>我提交的公开题库（{myBanks.length}）</span>
          <button type="button" className="console-upload-btn" onClick={() => { close(); onOpenUpload(); }}><Plus aria-hidden="true" />上传题库</button>
        </div>
        {bankError && <p className="auth-error console-bank-error" role="alert">{bankError}</p>}
        {myBanks.length === 0 ? <div className="console-banks-empty">
          <Folder aria-hidden="true" />
          <p>暂无自己提交的题库</p>
          <button type="button" className="console-upload-primary" onClick={() => { close(); onOpenUpload(); }}><Upload aria-hidden="true" />去上传题库</button>
        </div> : <ul className="console-bank-list">
          {myBanks.map((bank) => {
            const isRenaming = renamingSlug === bank.slug;
            const isConfirming = confirmDeleteSlug === bank.slug;
            const isBusy = bankBusySlug === bank.slug;
            const otherContributors = (bank.contributors || []).filter((item) => item.id !== user.id).length;
            const dateText = bank.generatedAt ? new Date(bank.generatedAt).toLocaleDateString("zh-CN") : "";
            return <li key={bank.slug} className={`console-bank-item ${isConfirming ? "confirming" : ""}`}>
              <div className="console-bank-row">
                <span className="console-bank-icon"><Folder fill="currentColor" /></span>
                <div className="console-bank-info">
                  {isRenaming ? <form className="console-rename-form" onSubmit={(event) => { event.preventDefault(); void saveBankName(bank); }}>
                    <input
                      type="text"
                      value={bankNameDraft}
                      maxLength={80}
                      disabled={isBusy}
                      aria-label="题库名称"
                      autoFocus
                      onChange={(event) => { setBankNameDraft(event.target.value); setBankError(""); }}
                    />
                    <button type="submit" className="console-inline-save" disabled={isBusy || !bankNameDraft.trim()} aria-label="保存题库名称"><Check /></button>
                    <button type="button" className="console-inline-cancel" disabled={isBusy} aria-label="取消重命名" onClick={() => { setRenamingSlug(null); setBankError(""); }}><X /></button>
                  </form> : <button type="button" className="console-bank-title" onClick={() => { close(); onOpenCourse(bank); }}>
                    <span>{bank.course}</span>
                    <ExternalLink aria-hidden="true" />
                  </button>}
                  <small>{bank.questionCount} 题{dateText ? ` · ${dateText}` : ""}{otherContributors > 0 ? ` · ${otherContributors} 人共同贡献` : ""}</small>
                </div>
                {!isRenaming && <div className="console-bank-actions">
                  <button type="button" className="console-action-btn" disabled={Boolean(bankBusySlug)} aria-label={`重命名 ${bank.course}`} title="重命名" onClick={() => startRenameBank(bank)}><Pencil /></button>
                  <button type="button" className="console-action-btn danger" disabled={Boolean(bankBusySlug)} aria-label={`删除 ${bank.course}`} title="删除题库" onClick={() => { setRenamingSlug(null); setBankError(""); setConfirmDeleteSlug((current) => (current === bank.slug ? null : bank.slug)); }}><Trash2 /></button>
                </div>}
              </div>
              {isConfirming && <div className="console-delete-confirm" role="alert">
                <span>删除《{bank.course}》将一并清除题目、排行榜与分类，不可恢复。</span>
                <div>
                  <button type="button" disabled={isBusy} onClick={() => setConfirmDeleteSlug(null)}>取消</button>
                  <button type="button" className="danger-solid" disabled={isBusy} onClick={() => void deleteBank(bank)}>{isBusy ? "删除中…" : "确认删除"}</button>
                </div>
              </div>}
            </li>;
          })}
        </ul>}
      </div>}
    </div> : open && <AccountForm onUser={onUser} onClose={onClose} onToast={onToast} />}</DialogContent>
  </Dialog>;
}

function AccountForm({ onUser, onClose, onToast }: Pick<AccountProps, "onUser" | "onClose" | "onToast">) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loginMethod, setLoginMethod] = useState<"password" | "code">("password");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");
  const [sendMessage, setSendMessage] = useState("");
  const [options, setOptions] = useState<AuthOptions>({ status: "loading" });
  const [optionsRequest, setOptionsRequest] = useState(0);
  const [cooldowns, setCooldowns] = useState<Cooldowns>(readCooldowns);
  const [now, setNow] = useState(Date.now);
  const submitPending = useRef(false);
  const sendPending = useRef(false);
  const selection = useRef(0);
  const alive = useRef(true);
  const submitController = useRef<AbortController | null>(null);
  const normalizedEmail = normalizeEmail(email);
  const isCodeLogin = mode === "login" && loginMethod === "code";
  const needsCode = mode === "register" || isCodeLogin;
  const cooldownKey = `${mode === "register" ? "registration" : "login"}:${normalizedEmail}`;
  const codeAvailable = options.status === "ready" && options.emailCodeLogin;
  const remaining = Math.max(0, Math.ceil(((cooldowns[cooldownKey] || 0) - now) / 1000));

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; submitController.current?.abort(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    const timer = window.setTimeout(() => controller.abort(), 10_000);
    void fetch("/api/ai/auth/options", { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      const data = await response.json() as { emailCodeLogin?: boolean };
      if (!response.ok || typeof data.emailCodeLogin !== "boolean") throw new Error();
      if (!disposed) setOptions({ status: "ready", emailCodeLogin: data.emailCodeLogin });
    }).catch(() => { if (!disposed) setOptions({ status: "error" }); }).finally(() => window.clearTimeout(timer));
    return () => { disposed = true; window.clearTimeout(timer); controller.abort(); };
  }, [optionsRequest]);

  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 500);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, []);

  const clearMessages = () => {
    selection.current += 1;
    setCode(""); setError(""); setSendError(""); setSendMessage("");
  };
  const changeMode = (next: "login" | "register") => { if (next !== mode) { clearMessages(); setMode(next); } };
  const changeMethod = (next: "password" | "code") => { if (next !== loginMethod) { clearMessages(); setLoginMethod(next); } };
  const usePasswordLogin = () => { clearMessages(); setMode("login"); setLoginMethod("password"); };
  const sendCode = async () => {
    if (sendPending.current || submitPending.current || !codeAvailable || !validEmail(normalizedEmail) || remaining > 0) return;
    sendPending.current = true;
    setSending(true); setSendError(""); setSendMessage(""); setError("");
    const requestSelection = selection.current;
    const targetEmail = normalizedEmail;
    try {
      const { response, data } = await postAuth(mode === "register" ? "send-registration-code" : "send-login-code", { email: targetEmail });
      if (response.ok || response.status === 429) {
        const saved = recordCooldown(cooldownKey, retrySeconds(response, data));
        if (alive.current) { setCooldowns((current) => ({ ...current, ...saved.cooldowns })); setNow(saved.receivedAt); }
      }
      if (!alive.current || requestSelection !== selection.current) return;
      if (response.ok) {
        setCode("");
        setSendMessage(typeof data.message === "string" && data.message ? data.message : "请求已受理，请留意验证码邮件。");
      } else if (response.status === 429) setSendError("发送请求过于频繁，请倒计时结束后重试。");
      else if (response.status === 503) { setOptions({ status: "ready", emailCodeLogin: false }); setSendError("验证码服务暂不可用，已有账号可使用密码登录。"); }
      else if (response.status === 400) setSendError("请输入有效的邮箱地址。");
      else setSendError("验证码请求未成功，请稍后重试。");
    } catch { if (alive.current && requestSelection === selection.current) setSendError("网络连接失败，请检查网络后重试。"); }
    finally { sendPending.current = false; if (alive.current) setSending(false); }
  };
  const submit = async () => {
    if (submitPending.current || sendPending.current) return;
    if (!validEmail(normalizedEmail)) { setError("请输入有效的邮箱地址。"); return; }
    if (needsCode && (!codeAvailable || !/^\d{6}$/.test(code))) return;
    if (!isCodeLogin && (password.length < 8 || (mode === "register" && !name.trim()))) return;
    submitPending.current = true;
    setBusy(true); setError("");
    const controller = new AbortController();
    submitController.current = controller;
    try {
      const path = mode === "register" ? "register" : isCodeLogin ? "login-with-code" : "login";
      const body = mode === "register" ? { email: normalizedEmail, name: name.trim(), password, code } : isCodeLogin ? { email: normalizedEmail, code } : { email: normalizedEmail, password };
      const { response, data } = await postAuth(path, body, controller.signal);
      if (!alive.current) return;
      if (response.ok && data.user) {
        onUser(data.user); onClose(); onToast(mode === "register" ? "注册成功，已自动登录" : "登录成功");
      } else if (alive.current) {
        if (response.status === 429) setError("登录或注册尝试过于频繁，请稍后再试。");
        else if (response.status === 503 && needsCode) { setOptions({ status: "ready", emailCodeLogin: false }); setError("验证码服务暂不可用，已有账号可使用密码登录。"); }
        else if (mode === "register" && response.status === 409) setError("该邮箱已注册，请前往登录。");
        else if (isCodeLogin && (response.status === 400 || response.status === 401)) setError("验证码错误或已过期，请检查后重试。");
        else if (mode === "register" && response.status === 401) setError("注册验证码错误或已过期，请重新获取。");
        else if (mode === "login" && response.status === 401) setError("邮箱或密码不正确。");
        else if (mode === "register" && response.status === 400) setError("请检查昵称、邮箱及验证码，密码至少 8 位。");
        else setError("操作未成功，请稍后重试。");
      }
    } catch { if (alive.current) setError("网络连接失败，请检查网络后重试。"); }
    finally {
      submitPending.current = false;
      if (submitController.current === controller) submitController.current = null;
      if (alive.current) setBusy(false);
    }
  };
  const retryOptions = () => { setOptions({ status: "loading" }); setOptionsRequest((current) => current + 1); };
  const submitDisabled = busy || sending || !validEmail(normalizedEmail) || (needsCode && (!codeAvailable || !/^\d{6}$/.test(code))) || (!isCodeLogin && (password.length < 8 || (mode === "register" && !name.trim())));

  return <>
    <div className="auth-tabs" aria-label="账号操作"><button type="button" className={mode === "login" ? "active" : ""} aria-pressed={mode === "login"} disabled={busy} onClick={() => changeMode("login")}>登录</button><button type="button" className={mode === "register" ? "active" : ""} aria-pressed={mode === "register"} disabled={busy} onClick={() => changeMode("register")}>注册</button></div>
    {mode === "login" ? <div className="auth-login-methods" aria-label="登录方式"><button type="button" className={loginMethod === "password" ? "active" : ""} aria-pressed={loginMethod === "password"} disabled={busy} onClick={() => changeMethod("password")}>密码登录</button><button type="button" className={loginMethod === "code" ? "active" : ""} aria-pressed={loginMethod === "code"} disabled={busy} onClick={() => changeMethod("code")}>验证码登录</button></div> : <p className="registration-hint">填写账号信息，并使用邮箱验证码完成注册。</p>}
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {mode === "register" && <TextField fullWidth required disabled={busy} label="昵称" autoComplete="nickname" margin="normal" value={name} onChange={(event) => setName(event.target.value.slice(0, 30))} />}
      <TextField fullWidth required disabled={busy || sending} label={isCodeLogin ? "注册邮箱" : "邮箱"} type="email" autoComplete="email" margin="normal" value={email} onChange={(event) => { clearMessages(); setEmail(event.target.value); setNow(Date.now()); }} />
      {!isCodeLogin && <TextField fullWidth required disabled={busy} label="密码" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} margin="normal" value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }} helperText={mode === "register" ? "至少 8 位" : ""} />}
      {needsCode && <>
        {options.status === "loading" && <p className="auth-code-hint" role="status">正在确认验证码服务状态…</p>}
        {options.status === "error" && <div className="auth-code-notice" role="status"><p>暂时无法获取验证码服务状态。</p><div><button type="button" onClick={retryOptions}>重新加载</button><button type="button" onClick={usePasswordLogin}>使用密码登录</button></div></div>}
        {options.status === "ready" && !options.emailCodeLogin && <div className="auth-code-notice" role="status"><p>{mode === "register" ? "邮箱验证暂不可用，暂时无法注册。已有账号可使用密码登录。" : "验证码登录暂不可用，请使用密码登录。"}</p><div><button type="button" onClick={usePasswordLogin}>使用密码登录</button><button type="button" onClick={retryOptions}>重新检查</button></div></div>}
        <div className="code-row auth-code-row">
          <TextField fullWidth required disabled={busy || !codeAvailable} label="6 位验证码" autoComplete="one-time-code" value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setError(""); }} slotProps={{ htmlInput: { inputMode: "numeric", pattern: "[0-9]{6}", maxLength: 6, "aria-describedby": "login-code-help" } }} />
          <button type="button" disabled={sending || busy || !codeAvailable || !validEmail(normalizedEmail) || remaining > 0} onClick={sendCode}>{sending ? "正在请求…" : remaining > 0 ? `${remaining} 秒后重试` : "获取验证码"}</button>
        </div>
        <p id="login-code-help" className="auth-code-hint">{mode === "register" ? "请填写注册验证码，10 分钟内有效。" : "仅支持已注册邮箱，验证码 10 分钟内有效。"}若 1 分钟未收到请查看 QQ 垃圾箱，或检查是否切对登录/注册，或者换 163 邮箱/矿大邮箱。</p>
        {sendMessage && <p className="auth-code-status" role="status">{sendMessage}</p>}
        {sendError && <p className="auth-error" role="alert">{sendError}</p>}
      </>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button type="submit" className="submit-account" disabled={submitDisabled}>{busy ? mode === "register" ? "正在创建…" : "正在登录…" : mode === "login" ? "登录" : "创建账号"}</button>
    </form>
  </>;
}
