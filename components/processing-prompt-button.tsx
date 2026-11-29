"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import { Check, Copy, X } from "lucide-react";
import { QUESTION_PROCESSING_PROMPT } from "../lib/question-bank-format";

async function copyPrompt(host: Element) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(QUESTION_PROCESSING_PROMPT);
      return true;
    }
  } catch { /* HTTP pages can use the selection-based fallback below. */ }
  const previousFocus = document.activeElement;
  const textarea = document.createElement("textarea");
  textarea.value = QUESTION_PROCESSING_PROMPT;
  textarea.readOnly = true;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.top = "0";
  host.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);
  try { return document.execCommand("copy"); }
  catch { return false; }
  finally { textarea.remove(); if (previousFocus instanceof HTMLElement) previousFocus.focus(); }
}

export default function ProcessingPromptButton() {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    if (await copyPrompt(button.current?.closest('[role="dialog"]') || document.body)) {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 3000);
    } else setManual(true);
  };
  return <>
    <button ref={button} className={`prompt-copy-button ${copied ? "copied" : ""}`} onClick={() => void copy()}>{copied ? <Check /> : <Copy />}<span aria-live="polite">{copied ? "已复制处理提示词" : "复制处理提示词"}</span></button>
    <Dialog open={manual} onClose={() => setManual(false)} fullWidth maxWidth="md" slotProps={{ paper: { className: "soft-dialog" } }}>
      <DialogTitle><div className="dialog-heading"><span className="dialog-icon"><Copy /></span><div><strong>处理提示词</strong><small>浏览器未能自动复制，请选中下方文字复制</small></div><button aria-label="关闭处理提示词" onClick={() => setManual(false)}><X /></button></div></DialogTitle>
      <DialogContent><textarea className="prompt-manual" aria-label="完整处理提示词" readOnly value={QUESTION_PROCESSING_PROMPT} onFocus={(event) => event.target.select()} rows={16} /></DialogContent>
    </Dialog>
  </>;
}
