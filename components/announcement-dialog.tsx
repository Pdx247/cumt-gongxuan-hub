"use client";

import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import { ArrowRight, CircleDot, Heart, Megaphone, ShieldCheck, Upload, X } from "lucide-react";

export const ANNOUNCEMENT_VERSION = "2026-11-27-v1";
export const ANNOUNCEMENT_STORAGE_KEY = "zhixuan-announcement-seen";
export const ANNOUNCEMENT_SESSION_KEY = "zhixuan-announcement-session-seen";

export default function AnnouncementDialog({
  open,
  onDismissForever,
  onDismissSession,
  onGoIssues,
  onGoSponsor,
  onOpenUpload,
}: {
  open: boolean;
  onDismissForever: () => void;
  onDismissSession: () => void;
  onGoIssues: () => void;
  onGoSponsor: () => void;
  onOpenUpload: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onDismissSession}
      maxWidth="sm"
      fullWidth
      slotProps={{ paper: { className: "soft-dialog announce-dialog" } }}
    >
      <DialogTitle>
        <div className="dialog-heading">
          <span className="dialog-icon announce-icon"><Megaphone /></span>
          <div>
            <strong>欢迎来到 cumt 公选课备考平台</strong>
            <small>公益共享题库 · 使用说明与社区规范</small>
          </div>
          <button type="button" aria-label="关闭公告" onClick={onDismissSession}>
            <X />
          </button>
        </div>
      </DialogTitle>

      <DialogContent>
        <div className="announce-body">
          <section className="announce-block">
            <h3>
              <Upload aria-hidden="true" />
              <span>上传题库说明</span>
            </h3>
            <ul>
              <li>
                <strong>先搜后传，同名请合并</strong>：若平台已有同门课程，请选择「合并到已有题库」，系统会自动去重、补全缺失答案并记录更新。
              </li>
              <li>
                <strong>推荐 JSON 导入</strong>：点击上传弹窗内的提示词，让 AI 先整理为标准 JSON 再导入，速度最快、准确率最高；也支持直接上传 DOCX / PDF 自动解析。
              </li>
              <li>
                <strong>题库命名简洁</strong>：直接使用课程全称（如「园林艺术概论」），无需附加年份或「期末/网课/题库」等后缀。
              </li>
            </ul>
          </section>

          <section className="announce-block">
            <h3>
              <ShieldCheck aria-hidden="true" />
              <span>社区维护规范</span>
            </h3>
            <ul>
              <li>
                请勿上传空白、乱码、广告或与课程无关的文件；恶意刷屏或破坏公共题库将被限制登录。
              </li>
              <li>
                刷题遇到错题、答案争议或重复题，欢迎前往 <strong>Issue 区</strong> 反馈，管理员处理或回复后会自动发邮件通知你。
              </li>
              <li>
                上传新题库、合并补充与日常刷题均会计入个人贡献等级（<code>Lv.1 – Lv.6</code>）。
              </li>
            </ul>
          </section>

          <div className="announce-shortcuts" aria-label="快捷入口">
            <button type="button" className="announce-shortcut issue" onClick={onGoIssues}>
              <span className="announce-shortcut-icon"><CircleDot aria-hidden="true" /></span>
              <span className="announce-shortcut-copy">
                <strong>Issue 反馈区</strong>
                <small>错题勘误 · 功能建议</small>
              </span>
              <ArrowRight className="announce-shortcut-arrow" aria-hidden="true" />
            </button>

            <button type="button" className="announce-shortcut sponsor" onClick={onGoSponsor}>
              <span className="announce-shortcut-icon"><Heart aria-hidden="true" /></span>
              <span className="announce-shortcut-copy">
                <strong>赞助支持</strong>
                <small>1 元 / 5 元公益续费</small>
              </span>
              <ArrowRight className="announce-shortcut-arrow" aria-hidden="true" />
            </button>
          </div>

          <div className="announce-footer">
            <button type="button" className="announce-upload-link" onClick={onOpenUpload}>
              <Upload aria-hidden="true" />
              <span>去上传题库</span>
            </button>
            <div className="announce-footer-actions">
              <button type="button" className="announce-btn-ghost" onClick={onDismissSession}>
                稍后再看
              </button>
              <button type="button" className="announce-btn-primary" onClick={onDismissForever}>
                我知道了
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
