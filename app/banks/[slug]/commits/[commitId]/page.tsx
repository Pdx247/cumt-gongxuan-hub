"use client";

import { useParams } from "next/navigation";
import CommitDiffPage from "../../../../../components/commit-diff-page";
import { RequireAuthGate } from "../../../../../components/app-shell";

export default function BankCommitDiffRoutePage() {
  const params = useParams<{ slug: string; commitId: string }>();
  const rawSlug = typeof params?.slug === "string" ? params.slug : "";
  const rawCommitId = typeof params?.commitId === "string" ? params.commitId : "";
  let slug = rawSlug;
  let commitId = rawCommitId;
  try { slug = decodeURIComponent(rawSlug); } catch { slug = rawSlug; }
  try { commitId = decodeURIComponent(rawCommitId); } catch { commitId = rawCommitId; }

  return (
    <RequireAuthGate
      title="登录后查看题库变更 Diff"
      description="登录账号后即可查看本次题库更新、合并与查重的详细变更对比。"
    >
      {() => <CommitDiffPage slug={slug} commitId={commitId} />}
    </RequireAuthGate>
  );
}
