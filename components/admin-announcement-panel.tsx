"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Check, Megaphone, RotateCcw } from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { formatExactTime } from "../lib/relative-time";
import {
  dispatchSiteAnnouncementUpdated,
  type SiteAnnouncement,
} from "./top-announcement-bar";

const MAX_LEN = 400;

export default function AdminAnnouncementPanel({
  onToast,
}: {
  onToast: (message: string) => void;
}) {
  const [saved, setSaved] = useState<SiteAnnouncement | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/ai/announcement", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<{ announcement?: SiteAnnouncement }>) : Promise.reject(new Error("加载公告失败"))))
      .then((data) => {
        if (controller.signal.aborted) return;
        const item = data?.announcement || { enabled: false, text: "", updatedAt: "", updatedBy: null };
        setSaved(item);
        setEnabled(Boolean(item.enabled));
        setText(item.text || "");
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "加载公告失败");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  const cleanDraft = text.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  const isDirty = Boolean(
    saved && (enabled !== saved.enabled || cleanDraft !== (saved.text || "").trim()),
  );
  const previewText = cleanDraft || "这里会实时预览滚动公告的展示效果……";
  const previewDuration = Math.max(26, Math.min(72, Math.round(previewText.length * 0.65)));

  const handleSave = async () => {
    if (saving) return;
    if (enabled && !cleanDraft) {
      setError("开启滚动公告时请填写公告内容");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await authenticatedFetch("/api/ai/admin/announcement", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled, text: cleanDraft }),
      });
      const data = await res.json().catch(() => ({})) as { announcement?: SiteAnnouncement; error?: string };
      if (!res.ok || !data.announcement) {
        throw new Error(data.error || "保存公告失败");
      }
      setSaved(data.announcement);
      setEnabled(Boolean(data.announcement.enabled));
      setText(data.announcement.text || "");
      dispatchSiteAnnouncementUpdated(data.announcement);
      onToast(data.announcement.enabled ? "滚动公告已更新并全站生效" : "已关闭顶部滚动公告");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "保存公告失败");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (!saved) return;
    setEnabled(Boolean(saved.enabled));
    setText(saved.text || "");
    setError("");
  };

  return (
    <section className="admin-announce-panel" aria-label="全站顶部滚动公告管理">
      <div className="admin-announce-head">
        <div>
          <h2>顶部滚动公告</h2>
          <p>公告会显示在全站页面最上方，支持横向循环滚动与悬停暂停；修改后立即对所有访问者生效。</p>
        </div>
        <span className={`admin-announce-status ${enabled && cleanDraft ? "is-on" : ""}`}>
          {enabled && cleanDraft ? "展示中" : "已关闭"}
        </span>
      </div>

      {/* Live Preview */}
      <div className="admin-announce-preview-wrap">
        <div className="admin-announce-preview-label">实时预览</div>
        <div className={`top-ticker is-preview ${!enabled ? "is-muted" : ""}`}>
          <div className="top-ticker-inner">
            <span className="top-ticker-badge">
              <Megaphone aria-hidden="true" />
              <span>公告</span>
            </span>
            <div className="top-ticker-viewport">
              <div
                className="top-ticker-track"
                style={{ "--ticker-duration": `${previewDuration}s` } as CSSProperties}
              >
                <span className="top-ticker-copy">{previewText}</span>
                <span className="top-ticker-copy" aria-hidden="true">{previewText}</span>
                <span className="top-ticker-copy" aria-hidden="true">{previewText}</span>
                <span className="top-ticker-copy" aria-hidden="true">{previewText}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="admin-announce-loading">正在加载当前公告配置…</div>
      ) : (
        <div className="admin-announce-form">
          <label className="admin-announce-toggle">
            <input
              type="checkbox"
              checked={enabled}
              disabled={saving}
              onChange={(e) => {
                setEnabled(e.target.checked);
                setError("");
              }}
            />
            <span className="admin-announce-switch" aria-hidden="true" />
            <span>启用顶部滚动公告</span>
          </label>

          <div className="admin-announce-field">
            <label htmlFor="admin-announce-textarea">公告内容</label>
            <textarea
              id="admin-announce-textarea"
              rows={4}
              maxLength={MAX_LEN}
              disabled={saving}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError("");
              }}
              placeholder="输入要在页面顶部滚动展示的公告内容（换行会自动整理为单行滚动）…"
            />
            <div className="admin-announce-field-foot">
              <span className="admin-announce-hint">
                {saved?.updatedAt
                  ? `上次更新：${formatExactTime(saved.updatedAt)}${saved.updatedBy?.name ? ` · ${saved.updatedBy.name}` : ""}`
                  : "当前使用默认公告，保存后将持久化到数据库"}
              </span>
              <span className="admin-announce-chars">{cleanDraft.length} / {MAX_LEN}</span>
            </div>
          </div>

          {error && <div className="admin-announce-error" role="alert">{error}</div>}

          <div className="admin-announce-actions">
            <button
              type="button"
              className="admin-btn"
              disabled={saving || !isDirty}
              onClick={handleReset}
            >
              <RotateCcw aria-hidden="true" />
              <span>还原修改</span>
            </button>
            <button
              type="button"
              className="admin-btn primary"
              disabled={saving || (enabled && !cleanDraft)}
              onClick={() => void handleSave()}
            >
              <Check aria-hidden="true" />
              <span>{saving ? "保存中…" : "保存并发布"}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
