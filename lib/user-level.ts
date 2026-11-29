export type UserLevelNumber = 1 | 2 | 3 | 4 | 5 | 6;

export type UserLevelInfo = {
  level: UserLevelNumber;
  title: string;
  xp: number;
  minXp: number;
  nextLevelXp: number | null;
  uploads: number;
  merges: number;
  practiced: number;
};

export const USER_LEVEL_TIERS: readonly { level: UserLevelNumber; minXp: number; title: string }[] = [
  { level: 1, minXp: 0, title: "初来乍到" },
  { level: 2, minXp: 50, title: "勤学备考" },
  { level: 3, minXp: 150, title: "题库贡献者" },
  { level: 4, minXp: 300, title: "共建骨干" },
  { level: 5, minXp: 500, title: "核心共建者" },
  { level: 6, minXp: 900, title: "题库宗师" },
];

export const UPLOAD_XP_WEIGHT = 120;
export const MERGE_XP_WEIGHT = 90;
export const PRACTICE_QUESTIONS_PER_XP = 10;

export function computeUserLevel({
  uploads = 0,
  merges = 0,
  practiced = 0,
}: {
  uploads?: number;
  merges?: number;
  practiced?: number;
} = {}): UserLevelInfo {
  const safeUploads = Math.max(0, Math.floor(Number(uploads) || 0));
  const safeMerges = Math.max(0, Math.floor(Number(merges) || 0));
  const safePracticed = Math.max(0, Math.floor(Number(practiced) || 0));
  const xp = safeUploads * UPLOAD_XP_WEIGHT + safeMerges * MERGE_XP_WEIGHT + Math.floor(safePracticed / PRACTICE_QUESTIONS_PER_XP);

  let current = USER_LEVEL_TIERS[0];
  let next: (typeof USER_LEVEL_TIERS)[number] | null = USER_LEVEL_TIERS[1];
  for (let i = 0; i < USER_LEVEL_TIERS.length; i += 1) {
    if (xp >= USER_LEVEL_TIERS[i].minXp) {
      current = USER_LEVEL_TIERS[i];
      next = USER_LEVEL_TIERS[i + 1] || null;
    }
  }

  return {
    level: current.level,
    title: current.title,
    xp,
    minXp: current.minXp,
    nextLevelXp: next ? next.minXp : null,
    uploads: safeUploads,
    merges: safeMerges,
    practiced: safePracticed,
  };
}

export function levelProgressPercent(info: UserLevelInfo): number {
  if (info.nextLevelXp === null) return 100;
  const span = Math.max(1, info.nextLevelXp - info.minXp);
  const gained = Math.max(0, info.xp - info.minXp);
  return Math.min(100, Math.max(4, Math.round((gained / span) * 100)));
}
