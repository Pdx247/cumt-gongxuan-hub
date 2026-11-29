"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Camera, Check, ExternalLink, Folder, GitMerge,
  LogOut, MessageSquare, Pencil, Share2, ShieldCheck, Sparkles, Trash2, Upload, UserRound, X,
} from "lucide-react";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import { setCachedAvatar, setCachedUserLevel, useUserLevel } from "../lib/avatar-directory";
import { computeUserLevel, levelProgressPercent, type UserLevelInfo } from "../lib/user-level";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import {
  buildCumulativeSeries,
  buildHeatmapGrid,
  buildWeeklySeries,
  formatChineseDateWithWeekday,
  formatShortDate,
  type HeatmapCell,
  type UserActivityPayload,
} from "../lib/activity-heatmap";

export type ProfileUser = {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  avatarUrl?: string | null;
};

export type ProfileCourse = {
  slug: string;
  course: string;
  sourceFile: string;
  generatedAt: string;
  questionCount: number;
  uploadedBy?: { id: string; name: string } | null;
  contributors?: { id: string; name: string }[];
};

type BankFilter = "all" | "uploaded" | "contributed";
type ActivityMode = "daily" | "weekly" | "cumulative";

function todayBeijingISO(): string {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}

function formatJoinDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}年${date.getMonth() + 1}月加入`;
}

type PublicProfilePayload = {
  user: {
    id: string;
    name: string;
    createdAt: string;
    avatarUrl?: string | null;
    isSelf?: boolean;
  };
  activity: UserActivityPayload;
  levelInfo?: UserLevelInfo;
};

export default function ProfilePage({
  user,
  targetUser,
  courses,
  serverProgress,
  refreshToken = 0,
  onBack,
  onViewSelf,
  onEditProfile,
  onOpenUpload,
  onOpenCourse,
  onBankRenamed,
  onBankDeleted,
  onLogout,
  onToast,
  hangerEligible = false,
  hangerActive = false,
  onToggleHanger,
  onOpenAdmin,
  onSendMessage,
}: {
  user: ProfileUser;
  targetUser?: { id: string; name?: string } | null;
  courses: readonly ProfileCourse[];
  serverProgress: Record<string, number>;
  refreshToken?: number;
  onBack: () => void;
  onViewSelf?: () => void;
  onEditProfile: () => void;
  onOpenUpload: () => void;
  onOpenCourse: (course: ProfileCourse) => void;
  onBankRenamed: (slug: string, nextCourse: string) => void;
  onBankDeleted: (slug: string) => void;
  onLogout: () => Promise<void>;
  onToast: (message: string) => void;
  hangerEligible?: boolean;
  hangerActive?: boolean;
  onToggleHanger?: () => void;
  onOpenAdmin?: () => void;
  onSendMessage?: (target: { id: string; name?: string }) => void;
}) {
  const profileId = targetUser?.id || user.id;
  const isSelf = profileId === user.id;
  const [remoteProfile, setRemoteProfile] = useState<PublicProfilePayload["user"] | null>(null);
  const [remoteLevel, setRemoteLevel] = useState<UserLevelInfo | null>(null);
  const [profileMissing, setProfileMissing] = useState(false);
  const [activity, setActivity] = useState<UserActivityPayload | null>(null);
  const [activityError, setActivityError] = useState(false);
  const [bankFilter, setBankFilter] = useState<BankFilter>("all");
  const [activityMode, setActivityMode] = useState<ActivityMode>("daily");
  const [hoveredCell, setHoveredCell] = useState<HeatmapCell | null>(null);
  const [hoveredWeek, setHoveredWeek] = useState<number | null>(null);
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);
  const [renamingSlug, setRenamingSlug] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [bankError, setBankError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const heatmapScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    if (isSelf) {
      void authenticatedFetch("/api/ai/auth/activity", { signal: controller.signal, cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<UserActivityPayload>) : Promise.reject(new Error())))
        .then((data) => {
          if (!controller.signal.aborted) {
            setActivity(data);
            setActivityError(false);
            setProfileMissing(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setActivityError(true);
        });
    } else {
      void authenticatedFetch(`/api/ai/users/${encodeURIComponent(profileId)}/profile`, { signal: controller.signal, cache: "no-store" })
        .then(async (res) => {
          if (res.status === 404) throw new Error("NOT_FOUND");
          if (!res.ok) throw new Error("LOAD_FAILED");
          return res.json() as Promise<PublicProfilePayload>;
        })
        .then((data) => {
          if (!controller.signal.aborted) {
            setRemoteProfile(data.user);
            setCachedAvatar(data.user.id, data.user.avatarUrl);
            if (data.levelInfo) {
              setRemoteLevel(data.levelInfo);
              setCachedUserLevel(data.user.id, data.levelInfo);
            }
            setActivity(data.activity);
            setActivityError(false);
            setProfileMissing(false);
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            if (err instanceof Error && err.message === "NOT_FOUND") setProfileMissing(true);
            else setActivityError(true);
          }
        });
    }
    return () => controller.abort();
  }, [isSelf, profileId, refreshToken]);

  const displayedUser = isSelf
    ? user
    : remoteProfile || {
      id: profileId,
      name: targetUser?.name || "同学",
      createdAt: "",
      avatarUrl: null,
    };

  // Auto-scroll heatmap to the most recent week on the right on narrow screens.
  useEffect(() => {
    if (activityMode === "daily" && heatmapScrollRef.current) {
      heatmapScrollRef.current.scrollLeft = heatmapScrollRef.current.scrollWidth;
    }
  }, [activityMode, activity]);

  const { uploadedBanks, contributedOnlyBanks, allMyBanks } = useMemo(() => {
    const uploaded: ProfileCourse[] = [];
    const contributed: ProfileCourse[] = [];
    for (const course of courses) {
      const isUploader = course.uploadedBy?.id === profileId;
      const isContributor = Boolean(course.contributors?.some((item) => item.id === profileId));
      if (isUploader) uploaded.push(course);
      else if (isContributor) contributed.push(course);
    }
    const sortByDate = (a: ProfileCourse, b: ProfileCourse) => b.generatedAt.localeCompare(a.generatedAt);
    uploaded.sort(sortByDate);
    contributed.sort(sortByDate);
    return {
      uploadedBanks: uploaded,
      contributedOnlyBanks: contributed,
      allMyBanks: [...uploaded, ...contributed].sort(sortByDate),
    };
  }, [courses, profileId]);

  const visibleBanks = bankFilter === "uploaded"
    ? uploadedBanks
    : bankFilter === "contributed"
      ? contributedOnlyBanks
      : allMyBanks;

  const today = activity?.today || todayBeijingISO();
  const dailyData = useMemo(() => activity?.daily || [], [activity]);
  const heatmap = useMemo(() => buildHeatmapGrid(dailyData, today, 52), [dailyData, today]);
  const weekly = useMemo(() => buildWeeklySeries(dailyData, today, 26), [dailyData, today]);
  const cumulative = useMemo(() => buildCumulativeSeries(dailyData, today), [dailyData, today]);

  const weeklyMax = useMemo(() => Math.max(1, ...weekly.map((item) => item.count)), [weekly]);
  const cumulativeMax = useMemo(() => Math.max(1, cumulative[cumulative.length - 1]?.cumulative || 0), [cumulative]);

  const startRename = (bank: ProfileCourse) => {
    if (busySlug) return;
    setConfirmDeleteSlug(null);
    setBankError("");
    setRenamingSlug(bank.slug);
    setNameDraft(bank.course);
  };

  const saveRename = async (bank: ProfileCourse) => {
    if (busySlug) return;
    const trimmed = nameDraft.trim().slice(0, 80);
    if (!trimmed) { setBankError("题库名称不能为空"); return; }
    if (trimmed === bank.course) { setRenamingSlug(null); setBankError(""); return; }
    setBusySlug(bank.slug);
    setBankError("");
    try {
      const res = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(bank.slug)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ course: trimmed }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) {
        if (res.status === 401) return;
        throw new Error(data.error || "重命名失败，请稍后重试");
      }
      setRenamingSlug(null);
      onBankRenamed(bank.slug, trimmed);
      onToast(`已重命名为《${trimmed}》`);
    } catch (err) {
      setBankError(err instanceof Error ? err.message : "重命名失败");
    } finally {
      setBusySlug(null);
    }
  };

  const confirmDelete = async (bank: ProfileCourse) => {
    if (busySlug) return;
    setBusySlug(bank.slug);
    setBankError("");
    try {
      const res = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(bank.slug)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) {
        if (res.status === 401) return;
        throw new Error(data.error || "删除失败，请稍后重试");
      }
      setConfirmDeleteSlug(null);
      setRenamingSlug((cur) => (cur === bank.slug ? null : cur));
      onBankDeleted(bank.slug);
      onToast(`已删除《${bank.course}》`);
    } catch (err) {
      setBankError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusySlug(null);
    }
  };

  const handleLogoutClick = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  };

  const joinText = formatJoinDate(displayedUser.createdAt);
  const dirLevel = useUserLevel(profileId);
  const resolvedLevel = useMemo<UserLevelInfo>(() => {
    if (!isSelf && remoteLevel) return remoteLevel;
    if (dirLevel) return dirLevel;
    return computeUserLevel({
      uploads: uploadedBanks.length,
      merges: contributedOnlyBanks.length,
      practiced: activity?.totalAttempts || 0,
    });
  }, [isSelf, remoteLevel, dirLevel, uploadedBanks.length, contributedOnlyBanks.length, activity?.totalAttempts]);
  const levelPercent = levelProgressPercent(resolvedLevel);

  // Build cumulative SVG path coordinates (viewBox 640 x 160)
  const svgWidth = 640;
  const svgHeight = 160;
  const padX = 12;
  const padTop = 14;
  const padBottom = 14;
  const plotW = svgWidth - padX * 2;
  const plotH = svgHeight - padTop - padBottom;
  const cumulativeCoords = useMemo(() => {
    const n = cumulative.length;
    if (!n) return [];
    return cumulative.map((pt, idx) => {
      const x = padX + (n === 1 ? plotW : (idx / (n - 1)) * plotW);
      const y = padTop + plotH - (pt.cumulative / cumulativeMax) * plotH;
      return { x, y, ...pt };
    });
  }, [cumulative, cumulativeMax, plotH, plotW]);

  const linePath = cumulativeCoords.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
  const areaPath = cumulativeCoords.length
    ? `${linePath} L${cumulativeCoords[cumulativeCoords.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L${cumulativeCoords[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
    : "";

  const activePoint = hoveredPoint !== null ? cumulativeCoords[hoveredPoint] : null;
  const activeWeek = hoveredWeek !== null ? weekly[hoveredWeek] : null;

  const copyProfileShareUrl = () => {
    const url = `${window.location.origin}/u/${encodeURIComponent(profileId)}`;
    void navigator.clipboard?.writeText(url)
      .then(() => onToast("已复制主页链接"))
      .catch(() => onToast(url));
  };

  return (
    <div className="profile-page">
      <div className="profile-container">
        <div className="profile-topbar">
          <button type="button" className="profile-back-btn" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            <span>返回题库</span>
          </button>
          <div className="profile-top-actions">
            {!profileMissing && !isSelf && onSendMessage && (
              <button
                type="button"
                className="profile-dm-btn"
                onClick={() => onSendMessage({ id: profileId, name: displayedUser.name })}
              >
                <MessageSquare aria-hidden="true" />
                <span>发私信</span>
              </button>
            )}
            {!profileMissing && (
              <button type="button" className="profile-ghost-btn" onClick={copyProfileShareUrl}>
                <Share2 aria-hidden="true" />
                <span>分享主页</span>
              </button>
            )}
            {isSelf && hangerEligible && onToggleHanger && (
              <button
                type="button"
                className={`hanger-toggle-btn ${hangerActive ? "active" : ""}`}
                aria-pressed={hangerActive}
                onClick={onToggleHanger}
              >
                <Sparkles aria-hidden="true" />
                <span>hanger 模式</span>
                <i className="hanger-toggle-dot" aria-hidden="true" />
              </button>
            )}
            {isSelf && onOpenAdmin && (
              <button type="button" className="profile-ghost-btn" onClick={onOpenAdmin}>
                <ShieldCheck aria-hidden="true" />
                <span>管理后台</span>
              </button>
            )}
            {isSelf ? (
              <>
                <button type="button" className="profile-ghost-btn" onClick={onEditProfile}>
                  <Pencil aria-hidden="true" />
                  <span>编辑资料</span>
                </button>
                <button type="button" className="profile-ghost-btn" onClick={onOpenUpload}>
                  <Upload aria-hidden="true" />
                  <span>上传题库</span>
                </button>
                <button type="button" className="profile-ghost-btn danger" disabled={loggingOut} onClick={() => void handleLogoutClick()}>
                  <LogOut aria-hidden="true" />
                  <span>{loggingOut ? "退出中…" : "退出登录"}</span>
                </button>
              </>
            ) : onViewSelf ? (
              <button type="button" className="profile-ghost-btn" onClick={onViewSelf}>
                <UserRound aria-hidden="true" />
                <span>我的主页</span>
              </button>
            ) : null}
          </div>
        </div>

        {profileMissing ? (
          <div className="profile-showcase-empty">
            <p>该用户不存在或暂时无法访问</p>
            <button type="button" className="profile-showcase-cta" onClick={onBack}>返回题库</button>
          </div>
        ) : <>
        <header className="profile-hero">
          {isSelf ? (
            <button type="button" className="profile-avatar-btn" aria-label="编辑头像和个人资料" onClick={onEditProfile}>
              <UserAvatar user={displayedUser} size={88} />
              <span className="profile-avatar-badge" aria-hidden="true"><Camera /></span>
            </button>
          ) : (
            <div className="profile-avatar-static">
              <UserAvatar user={displayedUser} size={88} />
            </div>
          )}
          <h1>
            <UserDisplayName userId={displayedUser.id} name={displayedUser.name} />
            {isSelf && hangerActive && (
              <>{" "}<span className="hanger-vip-badge"><Sparkles aria-hidden="true" />HANGER</span></>
            )}
          </h1>
          <p className="profile-handle">
            {isSelf && <span>{user.email}</span>}
            {isSelf && joinText && <i aria-hidden="true">·</i>}
            {joinText && <span>{joinText}</span>}
          </p>
          <div className="profile-level-card" aria-label="用户贡献等级">
            <div className="profile-level-top">
              <UserLevelBadge levelInfo={resolvedLevel} size="md" showTitle />
              <span className="profile-level-xp">
                <strong>{resolvedLevel.xp}</strong> XP
                {resolvedLevel.nextLevelXp !== null
                  ? ` / ${resolvedLevel.nextLevelXp} XP（还差 ${Math.max(0, resolvedLevel.nextLevelXp - resolvedLevel.xp)} XP 升至 Lv.${resolvedLevel.level + 1}）`
                  : " · 已达最高等级"}
              </span>
            </div>
            <div className={`profile-level-bar lv-${resolvedLevel.level}`}>
              <i style={{ width: `${levelPercent}%` }} />
            </div>
            <div className="profile-level-breakdown">
              <span>上传 {resolvedLevel.uploads} 门 (+{resolvedLevel.uploads * 120})</span>
              <span>合并 {resolvedLevel.merges} 次 (+{resolvedLevel.merges * 90})</span>
              <span>刷题 {resolvedLevel.practiced} 题 (+{Math.floor(resolvedLevel.practiced / 10)})</span>
            </div>
          </div>
        </header>

        <section className="profile-stats-pill" aria-label="个人刷题统计">
          <div className="profile-stat-cell">
            <strong>{activity ? activity.totalAttempts : "—"}</strong>
            <span>累计刷题</span>
          </div>
          <div className="profile-stat-cell">
            <strong>{activity ? activity.peakDayCount : "—"}</strong>
            <span>单日最高</span>
          </div>
          <div className="profile-stat-cell">
            <strong>{allMyBanks.length}</strong>
            <span>上传与贡献</span>
          </div>
          <div className="profile-stat-cell">
            <strong>{activity ? `${activity.longestStreak} 天` : "—"}</strong>
            <span>最长连刷</span>
          </div>
          <div className="profile-stat-cell">
            <strong>{activity ? `${activity.currentStreak} 天` : "—"}</strong>
            <span>当前连刷</span>
          </div>
        </section>

        <section className="profile-section" aria-label="上传与贡献的题库">
          <div className="profile-section-head">
            <h2>上传与贡献</h2>
            {allMyBanks.length > 0 && (
              <div className="profile-filter-tabs" role="tablist" aria-label="题库归属筛选">
                <button type="button" role="tab" aria-selected={bankFilter === "all"} className={bankFilter === "all" ? "active" : ""} onClick={() => setBankFilter("all")}>
                  全部 ({allMyBanks.length})
                </button>
                <button type="button" role="tab" aria-selected={bankFilter === "uploaded"} className={bankFilter === "uploaded" ? "active" : ""} onClick={() => setBankFilter("uploaded")}>
                  {isSelf ? "我上传的" : "TA 上传的"} ({uploadedBanks.length})
                </button>
                {contributedOnlyBanks.length > 0 && (
                  <button type="button" role="tab" aria-selected={bankFilter === "contributed"} className={bankFilter === "contributed" ? "active" : ""} onClick={() => setBankFilter("contributed")}>
                    共同贡献 ({contributedOnlyBanks.length})
                  </button>
                )}
              </div>
            )}
          </div>

          {bankError && <p className="profile-inline-error" role="alert">{bankError}</p>}

          {visibleBanks.length === 0 ? (
            <div className="profile-showcase-empty">
              <div className="profile-empty-emblem" aria-hidden="true">
                <span className="emblem-side left" />
                <span className="emblem-center"><Folder fill="currentColor" /></span>
                <span className="emblem-side right" />
              </div>
              <p>
                {isSelf
                  ? (bankFilter === "contributed" ? "还没有参与合并过其他题库" : "上传你的第一份课程题库，分享给一起备考的同学")
                  : "TA 还没有上传或贡献过公开题库"}
              </p>
              {isSelf && (
                <button type="button" className="profile-showcase-cta" onClick={onOpenUpload}>
                  上传题库
                </button>
              )}
            </div>
          ) : (
            <div className="profile-showcase-grid">
              {visibleBanks.map((bank) => {
                const isProfileUploader = bank.uploadedBy?.id === profileId;
                const canManage = isSelf && bank.uploadedBy?.id === user.id;
                const isRenaming = canManage && renamingSlug === bank.slug;
                const isConfirming = canManage && confirmDeleteSlug === bank.slug;
                const isBusy = busySlug === bank.slug;
                const done = Math.min(bank.questionCount, serverProgress[bank.slug] || 0);
                const contributorCount = (bank.contributors || []).length;
                const dateLabel = bank.generatedAt ? new Date(bank.generatedAt).toLocaleDateString("zh-CN") : "";

                return (
                  <article key={bank.slug} className={`profile-bank-card ${isConfirming ? "confirming" : ""}`}>
                    <div className="profile-bank-card-top">
                      <span className={`profile-role-badge ${isProfileUploader ? "owner" : "contributor"}`}>
                        {isProfileUploader ? <><Folder aria-hidden="true" />上传者</> : <><GitMerge aria-hidden="true" />贡献者</>}
                      </span>
                      <span className="profile-bank-count">{bank.questionCount} 题</span>
                      {canManage && !isRenaming && (
                        <div className="profile-bank-card-tools">
                          <button type="button" disabled={Boolean(busySlug)} aria-label={`重命名 ${bank.course}`} title="重命名" onClick={() => startRename(bank)}>
                            <Pencil />
                          </button>
                          <button type="button" className="danger" disabled={Boolean(busySlug)} aria-label={`删除 ${bank.course}`} title="删除题库" onClick={() => { setRenamingSlug(null); setBankError(""); setConfirmDeleteSlug((cur) => (cur === bank.slug ? null : bank.slug)); }}>
                            <Trash2 />
                          </button>
                        </div>
                      )}
                    </div>

                    {isRenaming ? (
                      <form className="profile-bank-rename-form" onSubmit={(event) => { event.preventDefault(); void saveRename(bank); }}>
                        <input
                          type="text"
                          value={nameDraft}
                          maxLength={80}
                          disabled={isBusy}
                          aria-label="题库名称"
                          autoFocus
                          onChange={(event) => { setNameDraft(event.target.value); setBankError(""); }}
                        />
                        <button type="submit" className="save" disabled={isBusy || !nameDraft.trim()} aria-label="保存题库名称"><Check /></button>
                        <button type="button" className="cancel" disabled={isBusy} aria-label="取消重命名" onClick={() => { setRenamingSlug(null); setBankError(""); }}><X /></button>
                      </form>
                    ) : (
                      <button type="button" className="profile-bank-title" onClick={() => onOpenCourse(bank)}>
                        <span>{bank.course}</span>
                        <ExternalLink aria-hidden="true" />
                      </button>
                    )}

                    <div className="profile-bank-meta">
                      {dateLabel && <span>更新于 {dateLabel}</span>}
                      {contributorCount > 1 && <span>{contributorCount} 人共同贡献</span>}
                      {done > 0 && <span>已练 {done}/{bank.questionCount}</span>}
                    </div>

                    {isConfirming && (
                      <div className="profile-delete-bar" role="alert">
                        <span>删除后题目、排行榜与分类将一并清除，不可恢复。</span>
                        <div>
                          <button type="button" disabled={isBusy} onClick={() => setConfirmDeleteSlug(null)}>取消</button>
                          <button type="button" className="danger-solid" disabled={isBusy} onClick={() => void confirmDelete(bank)}>
                            {isBusy ? "删除中…" : "确认删除"}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="profile-section" aria-label="刷题热力图">
          <div className="profile-section-head">
            <h2>刷题热力图</h2>
            <div className="profile-activity-tabs" role="tablist" aria-label="热力图维度">
              <button type="button" role="tab" aria-selected={activityMode === "daily"} className={activityMode === "daily" ? "active" : ""} onClick={() => setActivityMode("daily")}>日视图</button>
              <button type="button" role="tab" aria-selected={activityMode === "weekly"} className={activityMode === "weekly" ? "active" : ""} onClick={() => setActivityMode("weekly")}>周视图</button>
              <button type="button" role="tab" aria-selected={activityMode === "cumulative"} className={activityMode === "cumulative" ? "active" : ""} onClick={() => setActivityMode("cumulative")}>累计</button>
            </div>
          </div>

          <div className="profile-activity-card">
            {activityError ? (
              <p className="profile-activity-status">刷题热力图加载失败，请刷新重试。</p>
            ) : activity === null ? (
              <p className="profile-activity-status">正在加载刷题记录…</p>
            ) : activityMode === "daily" ? (
              <>
                <div className="heatmap-status-row">
                  <span className="heatmap-readout" aria-live="polite">
                    {hoveredCell
                      ? `${formatChineseDateWithWeekday(hoveredCell.day)} · ${hoveredCell.count > 0 ? `刷题 ${hoveredCell.count} 道` : "当日无刷题记录"}`
                      : `近一年活跃 ${heatmap.windowActiveDays} 天 · 共刷题 ${heatmap.windowTotal} 道`}
                  </span>
                  {activity.peakDay && activity.peakDayCount > 0 && (
                    <span className="heatmap-peak-note">峰值 {formatShortDate(activity.peakDay)}（{activity.peakDayCount} 道）</span>
                  )}
                </div>

                <div className="heatmap-scroll" ref={heatmapScrollRef}>
                  <div className="heatmap-board">
                    <div className="heatmap-months" aria-hidden="true">
                      <span className="heatmap-weekday-spacer" />
                      <div className="heatmap-month-track" style={{ gridTemplateColumns: `repeat(${heatmap.weeks.length}, 11px)` }}>
                        {heatmap.months.map((marker) => (
                          <span key={`${marker.weekIndex}-${marker.label}`} style={{ gridColumnStart: marker.weekIndex + 1 }}>
                            {marker.label}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="heatmap-body">
                      <div className="heatmap-weekdays" aria-hidden="true">
                        <span>一</span>
                        <span />
                        <span>三</span>
                        <span />
                        <span>五</span>
                        <span />
                        <span>日</span>
                      </div>

                      <div className="heatmap-grid" role="grid" aria-label="近一年每日刷题热力图">
                        {heatmap.weeks.map((col, wIndex) => (
                          <div key={wIndex} className="heatmap-col" role="row">
                            {col.map((cell) => (
                              <button
                                key={cell.day}
                                type="button"
                                disabled={cell.inFuture}
                                className={`heatmap-dot level-${cell.level} ${cell.inFuture ? "future" : ""} ${hoveredCell?.day === cell.day ? "active" : ""}`}
                                aria-label={cell.inFuture ? "" : `${cell.day} 刷题 ${cell.count} 道`}
                                onMouseEnter={() => { if (!cell.inFuture) setHoveredCell(cell); }}
                                onMouseLeave={() => setHoveredCell((cur) => (cur?.day === cell.day ? null : cur))}
                                onFocus={() => { if (!cell.inFuture) setHoveredCell(cell); }}
                                onBlur={() => setHoveredCell((cur) => (cur?.day === cell.day ? null : cur))}
                              />
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="heatmap-footer">
                  <span className="heatmap-hint">按北京时间（UTC+8）按日统计</span>
                  <div className="heatmap-legend" aria-label="强度图例">
                    <span>少</span>
                    <i className="heatmap-dot level-0" />
                    <i className="heatmap-dot level-1" />
                    <i className="heatmap-dot level-2" />
                    <i className="heatmap-dot level-3" />
                    <i className="heatmap-dot level-4" />
                    <span>多</span>
                  </div>
                </div>
              </>
            ) : activityMode === "weekly" ? (
              <>
                <div className="heatmap-status-row">
                  <span className="heatmap-readout" aria-live="polite">
                    {activeWeek
                      ? `${formatShortDate(activeWeek.weekStart)} – ${formatShortDate(activeWeek.weekEnd)} · 刷题 ${activeWeek.count} 道`
                      : `近 26 周共刷题 ${weekly.reduce((sum, item) => sum + item.count, 0)} 道`}
                  </span>
                  <span className="heatmap-peak-note">周峰值 {Math.max(0, ...weekly.map((item) => item.count))} 道</span>
                </div>
                <div className="weekly-chart" role="list" aria-label="近 26 周每周刷题量">
                  {weekly.map((bucket, idx) => {
                    const heightPercent = bucket.count > 0 ? Math.max(8, Math.round((bucket.count / weeklyMax) * 100)) : 3;
                    return (
                      <button
                        key={bucket.weekStart}
                        type="button"
                        role="listitem"
                        className={`weekly-bar-col ${bucket.count > 0 ? "filled" : ""} ${hoveredWeek === idx ? "active" : ""}`}
                        aria-label={`${bucket.weekStart} 周刷题 ${bucket.count} 道`}
                        onMouseEnter={() => setHoveredWeek(idx)}
                        onMouseLeave={() => setHoveredWeek((cur) => (cur === idx ? null : cur))}
                        onFocus={() => setHoveredWeek(idx)}
                        onBlur={() => setHoveredWeek((cur) => (cur === idx ? null : cur))}
                      >
                        <span className="weekly-bar-track">
                          <i style={{ height: `${heightPercent}%` }} />
                        </span>
                        <small>{idx % 4 === 0 || idx === weekly.length - 1 ? bucket.label : ""}</small>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="heatmap-status-row">
                  <span className="heatmap-readout" aria-live="polite">
                    {activePoint
                      ? `${formatShortDate(activePoint.day)} · 累计 ${activePoint.cumulative} 道（当日 +${activePoint.count}）`
                      : `累计刷题 ${activity.totalAttempts} 道 · 活跃 ${activity.activeDays} 天`}
                  </span>
                  <span className="heatmap-peak-note">
                    {cumulative.length > 1 ? `${formatShortDate(cumulative[0].day)} – ${formatShortDate(cumulative[cumulative.length - 1].day)}` : ""}
                  </span>
                </div>
                <div className="cumulative-chart">
                  <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} preserveAspectRatio="none" role="img" aria-label="累计刷题曲线">
                    <defs>
                      <linearGradient id="profileCumGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    <line x1={padX} y1={padTop} x2={svgWidth - padX} y2={padTop} className="cum-gridline" />
                    <line x1={padX} y1={padTop + plotH / 2} x2={svgWidth - padX} y2={padTop + plotH / 2} className="cum-gridline" />
                    <line x1={padX} y1={padTop + plotH} x2={svgWidth - padX} y2={padTop + plotH} className="cum-gridline" />
                    {areaPath && <path d={areaPath} fill="url(#profileCumGrad)" />}
                    {linePath && <path d={linePath} fill="none" stroke="#2563eb" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
                    {activePoint && (
                      <>
                        <line x1={activePoint.x} y1={padTop} x2={activePoint.x} y2={padTop + plotH} className="cum-guide" />
                        <circle cx={activePoint.x} cy={activePoint.y} r="4.5" fill="#2563eb" stroke="#fff" strokeWidth="2" />
                      </>
                    )}
                    {cumulativeCoords.map((pt, idx) => {
                      const sliceW = plotW / Math.max(1, cumulativeCoords.length);
                      return (
                        <rect
                          key={pt.day}
                          x={Math.max(0, pt.x - sliceW / 2)}
                          y={0}
                          width={Math.max(4, sliceW)}
                          height={svgHeight}
                          fill="transparent"
                          onMouseEnter={() => setHoveredPoint(idx)}
                          onMouseLeave={() => setHoveredPoint((cur) => (cur === idx ? null : cur))}
                        />
                      );
                    })}
                  </svg>
                </div>
              </>
            )}
          </div>
        </section>
        </>}
      </div>
    </div>
  );
}
