"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import { CalendarSearch, CheckCircle2, GraduationCap, Mail, ShieldCheck, X } from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import type { AppUser } from "./practice-dialog";
import type { ExamLookupResult } from "./exam-lookup";

export default function StudentVerifyDialog({
  open,
  user,
  myExams,
  onClose,
  onVerified,
  onGoExams,
  onToast,
}: {
  open: boolean;
  user: AppUser | null;
  myExams: ExamLookupResult | null;
  onClose: () => void;
  onVerified: (nextUser: AppUser, examData: ExamLookupResult | null) => void;
  onGoExams: () => void;
  onToast: (msg: string) => void;
}) {
  const [studentId, setStudentId] = useState("");
  const [cumtEmail, setCumtEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleClose = () => {
    if (sending || submitting) return;
    setError("");
    setNotice("");
    onClose();
  };

  const handleStudentIdChange = (raw: string) => {
    const cleaned = raw.replace(/\s+/g, "");
    setStudentId(cleaned);
    setError("");
    if (!emailTouched) {
      setCumtEmail(cleaned ? `${cleaned}@cumt.edu.cn` : "");
    }
  };

  const cleanSid = studentId.normalize("NFKC").trim();
  const cleanEmail = cumtEmail.trim().toLowerCase();
  const emailValid = cleanEmail.endsWith("@cumt.edu.cn") && /^[^\s@]+@cumt\.edu\.cn$/.test(cleanEmail);

  const sendCode = async () => {
    if (sending || cooldown > 0) return;
    if (!/^[0-9A-Za-z]{4,20}$/.test(cleanSid)) {
      setError("请输入正确的学号（4 至 20 位字母或数字）");
      return;
    }
    if (!emailValid) {
      setError("请填写有效的 @cumt.edu.cn 校园邮箱");
      return;
    }
    setSending(true);
    setError("");
    setNotice("");
    try {
      const res = await authenticatedFetch("/api/ai/auth/student-verify/send-code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ studentId: cleanSid, cumtEmail: cleanEmail }),
      });
      const data = await res.json().catch(() => ({})) as { message?: string; error?: string; retryAfter?: number };
      if (!res.ok) {
        if (typeof data.retryAfter === "number" && data.retryAfter > 0) {
          setCooldown(Math.ceil(data.retryAfter));
        }
        throw new Error(data.error || "发送验证码失败，请稍后重试");
      }
      setCooldown(typeof data.retryAfter === "number" && data.retryAfter > 0 ? Math.ceil(data.retryAfter) : 60);
      setNotice(data.message || `验证码已发送至 ${cleanEmail}，请查收校园邮箱`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送验证码失败");
    } finally {
      setSending(false);
    }
  };

  const confirmVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!/^[0-9A-Za-z]{4,20}$/.test(cleanSid)) {
      setError("请输入正确的学号");
      return;
    }
    if (!emailValid) {
      setError("请填写有效的 @cumt.edu.cn 校园邮箱");
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError("请输入 6 位数字邮箱验证码");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await authenticatedFetch("/api/ai/auth/student-verify/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          studentId: cleanSid,
          cumtEmail: cleanEmail,
          code: code.trim(),
        }),
      });
      const data = await res.json().catch(() => ({})) as {
        user?: AppUser;
        examData?: ExamLookupResult | null;
        error?: string;
      };
      if (!res.ok || !data.user) {
        throw new Error(data.error || "实名认证失败，请检查验证码");
      }
      onVerified(data.user, data.examData || null);
      const examCount = data.examData?.exams?.length || 0;
      onToast(
        examCount > 0
          ? `学号认证成功！已为您自动置顶 ${examCount} 门考试对应题库`
          : "CUMT 学号实名认证成功！",
      );
      setCode("");
      setNotice("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "实名认证失败");
    } finally {
      setSubmitting(false);
    }
  };

  const verified = user?.studentVerification || null;

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      fullWidth
      maxWidth="xs"
      slotProps={{ paper: { className: "soft-dialog student-verify-dialog" } }}
    >
      <DialogTitle>
        <div className="dialog-heading">
          <span className="dialog-icon sv-icon">
            <GraduationCap />
          </span>
          <div>
            <strong>CUMT 学号实名认证</strong>
            <small>自愿认证 · 首页自动置顶你的考试题库</small>
          </div>
          <button type="button" aria-label="关闭" onClick={handleClose}><X /></button>
        </div>
      </DialogTitle>

      <DialogContent>
        {verified ? (
          <div className="sv-verified-box">
            <div className="sv-verified-banner">
              <CheckCircle2 aria-hidden="true" />
              <div>
                <strong>已完成矿大学号实名认证</strong>
                <span>一个学号仅绑定当前账号，首页已自动置顶您的考试</span>
              </div>
            </div>
            <dl className="sv-info-list">
              <div>
                <dt>绑定学号</dt>
                <dd>{verified.studentId}</dd>
              </div>
              <div>
                <dt>认证邮箱</dt>
                <dd>{verified.cumtEmail}</dd>
              </div>
              {myExams && (
                <div>
                  <dt>本学期考场</dt>
                  <dd>已识别 {myExams.exams.length} 门考试</dd>
                </div>
              )}
            </dl>
            <div className="sv-verified-actions">
              <button
                type="button"
                className="sv-primary-btn"
                onClick={() => {
                  handleClose();
                  onGoExams();
                }}
              >
                <CalendarSearch aria-hidden="true" />
                <span>查看我的考场安排</span>
              </button>
            </div>
          </div>
        ) : (
          <form className="sv-form" onSubmit={(e) => void confirmVerify(e)}>
            <p className="sv-intro">
              <ShieldCheck aria-hidden="true" />
              <span>
                自愿认证不强求。每个学号仅可绑定 <b>1 个账号</b>，需使用 <code>@cumt.edu.cn</code> 校园邮箱二次验证；认证后首页将自动置顶您可查到的考试题库并标记为「您的考试」。
              </span>
            </p>

            <label className="sv-field">
              <span>学号</span>
              <input
                type="text"
                maxLength={20}
                autoComplete="off"
                disabled={submitting}
                value={studentId}
                onChange={(e) => handleStudentIdChange(e.target.value)}
                placeholder="例如：08223123"
              />
            </label>

            <label className="sv-field">
              <span>CUMT 校园邮箱（必须以 @cumt.edu.cn 结尾）</span>
              <div className="sv-email-input">
                <Mail aria-hidden="true" />
                <input
                  type="email"
                  autoComplete="email"
                  disabled={submitting}
                  value={cumtEmail}
                  onChange={(e) => {
                    setEmailTouched(true);
                    setCumtEmail(e.target.value);
                    setError("");
                  }}
                  placeholder="学号@cumt.edu.cn"
                />
              </div>
            </label>

            <div className="sv-field">
              <span>邮箱验证码</span>
              <div className="sv-code-row">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  disabled={submitting}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                    setError("");
                  }}
                  placeholder="输入 6 位验证码"
                />
                <button
                  type="button"
                  className="sv-send-btn"
                  disabled={sending || cooldown > 0 || !cleanSid || !emailValid}
                  onClick={() => void sendCode()}
                >
                  {sending ? "发送中…" : cooldown > 0 ? `${cooldown}s 后重发` : "发送验证码"}
                </button>
              </div>
            </div>

            {notice && <p className="sv-notice" role="status">{notice}</p>}
            {error && <p className="auth-error" role="alert">{error}</p>}

            <button
              type="submit"
              className="sv-primary-btn"
              disabled={submitting || !cleanSid || !emailValid || code.trim().length !== 6}
            >
              <GraduationCap aria-hidden="true" />
              <span>{submitting ? "正在认证…" : "完成实名认证"}</span>
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
