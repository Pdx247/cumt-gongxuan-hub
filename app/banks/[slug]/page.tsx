"use client";

import { useParams } from "next/navigation";
import { ArrowLeft, Folder } from "lucide-react";
import BankDetailView from "../../../components/bank-detail-view";
import { RequireAuthGate, useApp } from "../../../components/app-shell";

export default function BankDetailRoutePage() {
  const params = useParams<{ slug: string }>();
  const rawSlug = typeof params?.slug === "string" ? params.slug : "";
  let slug = rawSlug;
  try { slug = decodeURIComponent(rawSlug); } catch { slug = rawSlug; }

  const {
    courses,
    coursesLoaded,
    study,
    serverProgress,
    profileRefreshToken,
    goBack,
    goLibrary,
    startPractice,
    startUnpracticed,
    showRanking,
    showCategories,
    startMemorize,
    startBrowse,
    openUpload,
    openUserProfile,
    openAdmin,
    showToast,
  } = useApp();

  const course = courses.find((item) => item.slug === slug) || null;

  return (
    <RequireAuthGate title="登录后查看题库详情" description="登录账号后即可开始练习、查看合并历史与下载原文件。">
      {(user) => {
        if (!coursesLoaded) {
          return (
            <div className="auth-gate-page">
              <div className="auth-gate-card" role="status">
                <span className="auth-gate-icon"><Folder aria-hidden="true" /></span>
                <h1>正在加载题库…</h1>
                <p>请稍候片刻</p>
              </div>
            </div>
          );
        }

        if (!course) {
          return (
            <div className="auth-gate-page">
              <div className="auth-gate-card">
                <span className="auth-gate-icon"><Folder aria-hidden="true" /></span>
                <h1>未找到该题库</h1>
                <p>题库可能已被删除或链接有误。</p>
                <div className="auth-gate-actions">
                  <button type="button" className="auth-gate-primary" onClick={goLibrary}>
                    <ArrowLeft aria-hidden="true" />
                    <span>返回公开题库</span>
                  </button>
                </div>
              </div>
            </div>
          );
        }

        return (
          <BankDetailView
            course={course}
            study={study}
            serverProgress={serverProgress}
            refreshToken={profileRefreshToken}
            onBack={() => goBack("/")}
            onStart={startPractice}
            onPracticeUnpracticed={startUnpracticed}
            onRanking={showRanking}
            onCategories={showCategories}
            onMemorize={(target) => startMemorize(target)}
            onBrowse={(target) => startBrowse(target)}
            onMergeInto={(target) => openUpload("", target.slug)}
            onViewUser={openUserProfile}
            onToast={showToast}
            onAdminEdit={user.isAdmin ? () => openAdmin(course.slug) : undefined}
          />
        );
      }}
    </RequireAuthGate>
  );
}
