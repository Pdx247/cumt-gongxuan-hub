import { authenticatedFetch } from "./authenticated-fetch";

export type CategoryColor = "blue" | "emerald" | "amber" | "violet" | "rose" | "cyan";
export type CategoryVisibility = "public" | "private";

export type QuestionCategory = {
  id: string;
  slug: string;
  name: string;
  color: CategoryColor;
  visibility: CategoryVisibility;
  ownerId: string;
  ownerName: string;
  isOwner: boolean;
  questionIds: string[];
  questionCount: number;
  createdAt: string;
  updatedAt: string;
};

export type CategoryFilter = {
  id: string;
  name: string;
  color: CategoryColor;
  questionIds: string[];
};

export type CategoryQuestion = {
  id: string;
  type: "single_choice" | "multiple_choice" | "true_false" | "fill_blank" | "short_answer";
  question: string;
  options: Record<string, string>;
  answers: string[];
  section?: string;
  explanation?: string;
};

export const CATEGORY_COLORS: readonly { value: CategoryColor; label: string; dot: string }[] = [
  { value: "blue", label: "蓝色", dot: "#3b82f6" },
  { value: "emerald", label: "青绿", dot: "#10b981" },
  { value: "amber", label: "琥珀", dot: "#f59e0b" },
  { value: "violet", label: "紫罗兰", dot: "#8b5cf6" },
  { value: "rose", label: "玫瑰", dot: "#f43f5e" },
  { value: "cyan", label: "天青", dot: "#06b6d4" },
];

async function parseJson<T>(response: Response, fallback: string): Promise<T> {
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error || fallback);
  return data;
}

export async function fetchBankCategories(slug: string, signal?: AbortSignal): Promise<QuestionCategory[]> {
  const response = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(slug)}/categories`, {
    signal,
    cache: "no-store",
  });
  const data = await parseJson<{ categories: QuestionCategory[] }>(response, "分类读取失败");
  return Array.isArray(data.categories) ? data.categories : [];
}

export async function createBankCategory(
  slug: string,
  payload: { name: string; color: CategoryColor; visibility: CategoryVisibility; questionId?: string },
): Promise<QuestionCategory> {
  const response = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(slug)}/categories`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseJson<{ category: QuestionCategory }>(response, "创建分类失败");
  return data.category;
}

export async function updateBankCategory(
  slug: string,
  categoryId: string,
  payload: { name?: string; color?: CategoryColor; visibility?: CategoryVisibility },
): Promise<QuestionCategory> {
  const response = await authenticatedFetch(
    `/api/ai/banks/${encodeURIComponent(slug)}/categories/${encodeURIComponent(categoryId)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  const data = await parseJson<{ category: QuestionCategory }>(response, "更新分类失败");
  return data.category;
}

export async function deleteBankCategory(slug: string, categoryId: string): Promise<void> {
  const response = await authenticatedFetch(
    `/api/ai/banks/${encodeURIComponent(slug)}/categories/${encodeURIComponent(categoryId)}`,
    { method: "DELETE" },
  );
  await parseJson<{ ok: boolean }>(response, "删除分类失败");
}

export async function setCategoryQuestion(
  slug: string,
  categoryId: string,
  questionId: string,
  include: boolean,
): Promise<QuestionCategory> {
  const response = await authenticatedFetch(
    `/api/ai/banks/${encodeURIComponent(slug)}/categories/${encodeURIComponent(categoryId)}/questions/${encodeURIComponent(questionId)}`,
    { method: include ? "PUT" : "DELETE" },
  );
  const data = await parseJson<{ category: QuestionCategory }>(response, include ? "加入分类失败" : "移出分类失败");
  return data.category;
}

export function upsertCategory(list: readonly QuestionCategory[], updated: QuestionCategory): QuestionCategory[] {
  const exists = list.some((item) => item.id === updated.id);
  const next = exists ? list.map((item) => (item.id === updated.id ? updated : item)) : [updated, ...list];
  return next.sort((a, b) => {
    if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}
