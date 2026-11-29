"use client";

import type { CSSProperties } from "react";
import { Check, Palette, Sparkles } from "lucide-react";
import { ADMIN_SKINS, type AdminSkinId } from "../lib/admin-skins";

export default function AdminSkinsPanel({
  activeSkin,
  onSelectSkin,
}: {
  activeSkin: AdminSkinId;
  onSelectSkin: (skin: AdminSkinId) => void;
}) {
  return (
    <section className="admin-skins-section" aria-label="管理员外观皮肤设置">
      <div className="admin-skins-intro">
        <div>
          <h2>外观皮肤</h2>
          <p>仅对管理员开放选择 · 保留纯白阅读主体，切换配色与白底液态玻璃效果并自动跨设备同步</p>
        </div>
        <span className="admin-badge-pill">
          <Palette aria-hidden="true" />
          <span>管理员专属</span>
        </span>
      </div>

      <div className="admin-skins-grid">
        {ADMIN_SKINS.map((skin) => {
          const isActive = activeSkin === skin.id;
          return (
            <button
              key={skin.id}
              type="button"
              className={`admin-skin-card ${isActive ? "active" : ""}`}
              style={{ "--card-accent": skin.accent } as CSSProperties}
              aria-pressed={isActive}
              onClick={() => onSelectSkin(skin.id)}
            >
              <div className="admin-skin-preview">
                {skin.glass && (
                  <>
                    <span className="admin-skin-preview-orb a" style={{ background: skin.orbA }} />
                    <span className="admin-skin-preview-orb b" style={{ background: skin.orbB }} />
                  </>
                )}
                <div className="admin-skin-mock-bar">
                  <i style={{ background: skin.accent }} />
                  <b style={{ background: skin.softBg, border: `1px solid ${skin.accent}44` }} />
                </div>
                <div className="admin-skin-mock-card">
                  <div className="admin-skin-mock-lines">
                    <span />
                    <span />
                  </div>
                  <span
                    className="admin-skin-mock-pill"
                    style={{ background: `linear-gradient(135deg, ${skin.accent}, ${skin.accentDeep})` }}
                  >
                    {skin.glass ? "玻璃" : "纯白"}
                  </span>
                </div>
              </div>

              <div className="admin-skin-body">
                <div className="admin-skin-head">
                  <strong>{skin.name}</strong>
                  {isActive && (
                    <span className="admin-skin-active-tag" style={{ background: skin.accent }}>
                      <Check aria-hidden="true" />使用中
                    </span>
                  )}
                </div>
                <span
                  className="admin-skin-badge"
                  style={{ color: skin.accentDeep, background: skin.softBg }}
                >
                  {skin.glass && <Sparkles aria-hidden="true" style={{ width: 11, height: 11, marginRight: 3, verticalAlign: "-1px" }} />}
                  {skin.badge}
                </span>
                <p>{skin.description}</p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
