"use client";

import { Avatar } from "@mui/material";
import { UserRound } from "lucide-react";
import { useIsAdminUser, useResolvedAvatarUrl } from "../lib/avatar-directory";

const TONES = [
  { bg: "#e8f1ff", fg: "#2f64c4" },
  { bg: "#e7f7ef", fg: "#187a52" },
  { bg: "#fef3dc", fg: "#a86b12" },
  { bg: "#f2ebff", fg: "#6c43c7" },
  { bg: "#fdebf0", fg: "#be3c62" },
  { bg: "#e5f6fb", fg: "#187394" },
];

function toneFor(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return TONES[hash % TONES.length];
}

export default function UserAvatar({ user, size = 24, preview }: {
  user: { id?: string; name: string; avatarUrl?: string | null; isAdmin?: boolean } | null;
  size?: number;
  preview?: string;
}) {
  const resolved = useResolvedAvatarUrl(user?.id, user?.avatarUrl);
  const isAdmin = useIsAdminUser(user?.id, user?.isAdmin);
  const src = preview || resolved;
  const label = user?.name?.trim() || "";
  const initial = label ? Array.from(label)[0].toUpperCase() : "";
  const tone = label ? toneFor(user?.id || label) : { bg: "#eaf2ff", fg: "#6997db" };

  const avatar = (
    <Avatar
      className={`user-avatar${isAdmin ? " user-avatar--admin" : ""}`}
      src={src}
      alt={preview ? "待上传头像预览" : label ? `${label}的头像` : ""}
      sx={{
        width: size,
        height: size,
        bgcolor: tone.bg,
        color: tone.fg,
        fontSize: Math.max(9, Math.round(size * 0.46)),
        fontWeight: 700,
      }}
    >
      {initial || <UserRound aria-hidden="true" style={{ width: size * 0.56, height: size * 0.56 }} />}
    </Avatar>
  );

  if (!isAdmin) return avatar;

  const tier = size >= 56 ? "lg" : size >= 24 ? "md" : "sm";
  return (
    <span className={`user-avatar-frame user-avatar-frame--${tier}`} data-admin="true">
      {avatar}
      <em className="user-avatar-admin-tag" aria-label="管理员">ADMIN</em>
    </span>
  );
}
