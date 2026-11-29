"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import {
  ArrowLeft, BookOpen, Brain, Check, Eye, EyeOff, Globe, Layers,
  Lock, Pencil, Plus, Tags, Trash2, X,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import {
  CATEGORY_COLORS, createBankCategory, deleteBankCategory, fetchBankCategories,
  setCategoryQuestion, updateBankCategory, upsertCategory,
  type CategoryColor, type CategoryFilter, type CategoryQuestion,
  type CategoryVisibility, type QuestionCategory,
} from "../lib/question-categories";

type CourseRef = { slug: string; course: string };
type Tab = "all" | "mine" | "public";

const TYPE_LABEL: Record<CategoryQuestion["type"], string> = {
  single_choice: "单选",
  multiple_choice: "多选",
  true_false: "判断",
  fill_blank: "填空",
  short_answer: "简答",
};

export default function BankCategoriesDialog({
  course,
  selectedCategoryId,
  onSelectCategory,
  onClose,
  onPracticeCategory,
  onMemorizeCategory,
  onViewUser,
  onToast,
}: {
  course: CourseRef;
  selectedCategoryId?: string | null;
  onSelectCategory?: (id: string | null) => void;
  onClose: () => void;
  onPracticeCategory: (course: CourseRef, filter: CategoryFilter) => void;
  onMemorizeCategory: (course: CourseRef, filter: CategoryFilter) => void;
  onViewUser?: (target: { id: string; name?: string }) => void;
  onToast: (message: string) => void;
}) {
  const [categories, setCategories] = useState<QuestionCategory[]>([]);
  const [questions, setQuestions] = useState<CategoryQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const selectedId = onSelectCategory ? (selectedCategoryId ?? null) : localSelectedId;
  const setSelectedId = (id: string | null) => {
    if (onSelectCategory) onSelectCategory(id);
    else setLocalSelectedId(id);
  };
  const [showAnswers, setShowAnswers] = useState(true);

  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState<CategoryColor>("blue");
  const [newVisibility, setNewVisibility] = useState<CategoryVisibility>("private");
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<CategoryColor>("blue");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchBankCategories(course.slug, controller.signal),
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}`, { signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error("题库加载失败");
          const bank = await res.json() as { questions?: CategoryQuestion[] };
          return Array.isArray(bank.questions) ? bank.questions : [];
        }),
    ])
      .then(([cats, qs]) => {
        if (controller.signal.aborted) return;
        setCategories(cats);
        setQuestions(qs);
        setError("");
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "加载失败");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [course.slug]);

  const questionById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const selected = useMemo(
    () => (selectedId ? categories.find((c) => c.id === selectedId) || null : null),
    [categories, selectedId],
  );
  const selectedQuestions = useMemo(() => {
    if (!selected) return [];
    return selected.questionIds
      .map((id) => questionById.get(id))
      .filter((item): item is CategoryQuestion => Boolean(item));
  }, [selected, questionById]);

  const visibleCategories = useMemo(() => {
    if (tab === "mine") return categories.filter((c) => c.isOwner);
    if (tab === "public") return categories.filter((c) => c.visibility === "public");
    return categories;
  }, [categories, tab]);

  const mineCount = categories.filter((c) => c.isOwner).length;
  const publicCount = categories.filter((c) => c.visibility === "public").length;

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError("");
    try {
      const created = await createBankCategory(course.slug, {
        name: trimmed,
        color: newColor,
        visibility: newVisibility,
      });
      setCategories((prev) => upsertCategory(prev, created));
      setNewName("");
      onToast(`已创建分类「${created.name}」`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "创建失败");
    } finally {
      setCreating(false);
    }
  };

  const handleToggleVisibility = async (category: QuestionCategory) => {
    if (busyKey) return;
    const next: CategoryVisibility = category.visibility === "public" ? "private" : "public";
    setBusyKey(`vis:${category.id}`);
    setError("");
    try {
      const updated = await updateBankCategory(course.slug, category.id, { visibility: next });
      setCategories((prev) => upsertCategory(prev, updated));
      onToast(next === "public" ? `「${category.name}」已公开` : `「${category.name}」已设为私有`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "切换失败");
    } finally {
      setBusyKey(null);
    }
  };

  const startEdit = (category: QuestionCategory) => {
    setEditingId(category.id);
    setEditName(category.name);
    setEditColor(category.color);
    setError("");
  };

  const saveEdit = async (category: QuestionCategory) => {
    const trimmed = editName.trim();
    if (!trimmed || busyKey) return;
    setBusyKey(`edit:${category.id}`);
    setError("");
    try {
      const updated = await updateBankCategory(course.slug, category.id, {
        name: trimmed,
        color: editColor,
      });
      setCategories((prev) => upsertCategory(prev, updated));
      setEditingId(null);
      onToast("分类已更新");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (category: QuestionCategory) => {
    if (busyKey) return;
    setBusyKey(`del:${category.id}`);
    setError("");
    try {
      await deleteBankCategory(course.slug, category.id);
      setCategories((prev) => prev.filter((item) => item.id !== category.id));
      if (selectedId === category.id) setSelectedId(null);
      onToast(`已删除「${category.name}」`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "删除失败");
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveQuestion = async (category: QuestionCategory, questionId: string) => {
    if (busyKey) return;
    setBusyKey(`rm:${questionId}`);
    setError("");
    try {
      const updated = await setCategoryQuestion(course.slug, category.id, questionId, false);
      setCategories((prev) => upsertCategory(prev, updated));
      onToast("已从分类移出");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "移出失败");
    } finally {
      setBusyKey(null);
    }
  };

  const launchFilter = (category: QuestionCategory): CategoryFilter => ({
    id: category.id,
    name: category.name,
    color: category.color,
    questionIds: category.questionIds,
  });

  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="md"
      fullWidth
      slotProps={{ paper: { className: "soft-dialog qcat-manager-dialog" } }}
    >
      <DialogTitle>
        <div className="dialog-heading">
          {selected ? (
            <button type="button" className="qcat-back-circle" aria-label="返回分类列表" onClick={() => setSelectedId(null)}>
              <ArrowLeft />
            </button>
          ) : (
            <span className="dialog-icon"><Tags /></span>
          )}
          <div>
            <strong className="qcat-compare-heading">
              {selected ? selected.name : "题目分类"}
              {selected && (
                <span className={`qcat-vis-badge ${selected.visibility}`}>
                  {selected.visibility === "public" ? <><Globe aria-hidden="true" />公开</> : <><Lock aria-hidden="true" />私有</>}
                </span>
              )}
            </strong>
            <small className="inline-meta-line">
              {selected ? (
                <>
                  <span>{course.course} · {selectedQuestions.length} 道题</span>
                  {!selected.isOwner && (
                    <>
                      <span>· 由</span>
                      {onViewUser ? (
                        <button type="button" className="user-link-chip" onClick={() => onViewUser({ id: selected.ownerId, name: selected.ownerName })}>
                          <UserAvatar user={{ id: selected.ownerId, name: selected.ownerName }} size={16} />
                          <span><UserDisplayName userId={selected.ownerId} name={selected.ownerName} /></span>
                        </button>
                      ) : (
                        <span className="inline-user-chip">
                          <UserAvatar user={{ id: selected.ownerId, name: selected.ownerName }} size={16} />
                          <span><UserDisplayName userId={selected.ownerId} name={selected.ownerName} /></span>
                        </span>
                      )}
                      <span>整理</span>
                    </>
                  )}
                </>
              ) : (
                `${course.course} · 归类对比相似题`
              )}
            </small>
          </div>
          <button type="button" aria-label="关闭" onClick={onClose}><X /></button>
        </div>
      </DialogTitle>

      <DialogContent>
        {error && <p className="qcat-error" role="alert">{error}</p>}

        {loading ? (
          <div className="qcat-loading"><span /></div>
        ) : selected ? (
          <div className="qcat-detail-view">
            <div className="qcat-detail-actions">
              <div className="qcat-detail-study">
                <button
                  type="button"
                  className="qcat-study-primary"
                  disabled={!selectedQuestions.length}
                  onClick={() => onPracticeCategory(course, launchFilter(selected))}
                >
                  <BookOpen aria-hidden="true" />顺序刷此分类
                </button>
                <button
                  type="button"
                  className="qcat-study-secondary"
                  disabled={!selectedQuestions.length}
                  onClick={() => onMemorizeCategory(course, launchFilter(selected))}
                >
                  <Brain aria-hidden="true" />背诵此分类
                </button>
              </div>
              <button type="button" className="qcat-answer-toggle" onClick={() => setShowAnswers((old) => !old)}>
                {showAnswers ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                {showAnswers ? "隐藏答案" : "显示答案"}
              </button>
            </div>

            {selectedQuestions.length ? (
              <div className="qcat-compare-list">
                {selectedQuestions.map((item, idx) => (
                  <article key={item.id} className="qcat-compare-card">
                    <header>
                      <span className="qcat-compare-index">#{idx + 1}</span>
                      <span className="qcat-compare-type">{TYPE_LABEL[item.type]}</span>
                      {item.section && <small className="qcat-compare-section">{item.section}</small>}
                      {selected.isOwner && (
                        <button
                          type="button"
                          className="qcat-remove-item"
                          disabled={busyKey === `rm:${item.id}`}
                          onClick={() => void handleRemoveQuestion(selected, item.id)}
                        >
                          移出
                        </button>
                      )}
                    </header>
                    <h4>{item.question}</h4>
                    {showAnswers && (
                      <div className="qcat-compare-answer">
                        <b>答案</b>
                        <span>
                          {item.answers.map((ans) =>
                            Object.hasOwn(item.options || {}, ans) ? `${ans}. ${item.options[ans]}` : ans,
                          ).join("；")}
                        </span>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <div className="qcat-empty-hint large">
                <Layers aria-hidden="true" />
                <span>这个分类里还没有题目，在顺序刷题或背诵模式中随时可以添加</span>
              </div>
            )}
          </div>
        ) : (
          <div className="qcat-manager-body">
            <div className="qcat-filter-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>
                全部 <em>{categories.length}</em>
              </button>
              <button type="button" role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")}>
                我的 <em>{mineCount}</em>
              </button>
              <button type="button" role="tab" aria-selected={tab === "public"} onClick={() => setTab("public")}>
                公开 <em>{publicCount}</em>
              </button>
            </div>

            <div className="qcat-card-grid">
              {visibleCategories.length ? visibleCategories.map((cat) => {
                const isEditing = editingId === cat.id;
                return (
                  <article key={cat.id} className={`qcat-folder-card qcat-tone-${cat.color}`}>
                    {isEditing ? (
                      <div className="qcat-inline-edit">
                        <input
                          type="text"
                          maxLength={24}
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void saveEdit(cat);
                            if (event.key === "Escape") setEditingId(null);
                          }}
                        />
                        <div className="qcat-swatches">
                          {CATEGORY_COLORS.map((swatch) => (
                            <button
                              key={swatch.value}
                              type="button"
                              aria-label={swatch.label}
                              className={editColor === swatch.value ? "selected" : ""}
                              style={{ "--swatch": swatch.dot } as React.CSSProperties}
                              onClick={() => setEditColor(swatch.value)}
                            />
                          ))}
                        </div>
                        <div className="qcat-inline-edit-actions">
                          <button type="button" onClick={() => setEditingId(null)}>取消</button>
                          <button type="button" className="primary" disabled={!editName.trim() || busyKey === `edit:${cat.id}`} onClick={() => void saveEdit(cat)}>
                            <Check aria-hidden="true" />保存
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button type="button" className="qcat-folder-main" onClick={() => setSelectedId(cat.id)}>
                          <div className="qcat-folder-top">
                            <i className="qcat-dot" aria-hidden="true" />
                            <strong>{cat.name}</strong>
                            <span className={`qcat-vis-badge ${cat.visibility}`}>
                              {cat.visibility === "public" ? <><Globe aria-hidden="true" />公开</> : <><Lock aria-hidden="true" />私有</>}
                            </span>
                          </div>
                          <div className="qcat-folder-meta">
                            <span>{cat.questionCount} 道题</span>
                            {!cat.isOwner && (
                              <span className="inline-user-chip">
                                <UserAvatar user={{ id: cat.ownerId, name: cat.ownerName }} size={15} />
                                <span><UserDisplayName userId={cat.ownerId} name={cat.ownerName} /></span>
                              </span>
                            )}
                          </div>
                        </button>
                        <div className="qcat-folder-footer">
                          <div className="qcat-folder-quick">
                            <button
                              type="button"
                              disabled={!cat.questionCount}
                              onClick={() => onPracticeCategory(course, launchFilter(cat))}
                            >
                              顺序刷
                            </button>
                            <button
                              type="button"
                              disabled={!cat.questionCount}
                              onClick={() => onMemorizeCategory(course, launchFilter(cat))}
                            >
                              背诵
                            </button>
                          </div>
                          {cat.isOwner && (
                            <div className="qcat-folder-ops">
                              <button
                                type="button"
                                title={cat.visibility === "public" ? "转为私有" : "转为公开"}
                                disabled={busyKey === `vis:${cat.id}`}
                                onClick={() => void handleToggleVisibility(cat)}
                              >
                                {cat.visibility === "public" ? <Lock /> : <Globe />}
                              </button>
                              <button type="button" title="编辑" onClick={() => startEdit(cat)}>
                                <Pencil />
                              </button>
                              <button
                                type="button"
                                className="danger"
                                title="删除分类"
                                disabled={busyKey === `del:${cat.id}`}
                                onClick={() => void handleDelete(cat)}
                              >
                                <Trash2 />
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </article>
                );
              }) : (
                <div className="qcat-empty-hint large">
                  <Tags aria-hidden="true" />
                  <span>{tab === "public" ? "暂无公开分类" : "还没有题目分类，创建一个或在刷题时随手添加"}</span>
                </div>
              )}
            </div>

            <form
              className="qcat-create-box"
              onSubmit={(event) => {
                event.preventDefault();
                void handleCreate();
              }}
            >
              <div className="qcat-create-row">
                <input
                  type="text"
                  maxLength={24}
                  value={newName}
                  disabled={creating}
                  placeholder="新建分类，如：易混概念 / 重要人物"
                  onChange={(event) => { setNewName(event.target.value); if (error) setError(""); }}
                />
                <button type="submit" disabled={creating || !newName.trim()}>
                  <Plus aria-hidden="true" />新建分类
                </button>
              </div>
              <div className="qcat-create-options">
                <div className="qcat-swatches" role="radiogroup" aria-label="分类颜色">
                  {CATEGORY_COLORS.map((swatch) => (
                    <button
                      key={swatch.value}
                      type="button"
                      role="radio"
                      aria-checked={newColor === swatch.value}
                      aria-label={swatch.label}
                      className={newColor === swatch.value ? "selected" : ""}
                      style={{ "--swatch": swatch.dot } as React.CSSProperties}
                      onClick={() => setNewColor(swatch.value)}
                    />
                  ))}
                </div>
                <div className="qcat-vis-segment" role="radiogroup" aria-label="可见性">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={newVisibility === "private"}
                    onClick={() => setNewVisibility("private")}
                  >
                    <Lock aria-hidden="true" />私有
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={newVisibility === "public"}
                    onClick={() => setNewVisibility("public")}
                  >
                    <Globe aria-hidden="true" />公开
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
