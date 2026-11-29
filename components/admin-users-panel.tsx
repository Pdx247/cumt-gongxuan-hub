"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import {
  Ban, CheckCircle2, Mail, RefreshCw, Search, ShieldCheck, ShieldOff, Users, X,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { ensureAvatarDirectoryLoaded } from "../lib/avatar-directory";
import type { UserLevelInfo } from "../lib/user-level";
import ListPagination from "./list-pagination";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";

const USER_PAGE_SIZE = 15;

type UserBanInfo = {
  permanent: boolean;
  until: string | null;
  reason: string;
  bannedAt: string;
  bannedBy: string;
};

type ManagedUser = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  avatarUrl: string | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isBanned: boolean;
  ban: UserBanInfo | null;
  level: UserLevelInfo;
};

type UsersResponse = {
  items: ManagedUser[];
  summary: { total: number; admins: number; banned: number };
};

type UserFilter = "all" | "admin" | "banned";

const BAN_PRESETS = [
  { key: "1h", label: "1 小时", hours: 1, permanent: false },
  { key: "24h", label: "24 小时", hours: 24, permanent: false },
  { key: "3d", label: "3 天", hours: 72, permanent: false },
  { key: "7d", label: "7 天", hours: 168, permanent: false },
  { key: "30d", label: "30 天", hours: 720, permanent: false },
  { key: "permanent", label: "永久封禁", hours: 0, permanent: true },
] as const;

const dateTimeFmt = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatDateTime(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dateTimeFmt.format(date);
}

const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

function normalizeSearchQuery(raw: string): { kw: string; compact: string; extractedEmail: string } {
  const cleaned = raw
    .normalize("NFKC")
    .replace(INVISIBLE_RE, "")
    .replace(/^mailto:/i, "")
    .trim()
    .toLowerCase();
  const compact = cleaned.replace(/\s+/g, "");
  const emailMatch = cleaned.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  return {
    kw: cleaned,
    compact,
    extractedEmail: emailMatch ? emailMatch[0].toLowerCase() : "",
  };
}

function matchesUserQuery(u: ManagedUser, query: { kw: string; compact: string; extractedEmail: string }): boolean {
  if (!query.kw) return true;
  const email = (u.email || "").toLowerCase();
  const name = (u.name || "").toLowerCase();
  const id = (u.id || "").toLowerCase();
  if (query.extractedEmail && email.includes(query.extractedEmail)) return true;
  if (email.includes(query.kw) || (query.compact && email.includes(query.compact))) return true;
  if (name.includes(query.kw) || id.includes(query.kw)) return true;
  const tokens = query.kw.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const haystack = `${name} ${email} ${id}`;
    return tokens.every((token) => haystack.includes(token));
  }
  return false;
}

export default function AdminUsersPanel({
  onViewUser,
  onToast,
}: {
  onViewUser: (target: { id: string; name?: string }) => void;
  onToast: (message: string) => void;
}) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [summary, setSummary] = useState({ total: 0, admins: 0, banned: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<UserFilter>("all");
  const [page, setPage] = useState(1);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const usersScrollRef = useRef<HTMLDivElement | null>(null);

  // Ban dialog state
  const [banTarget, setBanTarget] = useState<ManagedUser | null>(null);
  const [banPreset, setBanPreset] = useState<string>("24h");
  const [customHours, setCustomHours] = useState("");
  const [banReason, setBanReason] = useState("");
  const [banSubmitting, setBanSubmitting] = useState(false);

  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void authenticatedFetch("/api/ai/admin/users", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => ({})) as Partial<UsersResponse> & { error?: string };
        if (!res.ok || !Array.isArray(data.items)) {
          throw new Error(data.error || "加载用户列表失败");
        }
        return data;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setUsers(data.items || []);
        if (data.summary) setSummary(data.summary);
        setError("");
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "加载用户列表失败");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refreshTick]);

  const reloadUsers = () => {
    setLoading(true);
    setError("");
    setRefreshTick((t) => t + 1);
  };

  const applyUpdatedUser = (updated: ManagedUser) => {
    setUsers((prev) => {
      const next = prev.map((item) => (item.id === updated.id ? updated : item));
      setSummary({
        total: next.length,
        admins: next.filter((u) => u.isAdmin).length,
        banned: next.filter((u) => u.isBanned).length,
      });
      return next;
    });
  };

  const parsedQuery = useMemo(() => normalizeSearchQuery(search), [search]);

  const allSearchMatches = useMemo(() => {
    if (!parsedQuery.kw) return users;
    const matched = users.filter((u) => matchesUserQuery(u, parsedQuery));
    const exactTarget = parsedQuery.extractedEmail || parsedQuery.compact;
    if (!exactTarget) return matched;
    return [...matched].sort((a, b) => {
      const ae = (a.email || "").toLowerCase();
      const be = (b.email || "").toLowerCase();
      const aExact = ae === exactTarget ? 2 : ae.startsWith(exactTarget) ? 1 : 0;
      const bExact = be === exactTarget ? 2 : be.startsWith(exactTarget) ? 1 : 0;
      return bExact - aExact;
    });
  }, [users, parsedQuery]);

  const filteredUsers = useMemo(() => {
    return allSearchMatches.filter((u) => {
      if (filter === "admin" && !u.isAdmin) return false;
      if (filter === "banned" && !u.isBanned) return false;
      return true;
    });
  }, [allSearchMatches, filter]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / USER_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleUsers = useMemo(
    () => filteredUsers.slice((safePage - 1) * USER_PAGE_SIZE, safePage * USER_PAGE_SIZE),
    [filteredUsers, safePage],
  );

  const toggleAdminRole = async (target: ManagedUser) => {
    if (busyUserId || target.isSuperAdmin) return;
    const nextAdmin = !target.isAdmin;
    setBusyUserId(target.id);
    try {
      const res = await authenticatedFetch(`/api/ai/admin/users/${encodeURIComponent(target.id)}/role`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isAdmin: nextAdmin }),
      });
      const data = await res.json().catch(() => ({})) as { user?: ManagedUser; emailQueued?: boolean; error?: string };
      if (!res.ok || !data.user) throw new Error(data.error || "修改权限失败");
      applyUpdatedUser(data.user);
      ensureAvatarDirectoryLoaded(true);
      onToast(
        nextAdmin
          ? (data.emailQueued ? `已授予「${target.name}」管理员并邮件通知` : `已授予「${target.name}」管理员`)
          : (data.emailQueued ? `已撤销「${target.name}」管理员并邮件通知` : `已撤销「${target.name}」管理员`),
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "修改权限失败");
    } finally {
      setBusyUserId(null);
    }
  };

  const openBanModal = (target: ManagedUser) => {
    setBanTarget(target);
    setBanPreset("24h");
    setCustomHours("");
    setBanReason("");
  };

  const submitBan = async () => {
    if (!banTarget || banSubmitting) return;
    const presetObj = BAN_PRESETS.find((p) => p.key === banPreset);
    const isCustom = banPreset === "custom";
    const permanent = !isCustom && Boolean(presetObj?.permanent);
    const durationHours = isCustom ? Number(customHours) : (presetObj?.hours || 0);
    if (!permanent && (!Number.isFinite(durationHours) || durationHours <= 0)) {
      onToast("请输入有效的封禁小时数");
      return;
    }
    setBanSubmitting(true);
    try {
      const res = await authenticatedFetch(`/api/ai/admin/users/${encodeURIComponent(banTarget.id)}/ban`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          permanent,
          durationHours: permanent ? 0 : durationHours,
          reason: banReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({})) as { user?: ManagedUser; emailQueued?: boolean; error?: string };
      if (!res.ok || !data.user) throw new Error(data.error || "封禁操作失败");
      applyUpdatedUser(data.user);
      onToast(data.emailQueued ? `已封禁「${banTarget.name}」并发送邮件通知` : `已封禁「${banTarget.name}」`);
      setBanTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "封禁操作失败");
    } finally {
      setBanSubmitting(false);
    }
  };

  const unbanUser = async (target: ManagedUser) => {
    if (busyUserId) return;
    setBusyUserId(target.id);
    try {
      const res = await authenticatedFetch(`/api/ai/admin/users/${encodeURIComponent(target.id)}/ban`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({})) as { user?: ManagedUser; emailQueued?: boolean; error?: string };
      if (!res.ok || !data.user) throw new Error(data.error || "解封失败");
      applyUpdatedUser(data.user);
      onToast(data.emailQueued ? `已解除「${target.name}」封禁并邮件通知` : `已解除「${target.name}」封禁`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "解封失败");
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <section className="admin-users-panel" aria-label="用户权限与封禁管理">
      <div className="admin-users-summary">
        <article>
          <span>注册用户</span>
          <strong>{summary.total}</strong>
        </article>
        <article className="tone-admin">
          <span>管理员</span>
          <strong>{summary.admins}</strong>
        </article>
        <article className="tone-banned">
          <span>封禁中</span>
          <strong>{summary.banned}</strong>
        </article>
      </div>

      <div className="admin-users-toolbar">
        <div className="admin-search-box admin-users-search">
          <Search aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="按邮箱、昵称或用户 ID 搜索（支持粘贴完整邮箱）…"
            aria-label="按邮箱、昵称或用户 ID 搜索用户"
          />
          {search && (
            <button
              type="button"
              className="admin-search-clear"
              aria-label="清空搜索"
              onClick={() => { setSearch(""); setPage(1); }}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        {parsedQuery.kw && (
          <span className="admin-users-match-count">匹配 {filteredUsers.length} 人</span>
        )}
        <div className="admin-users-filters" role="tablist" aria-label="用户状态筛选">
          <button type="button" role="tab" aria-selected={filter === "all"} className={filter === "all" ? "active" : ""} onClick={() => { setFilter("all"); setPage(1); }}>
            全部 ({summary.total})
          </button>
          <button type="button" role="tab" aria-selected={filter === "admin"} className={filter === "admin" ? "active" : ""} onClick={() => { setFilter("admin"); setPage(1); }}>
            管理员 ({summary.admins})
          </button>
          <button type="button" role="tab" aria-selected={filter === "banned"} className={filter === "banned" ? "active" : ""} onClick={() => { setFilter("banned"); setPage(1); }}>
            封禁中 ({summary.banned})
          </button>
        </div>
        <button type="button" className="admin-btn" disabled={loading} onClick={reloadUsers}>
          <RefreshCw aria-hidden="true" />
          <span>刷新</span>
        </button>
      </div>

      {loading ? (
        <div className="admin-empty-pane"><p>正在加载用户列表…</p></div>
      ) : error ? (
        <div className="admin-empty-pane">
          <p>{error}</p>
          <button type="button" className="admin-btn" onClick={reloadUsers}>重试</button>
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="admin-empty-pane">
          <Users aria-hidden="true" />
          <p>没有匹配的用户</p>
          {filter !== "all" && parsedQuery.kw && allSearchMatches.length > 0 && (
            <button type="button" className="admin-btn primary" onClick={() => setFilter("all")}>
              在「全部用户」中找到 {allSearchMatches.length} 条结果，点击查看
            </button>
          )}
        </div>
      ) : (
        <div className="admin-users-list-wrap">
          <div className="admin-users-scroll" ref={usersScrollRef}>
            <ul className="admin-users-list">
              {visibleUsers.map((u) => {
                const busy = busyUserId === u.id;
                return (
                  <li key={u.id} className={`admin-user-card ${u.isBanned ? "banned" : ""}`}>
                    <div className="admin-user-main">
                      <button type="button" className="admin-user-avatar-btn" onClick={() => onViewUser({ id: u.id, name: u.name })}>
                        <UserAvatar user={{ id: u.id, name: u.name, avatarUrl: u.avatarUrl, isAdmin: u.isAdmin }} size={40} />
                      </button>
                      <div className="admin-user-info">
                        <div className="admin-user-title-row">
                          <button type="button" className="admin-user-name-btn" onClick={() => onViewUser({ id: u.id, name: u.name })}>
                            <UserDisplayName userId={u.id} name={u.name} />
                          </button>
                          <UserLevelBadge levelInfo={u.level} size="xs" />
                          {u.isSuperAdmin && <span className="admin-role-pill super">超级管理员</span>}
                          {!u.isSuperAdmin && u.isAdmin && <span className="admin-role-pill admin">管理员</span>}
                          {u.isBanned && (
                            <span className="admin-role-pill banned">
                              {u.ban?.permanent ? "永久封禁" : `封禁至 ${formatDateTime(u.ban?.until)}`}
                            </span>
                          )}
                        </div>
                        <div className="admin-user-meta">
                          <span className="admin-user-email"><Mail aria-hidden="true" />{u.email}</span>
                          <span>·</span>
                          <span>刷题 {u.level.practiced}</span>
                          {u.level.uploads > 0 && <><span>·</span><span>上传 {u.level.uploads}</span></>}
                          {u.createdAt && <><span>·</span><span>注册 {formatDateTime(u.createdAt).slice(0, 10)}</span></>}
                        </div>
                        {u.isBanned && u.ban?.reason && (
                          <p className="admin-user-ban-reason">封禁原因：{u.ban.reason}</p>
                        )}
                      </div>
                    </div>

                    <div className="admin-user-actions">
                      {u.isSuperAdmin ? (
                        <span className="admin-self-hint">受保护账号</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className={`admin-btn ${u.isAdmin ? "" : "primary"}`}
                            disabled={busy}
                            onClick={() => void toggleAdminRole(u)}
                          >
                            {u.isAdmin ? <ShieldOff aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
                            <span>{u.isAdmin ? "取消管理员" : "授权管理员"}</span>
                          </button>
                          {u.isBanned ? (
                            <button
                              type="button"
                              className="admin-btn dedup"
                              disabled={busy}
                              onClick={() => void unbanUser(u)}
                            >
                              <CheckCircle2 aria-hidden="true" />
                              <span>解除封禁</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="admin-btn danger"
                              disabled={busy}
                              onClick={() => openBanModal(u)}
                            >
                              <Ban aria-hidden="true" />
                              <span>封禁</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="admin-q-pager">
            <ListPagination
              page={safePage}
              pageSize={USER_PAGE_SIZE}
              total={filteredUsers.length}
              onPage={(nextPage) => {
                setPage(nextPage);
                usersScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          </div>
        </div>
      )}

      <Dialog
        open={Boolean(banTarget)}
        onClose={() => { if (!banSubmitting) setBanTarget(null); }}
        maxWidth="xs"
        fullWidth
        slotProps={{ paper: { className: "soft-dialog admin-ban-dialog" } }}
      >
        {banTarget && (
          <>
            <DialogTitle>
              <div className="dialog-heading">
                <span className="dialog-icon danger"><Ban /></span>
                <div>
                  <strong>封禁账号</strong>
                  <small>{banTarget.name}（{banTarget.email}）</small>
                </div>
                <button type="button" aria-label="关闭" disabled={banSubmitting} onClick={() => setBanTarget(null)}><X /></button>
              </div>
            </DialogTitle>
            <DialogContent>
              <div className="admin-ban-form">
                <div className="admin-field">
                  <span>封禁时长</span>
                  <div className="admin-ban-presets">
                    {BAN_PRESETS.map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        className={banPreset === preset.key ? "active" : ""}
                        onClick={() => setBanPreset(preset.key)}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={banPreset === "custom" ? "active" : ""}
                      onClick={() => setBanPreset("custom")}
                    >
                      自定义小时
                    </button>
                  </div>
                </div>

                {banPreset === "custom" && (
                  <label className="admin-field">
                    <span>自定义封禁小时数</span>
                    <input
                      type="number"
                      min={1}
                      max={43800}
                      value={customHours}
                      onChange={(e) => setCustomHours(e.target.value)}
                      placeholder="例如：12、48、720"
                    />
                  </label>
                )}

                <label className="admin-field">
                  <span>封禁原因（将写入通知邮件，可选）</span>
                  <textarea
                    rows={3}
                    maxLength={200}
                    value={banReason}
                    onChange={(e) => setBanReason(e.target.value)}
                    placeholder="例如：恶意上传垃圾题库 / 违规刷屏"
                  />
                </label>

                <p className="admin-ban-mail-note">
                  <Mail aria-hidden="true" />
                  <span>封禁后将立即强制下线，并自动发送邮件通知至 {banTarget.email}</span>
                </p>

                <div className="admin-edit-actions">
                  <button type="button" className="admin-btn" disabled={banSubmitting} onClick={() => setBanTarget(null)}>取消</button>
                  <button type="button" className="admin-btn danger-solid" disabled={banSubmitting} onClick={() => void submitBan()}>
                    {banSubmitting ? "处理中…" : "确认封禁"}
                  </button>
                </div>
              </div>
            </DialogContent>
          </>
        )}
      </Dialog>
    </section>
  );
}
