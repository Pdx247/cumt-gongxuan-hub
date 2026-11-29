"use client";

import { Suspense } from "react";
import MessagesPage from "../../components/messages-page";
import { RequireAuthGate } from "../../components/app-shell";

export default function MessagesRoutePage() {
  return (
    <RequireAuthGate title="登录后查看站内消息" description="登录账号后即可接收 Issue 与评论回复通知，并与其他同学互发站内私信。">
      {() => (
        <Suspense fallback={<div className="msg-page"><div className="msg-container"><div className="msg-empty">正在加载消息中心…</div></div></div>}>
          <MessagesPage />
        </Suspense>
      )}
    </RequireAuthGate>
  );
}
