"use client";

import { useUserLevel } from "../lib/avatar-directory";
import type { UserLevelInfo } from "../lib/user-level";

export default function UserLevelBadge({
  userId,
  levelInfo,
  size = "xs",
  showTitle = false,
}: {
  userId?: string | null;
  levelInfo?: UserLevelInfo | null;
  size?: "xs" | "sm" | "md";
  showTitle?: boolean;
}) {
  const fromDir = useUserLevel(userId);
  const resolved = levelInfo ?? fromDir;
  if (!resolved) return null;

  const tooltip = `Lv.${resolved.level} ${resolved.title} · ${resolved.xp} XP（上传 ${resolved.uploads} 门 · 合并 ${resolved.merges} 次 · 刷题 ${resolved.practiced} 题）`;

  return (
    <span
      className={`user-lv-badge user-lv--${resolved.level} user-lv--${size}`}
      title={tooltip}
      aria-label={`等级 Lv.${resolved.level} ${resolved.title}`}
    >
      <em>Lv.{resolved.level}</em>
      {showTitle && <b>{resolved.title}</b>}
    </span>
  );
}
