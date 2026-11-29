"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { subscribeLiveEvent, subscribeRevalidate } from "../lib/live-events";
import { formatExactTime, formatRelativeTime } from "../lib/relative-time";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import CommentMarkdown from "./comment-markdown";
import { useApp } from "./app-shell";

export const MESSAGES_SYNC_EVENT = "zhixuan-messages-sync";

export function dispatchMessagesSync() {
  window.dispatchEvent(new Event(MESSAGES_SYNC_EVENT));
}

type NotificationItem = {
  seq: number;
  id: string;
  actorId: string | null;
  actorName: string;
  type: string;
  title: string;
  body: string;
  link: string;
  readAt: string | null;
  createdAt: string;
};

type PeerUser = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  isAdmin?: boolean;
};

type DmMessage = {
  seq: number;
  id: string;
  senderId: string;
  recipientId: string;
  content: string;
  readAt: string | null;
  createdAt: string;
};

type DmThread = {
  threadKey: string;
  peer: PeerUser;
  lastMessage: {
    id: string;
    senderId: string;
    recipientId: string;
    content: string;
    createdAt: string;
  };
  unreadCount: number;
};

const TYPE_META: Record<string, { label: string; tone: string }> = {
  issue_reply: { label: "Issue 回复", tone: "issue" },
  issue_comment_reply: { label: "Issue 评论", tone: "issue" },
  course_comment_reply: { label: "课程讨论", tone: "course" },
  question_comment_reply: { label: "题目评论", tone: "question" },
};

export default function MessagesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, pushUrl, goBack, openUserProfile, showToast } = useApp();

  // URL-driven tab & peer (single source of truth = URL)
  const activePeerId = searchParams?.get("peer") || "";
  const tab: "notifications" | "dm" =
    activePeerId || searchParams?.get("tab") === "dm" ? "dm" : "notifications";

  // Notifications state
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [notifUnread, setNotifUnread] = useState(0);
  const [notifHasMore, setNotifHasMore] = useState(false);
  const [notifCursor, setNotifCursor] = useState<number | null>(null);
  const [loadingNotifs, setLoadingNotifs] = useState(true);
  const [loadingMoreNotifs, setLoadingMoreNotifs] = useState(false);

  // DM state
  const [threads, setThreads] = useState<DmThread[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [activePeer, setActivePeer] = useState<PeerUser | null>(null);
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [dmDraft, setDmDraft] = useState("");
  const [dmPreview, setDmPreview] = useState(false);
  const [sendingDm, setSendingDm] = useState(false);

  // User search for starting new DM
  const [userQuery, setUserQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PeerUser[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);

  const msgScrollRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);
  const sendingRef = useRef(false);

  const dmUnreadTotal = useMemo(
    () => threads.reduce((sum, t) => sum + (t.unreadCount || 0), 0),
    [threads],
  );

  const loadNotifications = useCallback(async (before = 0, silent = false) => {
    if (before > 0) setLoadingMoreNotifs(true);
    else if (!silent) setLoadingNotifs(true);
    try {
      const url = before > 0 ? `/api/ai/notifications?limit=40&before=${before}` : "/api/ai/notifications?limit=40";
      const res = await authenticatedFetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = await res.json() as {
        items?: NotificationItem[];
        unreadCount?: number;
        hasMore?: boolean;
        nextCursor?: number | null;
      };
      if (before > 0) {
        setNotifs((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...(data.items || []).filter((x) => !seen.has(x.id))];
        });
      } else {
        setNotifs(data.items || []);
      }
      setNotifUnread(data.unreadCount || 0);
      setNotifHasMore(Boolean(data.hasMore));
      setNotifCursor(data.nextCursor ?? null);
    } catch {
      /* ignore */
    } finally {
      if (!silent) setLoadingNotifs(false);
      setLoadingMoreNotifs(false);
    }
  }, []);

  const loadThreads = useCallback(async (silent = false) => {
    if (!silent) setLoadingThreads(true);
    try {
      const res = await authenticatedFetch("/api/ai/dm/threads", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = await res.json() as { threads?: DmThread[] };
      setThreads(Array.isArray(data.threads) ? data.threads : []);
    } catch {
      /* ignore */
    } finally {
      if (!silent) setLoadingThreads(false);
    }
  }, []);

  const loadActiveThread = useCallback(async (peerId: string, silent = false) => {
    if (!peerId) return;
    if (!silent) setLoadingMsgs(true);
    try {
      const res = await authenticatedFetch(`/api/ai/dm/threads/${encodeURIComponent(peerId)}`, { cache: "no-store" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(err.error || "无法打开对话");
      }
      const data = await res.json() as { peer: PeerUser; messages: DmMessage[] };
      setActivePeer(data.peer);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setThreads((prev) => prev.map((t) => (t.peer?.id === peerId ? { ...t, unreadCount: 0 } : t)));
      dispatchMessagesSync();
    } catch (err) {
      if (!silent) showToast(err instanceof Error ? err.message : "加载私信失败");
    } finally {
      if (!silent) setLoadingMsgs(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      void loadNotifications(0);
      void loadThreads(false);
    });
    return () => { active = false; };
  }, [user, loadNotifications, loadThreads]);

  useEffect(() => {
    if (!user || !activePeerId) return;
    let active = true;
    prevMsgCountRef.current = 0;
    queueMicrotask(() => {
      if (active) void loadActiveThread(activePeerId, false);
    });
    return () => { active = false; };
  }, [user, activePeerId, loadActiveThread]);

  // Instant real-time SSE updates for notifications, DMs, and multi-tab read sync
  useEffect(() => {
    if (!user) return;
    const unsubNotif = subscribeLiveEvent("notification", () => {
      void loadNotifications(0, true);
    });
    const unsubDm = subscribeLiveEvent<{
      senderId?: string;
      recipientId?: string;
      message?: DmMessage;
    }>("dm", (payload) => {
      void loadThreads(true);
      const isCurrentChat = Boolean(
        activePeerId
        && payload?.message
        && (payload.senderId === activePeerId || payload.recipientId === activePeerId),
      );
      if (isCurrentChat && payload.message) {
        const incoming = payload.message;
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
        if (payload.senderId === activePeerId) {
          void loadActiveThread(activePeerId, true);
        }
      }
    });
    const unsubUnreadSync = subscribeLiveEvent("unread_sync", () => {
      void loadNotifications(0, true);
      void loadThreads(true);
    });
    const unsubReval = subscribeRevalidate(() => {
      void loadNotifications(0, true);
      void loadThreads(true);
      if (activePeerId) void loadActiveThread(activePeerId, true);
    });
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (tab === "dm") {
        void loadThreads(true);
        if (activePeerId) void loadActiveThread(activePeerId, true);
      }
    }, 20_000);
    return () => {
      unsubNotif();
      unsubDm();
      unsubUnreadSync();
      unsubReval();
      window.clearInterval(timer);
    };
  }, [user, tab, activePeerId, loadNotifications, loadThreads, loadActiveThread]);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (messages.length > prevMsgCountRef.current && msgScrollRef.current) {
      msgScrollRef.current.scrollTop = msgScrollRef.current.scrollHeight;
    }
    prevMsgCountRef.current = messages.length;
  }, [messages]);

  // Debounced user search for starting a DM
  useEffect(() => {
    const kw = userQuery.trim();
    if (!kw) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setSearchingUsers(true);
      void authenticatedFetch(`/api/ai/dm/users?q=${encodeURIComponent(kw)}`, { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<{ users?: PeerUser[] }>) : null))
        .then((data) => {
          if (!cancelled) setSearchResults(Array.isArray(data?.users) ? data.users : []);
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingUsers(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userQuery]);

  const markAllRead = async () => {
    if (notifUnread === 0) return;
    try {
      const res = await authenticatedFetch("/api/ai/notifications/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error();
      const nowISO = new Date().toISOString();
      setNotifs((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: nowISO })));
      setNotifUnread(0);
      dispatchMessagesSync();
      showToast("已将全部通知标为已读");
    } catch {
      showToast("操作失败，请稍后重试");
    }
  };

  const openNotification = async (item: NotificationItem) => {
    if (!item.readAt) {
      setNotifs((prev) => prev.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n)));
      setNotifUnread((c) => Math.max(0, c - 1));
      void authenticatedFetch("/api/ai/notifications/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: [item.id] }),
      }).then(() => dispatchMessagesSync()).catch(() => undefined);
    }
    if (item.link) {
      router.push(item.link);
    }
  };

  const selectPeer = (peer: PeerUser) => {
    setActivePeer(peer);
    setDmPreview(false);
    setUserQuery("");
    setSearchResults([]);
    pushUrl(`/messages?tab=dm&peer=${encodeURIComponent(peer.id)}`, { scroll: false });
  };

  const sendMessage = async () => {
    const clean = dmDraft.trim();
    if (!clean || !activePeerId || sendingRef.current || sendingDm) return;
    sendingRef.current = true;
    setSendingDm(true);
    try {
      const res = await authenticatedFetch(`/api/ai/dm/threads/${encodeURIComponent(activePeerId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: clean }),
      });
      const data = await res.json().catch(() => ({})) as { message?: DmMessage; peer?: PeerUser; error?: string };
      if (!res.ok || !data.message) throw new Error(data.error || "发送失败");
      const sentMsg = data.message;
      setDmDraft("");
      setDmPreview(false);
      setMessages((prev) => (prev.some((m) => m.id === sentMsg.id) ? prev : [...prev, sentMsg]));
      if (data.peer) setActivePeer(data.peer);
      void loadThreads(true);
      dispatchMessagesSync();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "发送私信失败");
    } finally {
      sendingRef.current = false;
      setSendingDm(false);
    }
  };

  return (
    <div className="msg-page">
      <div className="msg-container">
        <header className="msg-topbar">
          <div className="msg-topbar-left">
            <h1 className="msg-title">
              <Bell aria-hidden="true" />
              <span>消息中心</span>
            </h1>
            <div className="msg-tabs" role="tablist" aria-label="消息类型">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "notifications"}
                className={tab === "notifications" ? "active" : ""}
                onClick={() => pushUrl("/messages", { scroll: false })}
              >
                <Bell aria-hidden="true" />
                <span>互动通知</span>
                {notifUnread > 0 && <em className="msg-tab-badge">{notifUnread > 99 ? "99+" : notifUnread}</em>}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "dm"}
                className={tab === "dm" ? "active" : ""}
                onClick={() => pushUrl("/messages?tab=dm", { scroll: false })}
              >
                <MessageSquare aria-hidden="true" />
                <span>站内私信</span>
                {dmUnreadTotal > 0 && <em className="msg-tab-badge">{dmUnreadTotal > 99 ? "99+" : dmUnreadTotal}</em>}
              </button>
            </div>
          </div>

          <div className="msg-topbar-right">
            {tab === "notifications" && (
              <>
                <button
                  type="button"
                  className="msg-btn"
                  disabled={notifUnread === 0}
                  onClick={() => void markAllRead()}
                >
                  <CheckCheck aria-hidden="true" />
                  <span>全部已读</span>
                </button>
                <button
                  type="button"
                  className="msg-btn"
                  disabled={loadingNotifs}
                  onClick={() => void loadNotifications(0)}
                >
                  <RefreshCw aria-hidden="true" />
                  <span>刷新</span>
                </button>
              </>
            )}
            {tab === "dm" && (
              <button
                type="button"
                className="msg-btn"
                disabled={loadingThreads}
                onClick={() => {
                  void loadThreads(false);
                  if (activePeerId) void loadActiveThread(activePeerId, false);
                }}
              >
                <RefreshCw aria-hidden="true" />
                <span>刷新会话</span>
              </button>
            )}
          </div>
        </header>

        {tab === "notifications" ? (
          <section className="msg-notif-card" aria-label="互动回复通知列表">
            {loadingNotifs ? (
              <div className="msg-empty">正在加载通知…</div>
            ) : notifs.length === 0 ? (
              <div className="msg-empty">
                <Bell aria-hidden="true" />
                <p>暂时没有收到回复通知</p>
                <span>当有人回复你的 Issue、课程评论、红黑榜反馈或题目评论时，都会在这里提醒你。</span>
              </div>
            ) : (
              <div className="msg-notif-scroll">
                <ul className="msg-notif-list">
                  {notifs.map((item) => {
                    const meta = TYPE_META[item.type] || { label: "回复通知", tone: "course" };
                    const isUnread = !item.readAt;
                    return (
                      <li key={item.id} className={`msg-notif-item ${isUnread ? "is-unread" : ""}`}>
                        <button
                          type="button"
                          className="msg-notif-row"
                          onClick={() => void openNotification(item)}
                        >
                          <div className="msg-notif-avatar">
                            <UserAvatar user={{ id: item.actorId || "", name: item.actorName }} size={36} />
                            {isUnread && <i className="msg-unread-dot" aria-label="未读" />}
                          </div>
                          <div className="msg-notif-body">
                            <div className="msg-notif-head">
                              <span className={`msg-type-tag is-${meta.tone}`}>{meta.label}</span>
                              <strong>{item.title}</strong>
                              <time dateTime={item.createdAt} title={formatExactTime(item.createdAt)}>
                                {formatRelativeTime(item.createdAt)}
                              </time>
                            </div>
                            {item.body && <p className="msg-notif-snippet">{item.body}</p>}
                          </div>
                          <span className="msg-notif-go" aria-hidden="true">
                            <ExternalLink />
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {notifHasMore && notifCursor && (
                  <div className="msg-load-more">
                    <button
                      type="button"
                      className="msg-btn"
                      disabled={loadingMoreNotifs}
                      onClick={() => void loadNotifications(notifCursor)}
                    >
                      {loadingMoreNotifs ? "加载中…" : "加载更早通知"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        ) : (
          <section className={`msg-dm-layout ${activePeerId ? "has-active" : ""}`} aria-label="站内私信">
            <aside className="msg-dm-sidebar">
              <div className="msg-dm-search">
                <Search aria-hidden="true" />
                <input
                  value={userQuery}
                  onChange={(e) => {
                    const next = e.target.value;
                    setUserQuery(next);
                    if (!next.trim()) {
                      setSearchResults([]);
                      setSearchingUsers(false);
                    }
                  }}
                  placeholder="搜索同学昵称发起私信…"
                  aria-label="搜索同学昵称发起私信"
                />
                {userQuery && (
                  <button
                    type="button"
                    className="msg-search-clear"
                    onClick={() => {
                      setUserQuery("");
                      setSearchResults([]);
                      setSearchingUsers(false);
                    }}
                    aria-label="清空"
                  >
                    <X aria-hidden="true" />
                  </button>
                )}
              </div>

              {userQuery.trim() ? (
                <div className="msg-thread-scroll">
                  <div className="msg-list-section-label">搜索用户</div>
                  {searchingUsers ? (
                    <div className="msg-sidebar-empty">搜索中…</div>
                  ) : searchResults.length === 0 ? (
                    <div className="msg-sidebar-empty">未找到匹配昵称的同学</div>
                  ) : (
                    <ul className="msg-thread-list">
                      {searchResults.map((u) => (
                        <li key={u.id}>
                          <button type="button" className="msg-thread-item" onClick={() => selectPeer(u)}>
                            <UserAvatar user={u} size={36} />
                            <div className="msg-thread-copy">
                              <div className="msg-thread-top">
                                <strong><UserDisplayName userId={u.id} name={u.name} /></strong>
                                <UserLevelBadge userId={u.id} size="xs" />
                              </div>
                              <small>点击开始私信对话</small>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="msg-thread-scroll">
                  {loadingThreads ? (
                    <div className="msg-sidebar-empty">加载会话中…</div>
                  ) : threads.length === 0 ? (
                    <div className="msg-sidebar-empty">
                      暂无私信会话<br />在上方搜索昵称，或去同学主页点「发私信」
                    </div>
                  ) : (
                    <ul className="msg-thread-list">
                      {threads.map((t) => (
                        <li key={t.threadKey}>
                          <button
                            type="button"
                            className={`msg-thread-item ${activePeerId === t.peer.id ? "active" : ""}`}
                            onClick={() => selectPeer(t.peer)}
                          >
                            <UserAvatar user={t.peer} size={38} />
                            <div className="msg-thread-copy">
                              <div className="msg-thread-top">
                                <strong><UserDisplayName userId={t.peer.id} name={t.peer.name} /></strong>
                                <time>{formatRelativeTime(t.lastMessage.createdAt)}</time>
                              </div>
                              <div className="msg-thread-bottom">
                                <small>
                                  {t.lastMessage.senderId === user?.id ? "我：" : ""}
                                  {t.lastMessage.content}
                                </small>
                                {t.unreadCount > 0 && (
                                  <em className="msg-thread-unread">{t.unreadCount > 99 ? "99+" : t.unreadCount}</em>
                                )}
                              </div>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </aside>

            <div className="msg-dm-chat">
              {!activePeerId ? (
                <div className="msg-empty">
                  <MessageSquare aria-hidden="true" />
                  <p>选择左侧会话或搜索同学开始聊天</p>
                  <span>站内私信支持直接与任意同学或管理员交流选课与备考经验。</span>
                </div>
              ) : (
                <>
                  <header className="msg-chat-head">
                    <div className="msg-chat-peer">
                      <button
                        type="button"
                        className="msg-mobile-back"
                        aria-label="返回会话列表"
                        onClick={() => goBack("/messages?tab=dm")}
                      >
                        <ArrowLeft aria-hidden="true" />
                      </button>
                      {activePeer && (
                        <>
                          <UserAvatar user={activePeer} size={34} />
                          <div>
                            <strong><UserDisplayName userId={activePeer.id} name={activePeer.name} /></strong>
                            <UserLevelBadge userId={activePeer.id} size="xs" />
                          </div>
                        </>
                      )}
                    </div>
                    {activePeer && (
                      <button
                        type="button"
                        className="msg-btn"
                        onClick={() => openUserProfile({ id: activePeer.id, name: activePeer.name })}
                      >
                        <span>查看主页</span>
                      </button>
                    )}
                  </header>

                  <div className="msg-chat-scroll" ref={msgScrollRef}>
                    {loadingMsgs && messages.length === 0 ? (
                      <div className="msg-empty">正在加载聊天记录…</div>
                    ) : messages.length === 0 ? (
                      <div className="msg-empty">
                        <p>还没有聊天记录</p>
                        <span>发一条消息打个招呼吧～</span>
                      </div>
                    ) : (
                      <ul className="msg-bubble-list">
                        {messages.map((m) => {
                          const mine = m.senderId === user?.id;
                          return (
                            <li key={m.id} className={`msg-bubble-row ${mine ? "is-mine" : "is-peer"}`}>
                              {!mine && activePeer && (
                                <button
                                  type="button"
                                  className="msg-bubble-avatar"
                                  onClick={() => openUserProfile({ id: activePeer.id, name: activePeer.name })}
                                >
                                  <UserAvatar user={activePeer} size={30} />
                                </button>
                              )}
                              <div className="msg-bubble-col">
                                <div className="msg-bubble">
                                  <CommentMarkdown content={m.content} inverted={mine} />
                                </div>
                                <time dateTime={m.createdAt} title={formatExactTime(m.createdAt)}>
                                  {formatRelativeTime(m.createdAt)}
                                </time>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <form
                    className="msg-chat-composer"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sendMessage();
                    }}
                  >
                    {dmPreview ? (
                      <div className="msg-dm-preview">
                        {dmDraft.trim() ? (
                          <CommentMarkdown content={dmDraft} />
                        ) : (
                          <span className="rd-md-preview-empty">暂无可预览内容</span>
                        )}
                      </div>
                    ) : (
                      <textarea
                        rows={2}
                        maxLength={1000}
                        disabled={sendingDm}
                        value={dmDraft}
                        onChange={(e) => setDmDraft(e.target.value)}
                        placeholder={activePeer ? `给 ${activePeer.name} 发私信（支持 Markdown 与公式，Enter 发送，Shift+Enter 换行）…` : "输入私信内容…"}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void sendMessage();
                          }
                        }}
                      />
                    )}
                    <div className="msg-composer-foot">
                      <div className="msg-composer-left">
                        <span className="rd-composer-chars">{dmDraft.length} / 1000</span>
                        <button
                          type="button"
                          className={`rd-md-toggle ${dmPreview ? "active" : ""}`}
                          onClick={() => setDmPreview((v) => !v)}
                        >
                          {dmPreview ? "返回编辑" : "预览 Markdown"}
                        </button>
                      </div>
                      <button
                        type="submit"
                        className="msg-send-btn"
                        disabled={sendingDm || !dmDraft.trim()}
                      >
                        <Send aria-hidden="true" />
                        <span>{sendingDm ? "发送中" : "发送"}</span>
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
