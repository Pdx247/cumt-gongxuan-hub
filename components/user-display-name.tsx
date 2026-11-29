"use client";

export const VIP_USER_ID = (process.env.NEXT_PUBLIC_VIP_USER_ID || "").trim();
export const VIP_USER_NAME = (process.env.NEXT_PUBLIC_VIP_USER_NAME || "").trim().toLowerCase();

export function isVipDisplayName(userId?: string | null, name?: string | null): boolean {
  if (!VIP_USER_NAME) return false;
  const cleanName = String(name || "").trim().toLowerCase();
  if (cleanName !== VIP_USER_NAME) return false;
  if (VIP_USER_ID && userId && userId !== VIP_USER_ID) return false;
  return true;
}

export default function UserDisplayName({
  userId,
  name,
  className = "",
}: {
  userId?: string | null;
  name?: string | null;
  className?: string;
}) {
  const text = String(name || "");
  if (!text) return null;
  if (!isVipDisplayName(userId, text)) {
    return <>{text}</>;
  }
  return (
    <span
      className={`user-name-vip${className ? ` ${className}` : ""}`}
      data-vip-name="true"
    >
      {text}
    </span>
  );
}
