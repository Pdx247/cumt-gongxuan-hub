export type AdminSkinId = "default" | "hanger" | "taffy" | "mint" | "lavender";

export type AdminSkinMeta = {
  id: AdminSkinId;
  name: string;
  badge: string;
  description: string;
  accent: string;
  accentDeep: string;
  softBg: string;
  orbA: string;
  orbB: string;
  glass: boolean;
};

export const ADMIN_SKINS: readonly AdminSkinMeta[] = [
  {
    id: "default",
    name: "默认极简",
    badge: "经典白",
    description: "纯净白底与经典蓝配色，关闭液态玻璃特效",
    accent: "#3b82f6",
    accentDeep: "#2563eb",
    softBg: "#edf4ff",
    orbA: "#dbeafe",
    orbB: "#e0e7ff",
    glass: false,
  },
  {
    id: "hanger",
    name: "hanger 模式",
    badge: "冰川蓝 · 液态玻璃",
    description: "纯白主体叠加冰川蓝液态玻璃折射与通透高光",
    accent: "#2563eb",
    accentDeep: "#0284c7",
    softBg: "#e8f4ff",
    orbA: "#7dd3fc",
    orbB: "#93c5fd",
    glass: true,
  },
  {
    id: "taffy",
    name: "taffy 模式",
    badge: "樱花粉 · 液态玻璃",
    description: "纯白主体搭配甜柔樱花粉液态玻璃与珠光高光",
    accent: "#ec4899",
    accentDeep: "#db2777",
    softBg: "#fdf0f6",
    orbA: "#f9a8d4",
    orbB: "#fbcfe8",
    glass: true,
  },
  {
    id: "mint",
    name: "薄荷模式",
    badge: "翡翠绿 · 液态玻璃",
    description: "纯白主体搭配清透薄荷翡翠绿与柔光毛玻璃",
    accent: "#10b981",
    accentDeep: "#059669",
    softBg: "#e8faf2",
    orbA: "#6ee7b7",
    orbB: "#99f6e4",
    glass: true,
  },
  {
    id: "lavender",
    name: "薰衣草模式",
    badge: "柔雾紫 · 液态玻璃",
    description: "纯白主体搭配轻盈薰衣草紫与通透棱镜玻璃",
    accent: "#8b5cf6",
    accentDeep: "#7c3aed",
    softBg: "#f3edff",
    orbA: "#c4b5fd",
    orbB: "#ddd6fe",
    glass: true,
  },
] as const;

const VALID_SKIN_SET = new Set<string>(ADMIN_SKINS.map((s) => s.id));

export function normalizeAdminSkin(value: unknown): AdminSkinId {
  return typeof value === "string" && VALID_SKIN_SET.has(value) ? (value as AdminSkinId) : "default";
}

export function getAdminSkinMeta(id: AdminSkinId): AdminSkinMeta {
  return ADMIN_SKINS.find((s) => s.id === id) || ADMIN_SKINS[0];
}
