"use client";

import SavedQuestions from "../../components/saved-questions";
import { RequireAuthGate, useApp } from "../../components/app-shell";

export default function MistakesPage() {
  const { study, openAccount, goBack, startPractice, startMemorize } = useApp();

  return (
    <RequireAuthGate title="登录后查看错题集" description="登录账号后即可查看和攻克你的历史错题。">
      {(user) => (
        <SavedQuestions
          key={`mistakes:${user.id}`}
          kind="mistakes"
          ids={study.mistakes}
          user={user}
          onLogin={openAccount}
          onBack={() => goBack("/")}
          onPractice={(course, mode, questionIds) => startPractice(course, mode, {
            id: `mistakes-${course.slug}-${Date.now()}`,
            name: "错题专练",
            color: "rose",
            questionIds,
          })}
          onMemorize={(course, questionIds) => startMemorize(course, {
            id: `mistakes-${course.slug}`,
            name: "错题背诵",
            color: "rose",
            questionIds,
          })}
        />
      )}
    </RequireAuthGate>
  );
}
