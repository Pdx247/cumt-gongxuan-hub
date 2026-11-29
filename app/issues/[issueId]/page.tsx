"use client";

import { useParams } from "next/navigation";
import IssueDetailPage from "../../../components/issue-detail-page";

export default function IssueDetailRoutePage() {
  const params = useParams<{ issueId: string }>();
  const raw = typeof params?.issueId === "string" ? params.issueId : "";
  let issueId = raw;
  try { issueId = decodeURIComponent(raw); } catch { issueId = raw; }
  return <IssueDetailPage issueId={issueId} />;
}
