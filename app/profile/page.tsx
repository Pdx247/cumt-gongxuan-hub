"use client";

import ProfilePage from "../../components/profile-page";
import { RequireAuthGate, useApp } from "../../components/app-shell";

export default function OwnProfileRoutePage() {
  const {
    courses,
    serverProgress,
    profileRefreshToken,
    goBack,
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
    openAdmin,
  } = useApp();

  return (
    <RequireAuthGate title="登录后查看个人主页" description="登录账号后即可管理上传的题库并查看刷题热力图。">
      {(user) => (
        <ProfilePage
          key={user.id}
          user={user}
          courses={courses}
          serverProgress={serverProgress}
          refreshToken={profileRefreshToken}
          onBack={() => goBack("/")}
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
          onOpenAdmin={user.isAdmin ? () => openAdmin() : undefined}
        />
      )}
    </RequireAuthGate>
  );
}
