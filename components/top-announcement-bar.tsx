"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Megaphone, Pencil, X } from "lucide-react";
import { subscribeLiveEvent, subscribeRevalidate } from "../lib/live-events";

export type SiteAnnouncement = {
  enabled: boolean;
  text: string;
  updatedAt: string;
  updatedBy: { id: string; name: string } | null;
};

export const SITE_ANNOUNCEMENT_UPDATED_EVENT = "zhixuan-site-announcement-updated";
const DISMISS_SESSION_KEY = "zhixuan-top-ticker-dismissed";

export function dispatchSiteAnnouncementUpdated(announcement: SiteAnnouncement) {
  window.dispatchEvent(new CustomEvent<SiteAnnouncement>(SITE_ANNOUNCEMENT_UPDATED_EVENT, { detail: announcement }));
}

function dismissSignature(item: SiteAnnouncement): string {
  return `${item.updatedAt || "default"}::${item.text}`;
}

export default function TopAnnouncementBar({
  isAdmin,
  onEdit,
}: {
  isAdmin?: boolean;
  onEdit?: () => void;
}) {
  const [item, setItem] = useState<SiteAnnouncement | null>(null);
  const [dismissedSig, setDismissedSig] = useState("");

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DISMISS_SESSION_KEY);
      if (saved) queueMicrotask(() => setDismissedSig(saved));
    } catch { /* ignore */ }

    const controller = new AbortController();
    const fetchLatest = () => {
      void fetch("/api/ai/announcement", { cache: "no-store", signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<{ announcement?: SiteAnnouncement }>) : null))
        .then((data) => {
          if (!controller.signal.aborted && data?.announcement) {
            setItem(data.announcement);
          }
        })
        .catch(() => undefined);
    };
    fetchLatest();

    const applyUpdate = (detail: SiteAnnouncement) => {
      setItem(detail);
      setDismissedSig("");
      try { sessionStorage.removeItem(DISMISS_SESSION_KEY); } catch { /* ignore */ }
    };

    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<SiteAnnouncement>).detail;
      if (detail) applyUpdate(detail);
    };
    const unsubLive = subscribeLiveEvent<{ announcement?: SiteAnnouncement }>("announcement", (payload) => {
      if (payload?.announcement) applyUpdate(payload.announcement);
    });
    const unsubReval = subscribeRevalidate(fetchLatest);
    window.addEventListener(SITE_ANNOUNCEMENT_UPDATED_EVENT, onUpdated);
    return () => {
      controller.abort();
      unsubLive();
      unsubReval();
      window.removeEventListener(SITE_ANNOUNCEMENT_UPDATED_EVENT, onUpdated);
    };
  }, []);

  if (!item || !item.enabled) return null;
  const text = item.text.trim();
  if (!text) return null;

  const sig = dismissSignature(item);
  if (dismissedSig === sig) return null;

  const durationSec = Math.max(26, Math.min(72, Math.round(text.length * 0.65)));

  const handleDismiss = () => {
    setDismissedSig(sig);
    try { sessionStorage.setItem(DISMISS_SESSION_KEY, sig); } catch { /* ignore */ }
  };

  return (
    <div className="top-ticker" role="region" aria-label="全站滚动公告">
      <div className="top-ticker-inner">
        <span className="top-ticker-badge">
          <Megaphone aria-hidden="true" />
          <span>公告</span>
        </span>
        <div className="top-ticker-viewport" title={text}>
          <div
            className="top-ticker-track"
            style={{ "--ticker-duration": `${durationSec}s` } as CSSProperties}
          >
            <span className="top-ticker-copy">{text}</span>
            <span className="top-ticker-copy" aria-hidden="true">{text}</span>
            <span className="top-ticker-copy" aria-hidden="true">{text}</span>
            <span className="top-ticker-copy" aria-hidden="true">{text}</span>
          </div>
        </div>
        <div className="top-ticker-actions">
          {isAdmin && onEdit && (
            <button
              type="button"
              className="top-ticker-edit"
              title="编辑顶部滚动公告"
              onClick={onEdit}
            >
              <Pencil aria-hidden="true" />
              <span>编辑</span>
            </button>
          )}
          <button
            type="button"
            className="top-ticker-close"
            aria-label="本次访问收起公告"
            title="收起公告"
            onClick={handleDismiss}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
