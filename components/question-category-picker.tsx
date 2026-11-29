"use client";

import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import { Check, Eye, EyeOff, Globe, Layers, Lock, Plus, Tag, X } from "lucide-react";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import {
  CATEGORY_COLORS, createBankCategory, setCategoryQuestion, updateBankCategory, upsertCategory,
  type CategoryColor, type CategoryQuestion, type CategoryVisibility, type QuestionCategory,
} from "../lib/question-categories";

const TYPE_LABEL: Record<CategoryQuestion["type"], string> = {
  single_choice: "单选",
  multiple_choice: "多选",
  true_false: "判断",
  fill_blank: "填空",
  short_answer: "简答",
};

export default function QuestionCategoryBar({
  slug,
  questionId,
  allQuestions,
  categories,
  onCategoriesChange,
  onDialogOpenChange,
  onToast,
}: {
  slug: string;
  questionId: string;
  allQuestions: readonly CategoryQuestion[];
  categories: readonly QuestionCategory[];
  onCategoriesChange: (updater: (prev: QuestionCategory[]) => QuestionCategory[]) => void;
  onDialogOpenChange?: (open: boolean) => void;
  onToast?: (message: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [showAnswers, setShowAnswers] = useState(true);
  const [name, setName] = useState("");
  const [color, setColor] = useState<CategoryColor>("blue");
  const [visibility, setVisibility] = useState<CategoryVisibility>("private");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const ownCategories = useMemo(() => categories.filter((c) => c.isOwner), [categories]);
  const attached = useMemo(
    () => categories.filter((c) => c.questionIds.includes(questionId)),
    [categories, questionId],
  );
  const communityAttached = useMemo(
    () => attached.filter((c) => !c.isOwner),
    [attached],
  );
  const previewCategory = useMemo(
    () => (previewId ? categories.find((c) => c.id === previewId) || null : null),
    [categories, previewId],
  );
  const questionById = useMemo(
    () => new Map(allQuestions.map((q) => [q.id, q])),
    [allQuestions],
  );
  const previewQuestions = useMemo(() => {
    if (!previewCategory) return [];
    return previewCategory.questionIds
      .map((id) => questionById.get(id))
      .filter((item): item is CategoryQuestion => Boolean(item));
  }, [previewCategory, questionById]);

  const setPicker = (open: boolean) => {
    setPickerOpen(open);
    if (open) setError("");
    onDialogOpenChange?.(open || Boolean(previewId));
  };
  const setPreview = (id: string | null) => {
    setPreviewId(id);
    onDialogOpenChange?.(Boolean(id) || pickerOpen);
  };

  const toggleQuestion = async (category: QuestionCategory) => {
    if (busyId) return;
    const include = !category.questionIds.includes(questionId);
    setBusyId(category.id);
    setError("");
    try {
      const updated = await setCategoryQuestion(slug, category.id, questionId, include);
      onCategoriesChange((prev) => upsertCategory(prev, updated));
      onToast?.(include ? `已加入「${category.name}」` : `已移出「${category.name}」`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  };

  const toggleVisibility = async (category: QuestionCategory) => {
    if (busyId) return;
    const next: CategoryVisibility = category.visibility === "public" ? "private" : "public";
    setBusyId(`vis:${category.id}`);
    setError("");
    try {
      const updated = await updateBankCategory(slug, category.id, { visibility: next });
      onCategoriesChange((prev) => upsertCategory(prev, updated));
      onToast?.(next === "public" ? `「${category.name}」已设为公开` : `「${category.name}」已设为私有`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "切换可见性失败");
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError("");
    try {
      const created = await createBankCategory(slug, {
        name: trimmed,
        color,
        visibility,
        questionId,
      });
      onCategoriesChange((prev) => upsertCategory(prev, created));
      setName("");
      onToast?.(`已创建「${created.name}」并加入本题`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "创建失败");
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <div className="qcat-strip" aria-label="题目分类">
        {attached.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`qcat-pill qcat-tone-${cat.color}`}
            title={cat.isOwner ? `查看「${cat.name}」中的相似题` : `${cat.ownerName} 公开整理的分类`}
            onClick={() => setPreview(cat.id)}
          >
            <i className="qcat-dot" aria-hidden="true" />
            <span>{cat.name}</span>
            {cat.visibility === "public" ? <Globe className="qcat-vis-icon" aria-hidden="true" /> : <Lock className="qcat-vis-icon" aria-hidden="true" />}
            <em>{cat.questionCount}</em>
          </button>
        ))}
        <button
          type="button"
          className="qcat-add-trigger"
          onClick={() => setPicker(true)}
        >
          <Tag aria-hidden="true" />
          <span>{attached.some((c) => c.isOwner) ? "管理分类" : "加入分类"}</span>
        </button>
      </div>

      <Dialog
        open={pickerOpen}
        onClose={() => setPicker(false)}
        maxWidth="xs"
        fullWidth
        slotProps={{ paper: { className: "soft-dialog qcat-dialog" } }}
      >
        <DialogTitle>
          <div className="dialog-heading">
            <span className="dialog-icon"><Tag /></span>
            <div>
              <strong>添加到分类</strong>
              <small>归类相似题，支持公开分享或仅自己可见</small>
            </div>
            <button type="button" aria-label="关闭" onClick={() => setPicker(false)}><X /></button>
          </div>
        </DialogTitle>
        <DialogContent>
          <div className="qcat-picker-list">
            {ownCategories.length ? ownCategories.map((cat) => {
              const checked = cat.questionIds.includes(questionId);
              const busy = busyId === cat.id || busyId === `vis:${cat.id}`;
              return (
                <div key={cat.id} className={`qcat-picker-row qcat-tone-${cat.color} ${checked ? "active" : ""}`}>
                  <button
                    type="button"
                    className="qcat-picker-main"
                    disabled={busy}
                    onClick={() => void toggleQuestion(cat)}
                  >
                    <span className={`qcat-check ${checked ? "checked" : ""}`} aria-hidden="true">
                      {checked && <Check />}
                    </span>
                    <i className="qcat-dot" aria-hidden="true" />
                    <strong>{cat.name}</strong>
                    <em>{cat.questionCount} 题</em>
                  </button>
                  <button
                    type="button"
                    className={`qcat-vis-toggle ${cat.visibility}`}
                    disabled={busy}
                    title={cat.visibility === "public" ? "点击切换为私有" : "点击切换为公开"}
                    onClick={() => void toggleVisibility(cat)}
                  >
                    {cat.visibility === "public" ? <><Globe aria-hidden="true" />公开</> : <><Lock aria-hidden="true" />私有</>}
                  </button>
                </div>
              );
            }) : (
              <div className="qcat-empty-hint">
                <Layers aria-hidden="true" />
                <span>还没有分类，在下方新建一个吧</span>
              </div>
            )}
          </div>

          {communityAttached.length > 0 && (
            <div className="qcat-community-box">
              <span>同学已将本题归入</span>
              <div>
                {communityAttached.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`qcat-pill qcat-tone-${cat.color}`}
                    onClick={() => { setPicker(false); setPreview(cat.id); }}
                  >
                    <i className="qcat-dot" aria-hidden="true" />
                    <span>{cat.name}</span>
                    <em>{cat.questionCount} 题</em>
                  </button>
                ))}
              </div>
            </div>
          )}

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
                value={name}
                disabled={creating}
                placeholder="新建分类，如：易混人物 / 高频年代"
                onChange={(event) => { setName(event.target.value); if (error) setError(""); }}
              />
              <button type="submit" disabled={creating || !name.trim()}>
                <Plus aria-hidden="true" />创建并加入
              </button>
            </div>
            <div className="qcat-create-options">
              <div className="qcat-swatches" role="radiogroup" aria-label="分类颜色">
                {CATEGORY_COLORS.map((swatch) => (
                  <button
                    key={swatch.value}
                    type="button"
                    role="radio"
                    aria-checked={color === swatch.value}
                    aria-label={swatch.label}
                    className={color === swatch.value ? "selected" : ""}
                    style={{ "--swatch": swatch.dot } as React.CSSProperties}
                    onClick={() => setColor(swatch.value)}
                  />
                ))}
              </div>
              <div className="qcat-vis-segment" role="radiogroup" aria-label="可见性">
                <button
                  type="button"
                  role="radio"
                  aria-checked={visibility === "private"}
                  onClick={() => setVisibility("private")}
                >
                  <Lock aria-hidden="true" />私有
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={visibility === "public"}
                  onClick={() => setVisibility("public")}
                >
                  <Globe aria-hidden="true" />公开
                </button>
              </div>
            </div>
          </form>

          {error && <p className="qcat-error" role="alert">{error}</p>}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(previewCategory)}
        onClose={() => setPreview(null)}
        maxWidth="md"
        fullWidth
        slotProps={{ paper: { className: "soft-dialog qcat-compare-dialog" } }}
      >
        {previewCategory && (
          <>
            <DialogTitle>
              <div className="dialog-heading">
                <span className={`dialog-icon qcat-tone-${previewCategory.color}`}><Layers /></span>
                <div>
                  <strong className="qcat-compare-heading">
                    {previewCategory.name}
                    <span className={`qcat-vis-badge ${previewCategory.visibility}`}>
                      {previewCategory.visibility === "public" ? <><Globe aria-hidden="true" />公开</> : <><Lock aria-hidden="true" />私有</>}
                    </span>
                  </strong>
                  <small className="inline-meta-line">
                    <span>共 {previewQuestions.length} 道相似题</span>
                    {!previewCategory.isOwner && (
                      <>
                        <span>· 由</span>
                        <span className="inline-user-chip">
                          <UserAvatar user={{ id: previewCategory.ownerId, name: previewCategory.ownerName }} size={16} />
                          <span><UserDisplayName userId={previewCategory.ownerId} name={previewCategory.ownerName} /></span>
                        </span>
                        <span>整理</span>
                      </>
                    )}
                  </small>
                </div>
                <button type="button" aria-label="关闭" onClick={() => setPreview(null)}><X /></button>
              </div>
            </DialogTitle>
            <DialogContent>
              <div className="qcat-compare-toolbar">
                <button type="button" className="qcat-answer-toggle" onClick={() => setShowAnswers((old) => !old)}>
                  {showAnswers ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  {showAnswers ? "隐藏答案" : "显示答案"}
                </button>
                {previewCategory.isOwner && (
                  <button
                    type="button"
                    className="qcat-manage-link"
                    onClick={() => { setPreview(null); setPicker(true); }}
                  >
                    调整本题分类
                  </button>
                )}
              </div>
              <div className="qcat-compare-list">
                {previewQuestions.map((item, idx) => (
                  <article
                    key={item.id}
                    className={`qcat-compare-card ${item.id === questionId ? "current" : ""}`}
                  >
                    <header>
                      <span className="qcat-compare-index">#{idx + 1}</span>
                      <span className="qcat-compare-type">{TYPE_LABEL[item.type]}</span>
                      {item.id === questionId && <em className="qcat-current-pill">当前题</em>}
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
            </DialogContent>
          </>
        )}
      </Dialog>
    </>
  );
}
