export type MatchableBank = {
  slug: string;
  course: string;
  questionCount?: number;
  generatedAt?: string;
};

export type CourseBankMatch<T extends MatchableBank = MatchableBank> = {
  bank: T;
  score: number;
  exact: boolean;
};

const PART_MARKER_RE = /[（(]\s*(上|下|中|一|二|三|四|1|2|3|4|i|ii|iii)\s*[）)]/i;
const NON_PART_PAREN_RE = /[（(](?!\s*(?:上|下|中|一|二|三|四|1|2|3|4|i|ii|iii)\s*[）)])[^（()）]{1,40}[）)]/gi;
const BRACKET_NOISE_RE = /【[^】]*】|\[[^\]]*\]/g;
const NOISE_PREFIX_RE = /(?:超星尔雅学习通|超星学习通|超星尔雅|学习通|尔雅网课|尔雅选修课|尔雅|智慧树|网课|公选课|选修课)/g;
const FILE_EXT_RE = /\.(?:json|docx|pdf|txt)$/i;
const NOISE_SUFFIX_RE = /(?:[_\-\s]*(?:章节测验题库|章节测试答案|章节测验答案|章节测验|章节测试|课后习题整理|课后习题|单元测试\d*|期末考试|网站题库|真题及答案|答案补全版|作业合并版|作业题|复习题库|复习资料|题库|答案|习题|整理|合并版|完整版|补全版))+$/;
const PUNCT_RE = /[\s《》「」『』“”"'、，,。：:；;—–\-_·•・()（）[\]【】!?！？/\\]+/g;
const SEGMENT_SPLIT_RE = /[：:—–\-]{1,2}/;

function extractPartMarker(title: string): string {
  const match = title.normalize("NFKC").match(PART_MARKER_RE);
  return match ? match[1].toLowerCase() : "";
}

function cleanCourseBase(title: string, stripNonPartParens: boolean): string {
  let text = title.normalize("NFKC").trim().toLowerCase();
  text = text.replace(BRACKET_NOISE_RE, "");
  if (stripNonPartParens) text = text.replace(NON_PART_PAREN_RE, "");
  text = text.replace(FILE_EXT_RE, "");
  text = text.replace(NOISE_SUFFIX_RE, "");
  text = text.replace(NOISE_PREFIX_RE, "");
  text = text.replace(NOISE_SUFFIX_RE, "");
  return text.trim();
}

export function normalizeCourseTitle(title: string, stripNonPartParens = false): string {
  return cleanCourseBase(title, stripNonPartParens).replace(PUNCT_RE, "");
}

function countMap(items: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) || 0) + 1);
  return counts;
}

function bigramCounts(text: string): Map<string, number> {
  const chars = Array.from(text);
  if (chars.length === 0) return new Map();
  if (chars.length === 1) return new Map([[chars[0], 1]]);
  const pairs: string[] = [];
  for (let index = 0; index < chars.length - 1; index += 1) {
    pairs.push(chars[index] + chars[index + 1]);
  }
  return countMap(pairs);
}

function multisetDice(left: Map<string, number>, right: Map<string, number>): number {
  let leftTotal = 0;
  let rightTotal = 0;
  let common = 0;
  for (const count of left.values()) leftTotal += count;
  for (const count of right.values()) rightTotal += count;
  if (leftTotal === 0 || rightTotal === 0) return 0;
  for (const [key, count] of left.entries()) {
    const other = right.get(key);
    if (other) common += Math.min(count, other);
  }
  return (2 * common) / (leftTotal + rightTotal);
}

function subtitleSegments(title: string): string[] {
  return cleanCourseBase(title, true)
    .split(SEGMENT_SPLIT_RE)
    .map((segment) => segment.replace(PUNCT_RE, ""))
    .filter((segment) => Array.from(segment).length >= 4);
}

export function scoreCourseMatch(examCourse: string, bankCourse: string): number {
  if (!examCourse || !bankCourse) return 0;
  const examPart = extractPartMarker(examCourse);
  const bankPart = extractPartMarker(bankCourse);
  if (examPart && bankPart && examPart !== bankPart) return 0;

  const examCompact = normalizeCourseTitle(examCourse, false);
  const bankCompact = normalizeCourseTitle(bankCourse, false);
  if (!examCompact || !bankCompact) return 0;
  if (examCompact === bankCompact) return 1;

  const examCore = normalizeCourseTitle(examCourse, true);
  const bankCore = normalizeCourseTitle(bankCourse, true);
  if (examCore && examCore === bankCore) return 0.96;

  const examSegments = subtitleSegments(examCourse);
  const bankSegments = subtitleSegments(bankCourse);
  if (
    (Array.from(examCore).length >= 4 && bankSegments.includes(examCore)) ||
    (Array.from(bankCore).length >= 4 && examSegments.includes(bankCore))
  ) {
    return 0.9;
  }

  const bigramScore = multisetDice(bigramCounts(examCore), bigramCounts(bankCore));
  const charScore = multisetDice(countMap(Array.from(examCore)), countMap(Array.from(bankCore)));
  const combined = 0.55 * bigramScore + 0.45 * charScore;

  if (charScore >= 0.85 && bigramScore >= 0.6 && combined >= 0.78) {
    return Math.round(combined * 10_000) / 10_000;
  }
  if (bigramScore >= 0.82 && charScore >= 0.82) {
    return Math.round(combined * 10_000) / 10_000;
  }
  if (Array.from(examCore).length >= 6 && Array.from(bankCore).length >= 6 && charScore >= 0.95 && bigramScore >= 0.55) {
    return Math.round(combined * 10_000) / 10_000;
  }
  return 0;
}

export function matchCourseBanks<T extends MatchableBank>(examCourse: string, banks: readonly T[]): CourseBankMatch<T>[] {
  const matches: CourseBankMatch<T>[] = [];
  for (const bank of banks) {
    const score = scoreCourseMatch(examCourse, bank.course);
    if (score > 0) matches.push({ bank, score, exact: score >= 0.96 });
  }
  matches.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    const countDiff = (right.bank.questionCount || 0) - (left.bank.questionCount || 0);
    if (countDiff !== 0) return countDiff;
    return String(right.bank.generatedAt || "").localeCompare(String(left.bank.generatedAt || ""));
  });
  return matches;
}
