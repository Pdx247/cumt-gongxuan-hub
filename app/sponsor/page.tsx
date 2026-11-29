"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Check, Coffee, Cpu, Download, Heart, Server, Share2, ShieldAlert, ShieldCheck, Sparkles } from "lucide-react";
import { useApp } from "../../components/app-shell";
import { sha256Hex } from "../../lib/sha256";

type SponsorTier = Readonly<{
  id: string;
  amount: string;
  label: string;
  desc: string;
  img: string;
  sha256: string;
  downloadName: string;
}>;

const TIERS: readonly SponsorTier[] = Object.freeze([
  Object.freeze({
    id: "tier-1",
    amount: "¥1.00",
    label: "请喝瓶水",
    desc: "一份心意，助力服务器续费",
    img: "/sponsor-wechat.jpg",
    sha256: "REPLACE_WITH_YOUR_QR_SHA256",
    downloadName: "cumt公选课备考平台-微信赞赏码-1元.jpg",
  }),
  Object.freeze({
    id: "tier-5",
    amount: "¥5.00",
    label: "请喝杯奶茶",
    desc: "覆盖多次 AI 题库解析费用",
    img: "/sponsor-wechat-5.jpg",
    sha256: "REPLACE_WITH_YOUR_QR_SHA256",
    downloadName: "cumt公选课备考平台-微信赞赏码-5元.jpg",
  }),
  Object.freeze({
    id: "tier-custom",
    amount: "自定义",
    label: "任意金额",
    desc: "扫码后在微信内自行输入金额",
    img: "/sponsor-wechat-custom.jpg",
    sha256: "REPLACE_WITH_YOUR_QR_SHA256",
    downloadName: "cumt公选课备考平台-微信赞赏码-自定义金额.jpg",
  }),
]);

type QrVerificationState =
  | { status: "loading"; tierId: string }
  | { status: "verified"; tierId: string; blobUrl: string }
  | { status: "tampered"; tierId: string; reason: string };

const USES = [
  {
    icon: Server,
    title: "服务器与数据库",
    desc: "维持题库、刷题进度同步与考场查询稳定在线",
  },
  {
    icon: Cpu,
    title: "AI 题库解析费用",
    desc: "覆盖上传 PDF / Word 时的 DeepSeek 智能整理成本",
  },
  {
    icon: Sparkles,
    title: "免费无广告迭代",
    desc: "持续打磨刷题、模拟考与科学背诵体验",
  },
];

export default function SponsorPage() {
  const { goBack, showToast } = useApp();
  const [tierId, setTierId] = useState<string>(TIERS[0].id);
  const activeTier = TIERS.find((item) => item.id === tierId) || TIERS[0];
  const [qrState, setQrState] = useState<QrVerificationState>({ status: "loading", tierId: TIERS[0].id });

  useEffect(() => {
    const controller = new AbortController();
    let createdBlobUrl = "";

    const verifyQr = async () => {
      try {
        const res = await fetch(activeTier.img, { signal: controller.signal, cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const digest = sha256Hex(bytes);
        if (controller.signal.aborted) return;
        if (digest !== activeTier.sha256) {
          setQrState({
            status: "tampered",
            tierId: activeTier.id,
            reason: "收款码 SHA-256 校验未通过，已拦截展示，请勿扫码并联系管理员",
          });
          return;
        }
        createdBlobUrl = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
        setQrState({ status: "verified", tierId: activeTier.id, blobUrl: createdBlobUrl });
      } catch (error) {
        if (controller.signal.aborted) return;
        setQrState({
          status: "tampered",
          tierId: activeTier.id,
          reason: error instanceof Error ? `收款码加载校验失败（${error.message}），请刷新重试` : "收款码加载校验失败，请刷新重试",
        });
      }
    };

    void verifyQr();
    return () => {
      controller.abort();
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [activeTier]);

  const isVerifiedForCurrent = qrState.status === "verified" && qrState.tierId === activeTier.id;
  const isTamperedForCurrent = qrState.status === "tampered" && qrState.tierId === activeTier.id;

  const copyUrl = () => {
    const url = `${window.location.origin}/sponsor`;
    void navigator.clipboard?.writeText(url)
      .then(() => showToast("已复制赞助页链接"))
      .catch(() => showToast(url));
  };

  return (
    <div className="sponsor-page">
      <div className="sponsor-container">
        <div className="profile-topbar">
          <button type="button" className="profile-back-btn" onClick={() => goBack("/")}>
            <ArrowLeft aria-hidden="true" />
            <span>返回</span>
          </button>
          <div className="profile-top-actions">
            <button type="button" className="profile-ghost-btn" onClick={copyUrl}>
              <Share2 aria-hidden="true" />
              <span>分享页面</span>
            </button>
          </div>
        </div>

        <section className="sponsor-card">
          <header className="sponsor-hero">
            <span className="sponsor-emblem" aria-hidden="true">
              <Heart />
            </span>
            <h1>支持 cumt公选课备考平台</h1>
            <p>
              平台由个人开发维护、免费开放且无广告。如果它帮你在期末复习省下了时间，欢迎请作者喝杯水或奶茶，每一份支持都会直接用于服务器与 AI 解析费用。
            </p>
          </header>

          <div className="sponsor-qr-stage">
            <div className="sponsor-tiers" role="radiogroup" aria-label="选择赞赏档位">
              {TIERS.map((tier) => {
                const selected = tier.id === activeTier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`sponsor-tier-btn ${selected ? "active" : ""}`}
                    onClick={() => setTierId(tier.id)}
                  >
                    <div className="sponsor-tier-head">
                      <strong>{tier.amount}</strong>
                      <span className="sponsor-tier-check" aria-hidden="true">
                        {selected && <Check />}
                      </span>
                    </div>
                    <span className="sponsor-tier-label">{tier.label}</span>
                    <small>{tier.desc}</small>
                  </button>
                );
              })}
            </div>

            <div className="sponsor-qr-frame">
              {isVerifiedForCurrent ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    key={qrState.blobUrl}
                    src={qrState.blobUrl}
                    alt={`微信支付收款码（旭 **旭，${activeTier.amount}）`}
                    className="sponsor-qr-img"
                  />
                </>
              ) : isTamperedForCurrent ? (
                <div className="sponsor-qr-alert" role="alert">
                  <ShieldAlert aria-hidden="true" />
                  <strong>收款码安全校验拦截</strong>
                  <p>{qrState.reason}</p>
                </div>
              ) : (
                <div className="sponsor-qr-loading" aria-live="polite">
                  <span>正在校验收款码完整性…</span>
                </div>
              )}
            </div>

            <div className="sponsor-qr-meta">
              <span className="sponsor-wechat-pill">
                <Coffee aria-hidden="true" />
                <span>
                  {activeTier.id === "tier-custom"
                    ? "微信扫码赞赏 · 自定义金额"
                    : `微信扫码赞赏 · 当前档位 ${activeTier.amount}`}
                </span>
              </span>
              {isVerifiedForCurrent && (
                <span className="sponsor-verified-pill">
                  <ShieldCheck aria-hidden="true" />
                  <span>SHA-256 完整性校验通过 · 核对收款人：旭（**旭）</span>
                </span>
              )}
              <p className="sponsor-qr-hint">手机端可长按图片或点击下方按钮保存收款码，在微信中扫一扫打开</p>
              {isVerifiedForCurrent && (
                <a
                  href={qrState.blobUrl}
                  download={activeTier.downloadName}
                  className="sponsor-save-btn"
                >
                  <Download aria-hidden="true" />
                  <span>
                    {activeTier.id === "tier-custom"
                      ? "保存自定义金额微信赞赏码"
                      : `保存 ${activeTier.amount} 微信赞赏码`}
                  </span>
                </a>
              )}
            </div>
          </div>

          <div className="sponsor-uses" aria-label="赞助用途">
            {USES.map(({ icon: Icon, title, desc }) => (
              <article key={title} className="sponsor-use-item">
                <span><Icon aria-hidden="true" /></span>
                <div>
                  <strong>{title}</strong>
                  <p>{desc}</p>
                </div>
              </article>
            ))}
          </div>

          <footer className="sponsor-note">
            <span>感谢每一位使用平台、上传共享题库与提出建议的同学，祝期末逢考必过！</span>
          </footer>
        </section>
      </div>
    </div>
  );
}
