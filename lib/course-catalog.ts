import rawCatalog from "./course-catalog-data.json";
import { scoreCourseMatch } from "./course-match";

export type CourseCatalogMode = "网络班" | "联盟网络班" | "线下课";

export type CourseCatalogSection = {
  className: string;
  teacher: string;
  capacity: number;
  location: string;
  schedule: string;
};

export type CourseCatalogInfo = {
  code: string;
  name: string;
  credits: number;
  category: string;
  college: string;
  mode: CourseCatalogMode;
  totalCapacity: number;
  teachers: string[];
  sections: CourseCatalogSection[];
};

export const COURSE_CATALOG = rawCatalog as CourseCatalogInfo[];

export const CATEGORY_TONE_MAP: Record<string, string> = {
  "思维创新与管理沟通-管理沟通": "indigo",
  "思维创新与管理沟通-思维创新": "violet",
  "能源资源与人类文明": "emerald",
  "艺术体验与审美鉴赏": "rose",
  "创新教育与职业发展": "amber",
  "科学精神与生命关怀": "sky",
  "社会认知与哲学审视": "teal",
  "中华文化与世界文明": "orange",
  "“四史”课程": "red",
  "安全教育类": "slate",
};

export function getCategoryTone(category: string): string {
  return CATEGORY_TONE_MAP[category] || "blue";
}

export function formatShortCategory(category: string): string {
  return category
    .replace("思维创新与管理沟通-管理沟通", "管理沟通")
    .replace("思维创新与管理沟通-思维创新", "思维创新");
}

const matchCache = new Map<string, CourseCatalogInfo | null>();

export function matchBankCourseInfo(bankCourse: string): CourseCatalogInfo | null {
  const key = String(bankCourse || "").trim();
  if (!key) return null;
  if (matchCache.has(key)) return matchCache.get(key) ?? null;

  let best: CourseCatalogInfo | null = null;
  let bestScore = 0;

  for (const entry of COURSE_CATALOG) {
    const score = scoreCourseMatch(entry.name, key);
    if (score <= 0) continue;
    if (
      score > bestScore ||
      (score === bestScore && best && best.mode === "线下课" && entry.mode !== "线下课")
    ) {
      bestScore = score;
      best = entry;
    }
  }

  matchCache.set(key, best);
  return best;
}

export function courseInfoSearchText(info: CourseCatalogInfo | null): string {
  if (!info) return "";
  const parts = [
    info.code,
    info.name,
    info.category,
    formatShortCategory(info.category),
    info.college,
    info.mode,
    `${info.credits}学分`,
    ...info.teachers,
    ...info.sections.map((s) => `${s.className} ${s.location} ${s.schedule}`),
  ];
  return parts.join(" ").toLowerCase();
}
