"use client";

import { authenticatedFetch } from "../lib/authenticated-fetch";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import { ArrowRight, RefreshCw, Trophy, X } from "lucide-react";
import ListPagination from "./list-pagination";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";

type Rank = { rank: number; userId: string; name: string; answered: number; completionRate: number; isCurrentUser: boolean };
type Ranking = { items: Rank[]; total: number; page: number; questionCount: number; myRank: Rank | null };
type MyProgress = { answered: number; total: number; practicedIds: string[]; unpracticedIds: string[] };

export default function BankLeaderboard({ course, user, onClose, onLogin, onPractice, onPracticeUnpracticed, onViewUser }: {
  course: { slug: string; course: string };
  user: { id: string; name: string } | null;
  onClose: () => void;
  onLogin: () => void;
  onPractice: () => void;
  onPracticeUnpracticed?: (unpracticedIds: string[]) => void;
  onViewUser?: (target: { id: string; name?: string }) => void;
}) {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Ranking; unpracticedIds?: string[]; error?: string } | null>(null);
  const requestKey = `${course.slug}:${user?.id || "guest"}:${page}:${attempt}`;
  const current = result?.key === requestKey ? result : null;
  const data = current?.data;
  const unpracticedIds = current?.unpracticedIds ?? [];

  useEffect(() => {
    const controller = new AbortController();
    const rankingPromise = authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/leaderboard?page=${page}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as Ranking & { error?: string };
        if (!response.ok) throw new Error(payload.error || "排行榜加载失败");
        return payload;
      });
    const progressPromise = user
      ? authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/my-progress`, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => (response.ok ? (await response.json() as MyProgress) : null))
        .catch(() => null)
      : Promise.resolve(null);

    void Promise.all([rankingPromise, progressPromise])
      .then(([rankingData, progress]) => {
        if (!controller.signal.aborted) {
          setResult({ key: requestKey, data: rankingData, unpracticedIds: progress?.unpracticedIds ?? [] });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ key: requestKey, error: error instanceof Error ? error.message : "排行榜加载失败" });
        }
      });
    return () => controller.abort();
  }, [course.slug, page, requestKey, user]);

  const remaining = data?.myRank ? Math.max(0, data.questionCount - data.myRank.answered) : 0;
  const canFillGaps = Boolean(data?.myRank && remaining > 0 && unpracticedIds.length > 0 && onPracticeUnpracticed);

  return <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="leaderboard-title" slotProps={{ paper: { className: "soft-dialog leaderboard-dialog" } }}>
    <DialogTitle component="div">
      <div className="dialog-heading">
        <span className="leaderboard-icon"><Trophy aria-hidden="true" /></span>
        <div><h2 id="leaderboard-title">题库排行榜</h2><small>{course.course}</small></div>
        <button aria-label="关闭排行榜" onClick={onClose}><X /></button>
      </div>
    </DialogTitle>
    <DialogContent>
      <div className="leaderboard-rule"><button aria-label="刷新排行榜" onClick={() => setAttempt((value) => value + 1)}><RefreshCw /></button></div>
      {!user ? <div className="leaderboard-personal"><div><strong>登录后参与排行</strong><small>从本功能上线后的登录练习开始统计</small></div><button onClick={onLogin}>去登录 <ArrowRight /></button></div>
        : data && <div className="leaderboard-personal">
          <div>
            <strong>{data.myRank ? `我的排名 · 第 ${data.myRank.rank} 名` : "你还未上榜"}</strong>
            <small>
              {data.myRank
                ? `已练 ${data.myRank.answered} / ${data.questionCount} 道 · 覆盖 ${data.myRank.completionRate}%${remaining > 0 ? `（还差 ${remaining} 题）` : ""}`
                : "完成一道练习，即可加入本题库排行"}
            </small>
          </div>
          {canFillGaps ? (
            <button onClick={() => onPracticeUnpracticed?.(unpracticedIds)}>补刷剩余 {unpracticedIds.length} 题 <ArrowRight /></button>
          ) : (
            <button onClick={onPractice}>去练习 <ArrowRight /></button>
          )}
        </div>}
      {!current && <div className="leaderboard-state" role="status"><span className="review-spinner" />正在加载排行榜…</div>}
      {current?.error && <div className="leaderboard-state" role="alert"><p>{current.error}</p><button onClick={() => setAttempt((value) => value + 1)}>重新加载</button></div>}
      {data && (data.items.length ? <>
        <div className="leaderboard-count">已有 <strong>{data.total}</strong> 位同学参与<span>可计入排行 {data.questionCount} 题</span></div>
        <div className="leaderboard-columns" aria-hidden="true"><span>排名 / 同学</span><span>已练题数</span></div>
        <ol className="leaderboard-list" start={(data.page - 1) * 10 + 1} aria-label="题库刷题排行榜">
          {data.items.map((item) => <li key={item.userId} className={item.isCurrentUser ? "is-me" : ""}>
            <span className={`leaderboard-position rank-${item.rank}`} aria-label={`第 ${item.rank} 名`}>{item.rank <= 3 ? <Trophy aria-hidden="true" /> : null}{item.rank}</span>
            <div className="leaderboard-name">
              {onViewUser ? (
                <button type="button" className="leaderboard-user-btn" onClick={() => onViewUser({ id: item.userId, name: item.name })}>
                  <UserAvatar user={{ id: item.userId, name: item.name }} size={26} />
                  <strong><UserDisplayName userId={item.userId} name={item.name} /></strong>
                  <UserLevelBadge userId={item.userId} size="xs" />
                </button>
              ) : (
                <>
                  <UserAvatar user={{ id: item.userId, name: item.name }} size={26} />
                  <strong><UserDisplayName userId={item.userId} name={item.name} /></strong>
                  <UserLevelBadge userId={item.userId} size="xs" />
                </>
              )}
              {item.isCurrentUser && <span>我</span>}
            </div>
            <div className="leaderboard-score"><strong>{item.answered}<small> 题</small></strong><span>覆盖 {item.completionRate}%</span></div>
          </li>)}
        </ol>
        <ListPagination page={data.page} total={data.total} onPage={setPage} />
      </> : <div className="leaderboard-state"><Trophy className="leaderboard-empty-icon" /><h3>还没有同学上榜</h3><p>完成练习，成为本题库的第一位学习者</p><button onClick={user ? onPractice : onLogin}>{user ? "开始练习" : "登录并参与"}</button></div>)}
    </DialogContent>
  </Dialog>;
}
