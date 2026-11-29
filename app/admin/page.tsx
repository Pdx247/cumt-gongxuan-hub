"use client";

import { ShieldAlert } from "lucide-react";
import AdminConsole from "../../components/admin-console";
import { RequireAuthGate, useApp } from "../../components/app-shell";

export default function AdminRoutePage() {
  const { goLibrary } = useApp();

  return (
    <RequireAuthGate title="管理员后台" description="请使用管理员账号登录后进入后台管理题库与题目。">
      {(user) => {
        if (!user.isAdmin) {
          return (
            <div className="auth-gate-page">
              <div className="auth-gate-card">
                <span className="auth-gate-icon"><ShieldAlert aria-hidden="true" /></span>
                <h1>无管理员权限</h1>
                <p>当前账号没有访问题库管理后台的权限。</p>
                <div className="auth-gate-actions">
                  <button type="button" className="auth-gate-primary" onClick={goLibrary}>
                    返回公开题库
                  </button>
                </div>
              </div>
            </div>
          );
        }
        return <AdminConsole />;
      }}
    </RequireAuthGate>
  );
}
