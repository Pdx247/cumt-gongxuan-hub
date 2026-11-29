"use client";

import SavedQuestions from "../../components/saved-questions";
import { RequireAuthGate, useApp } from "../../components/app-shell";

export default function FavoritesPage() {
  const { study, openAccount, goBack, startPractice, startMemorize } = useApp();

  return (
    <RequireAuthGate title="登录后查看收藏夹" description="登录账号后即可查看和复习你收藏的题目。">
      {(user) => (
        <SavedQuestions
          key={`favorites:${user.id}`}
          kind="favorites"
          ids={study.favorites}
          user={user}
          onLogin={openAccount}
          onBack={() => goBack("/")}
          onPractice={(course, mode, questionIds) => startPractice(course, mode, {
            id: `favorites-${course.slug}-${Date.now()}`,
            name: "收藏专练",
            color: "amber",
            questionIds,
          })}
          onMemorize={(course, questionIds) => startMemorize(course, {
            id: `favorites-${course.slug}`,
            name: "收藏背诵",
            color: "amber",
            questionIds,
          })}
        />
      )}
    </RequireAuthGate>
  );
}
