"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function RedBlackRedirectRoute() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/");
  }, [router]);
  return (
    <div style={{ padding: "48px 16px", textAlign: "center", color: "#64748b", fontSize: 14 }}>
      红黑榜已移至各课程详情页的评论区，正在返回公开题库…
    </div>
  );
}
