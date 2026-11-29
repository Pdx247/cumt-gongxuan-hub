"use client";

import { useParams } from "next/navigation";
import ProfilePage from "../../../components/profile-page";
import { RequireAuthGate, useApp } from "../../../components/app-shell";

export default function UserProfileRoutePage() {
  const params = useParams<{ userId: string }>();
  const rawUserId = typeof params?.userId === "string" ? params.userId : "";
  let userId = rawUserId;
  try { userId = decodeURIComponent(rawUserId); } catch { userId = rawUserId; }

  const {
    courses,
    serverProgress,
    profileRefreshToken,
    goBack,
    openOwnProfile,
    openMessages,
    openAccount,
    openUpload,
    openBank,
    handleBankRenamed,
    handleBankDeleted,
    logoutFromProfile,
    showToast,
    hangerEligible,
    hangerActive,
    toggleHangerMode,
  } = useApp();

  return (
    <RequireAuthGate title="登录后查看用户主页" description="登录账号后即可浏览该同学贡献的题库与刷题热力图。">
      {(user) => (
        <ProfilePage
          key={userId || user.id}
          user={user}
          targetUser={userId ? { id: userId } : null}
          courses={courses}
          serverProgress={serverProgress}
          refreshToken={profileRefreshToken}
          onBack={() => goBack("/")}
          onViewSelf={openOwnProfile}
          onSendMessage={(target) => openMessages({ tab: "dm", peerId: target.id })}
          onEditProfile={openAccount}
          onOpenUpload={() => openUpload()}
          onOpenCourse={openBank}
          onBankRenamed={handleBankRenamed}
          onBankDeleted={handleBankDeleted}
          onLogout={logoutFromProfile}
          onToast={showToast}
          hangerEligible={hangerEligible}
          hangerActive={hangerActive}
          onToggleHanger={toggleHangerMode}
        />
      )}
    </RequireAuthGate>
  );
}
