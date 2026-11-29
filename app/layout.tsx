import { Suspense } from "react";
import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";
import "./practice-nav.css";
import "./saved-questions.css";
import "./leaderboard.css";
import "./memorization.css";
import "./browse.css";
import "./exam-lookup.css";
import "./categories.css";
import "./mock-exam.css";
import "./profile.css";
import "./merge-diff.css";
import "./commit-diff.css";
import "./hanger-mode.css";
import "./admin.css";
import "./sponsor.css";
import "./issues.css";
import "./user-level.css";
import "./announcement.css";
import "./messages.css";
import "./red-black.css";
import "./reddit-comments.css";
import "./admin-skins.css";
import "./deepseek-chan.css";
import AppShell from "../components/app-shell";

export const metadata: Metadata = {
  title: "cumt公选课备考平台",
  description: "公开题库、模拟考试与题目讨论，助力公选课备考。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">
        <Suspense fallback={null}>
          <AppShell>{children}</AppShell>
        </Suspense>
      </body>
    </html>
  );
}
