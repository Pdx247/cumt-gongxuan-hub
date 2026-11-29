export type NamedBank = {
  slug: string;
  course: string;
  questionCount: number;
  sourceFile: string;
  generatedAt: string;
};

export type SimilarBankMatch<T extends NamedBank = NamedBank> = {
  bank: T;
  score: number;
  exact: boolean;
};

const NOISE_WORDS = [
  "超星尔雅", "学习通", "智慧树", "中国大学mooc", "mooc", "尔雅", "超星",
  "课后习题整理", "课后习题", "章节测试", "章节测验", "期末考试", "期中考试",
  "期末复习", "期末题库", "复习资料", "考试题库", "网课答案", "题库整理",
  "题库", "真题", "习题", "答案", "解析", "试卷", "试题", "题目",
  "期末", "期中", "复习", "整理", "汇总", "合集", "资料", "网课",
  "公选课", "选修课", "通识课", "完整版", "最新版", "精简版", "终极版",
];

function stripPunctuation(raw: string): string {
  return String(raw || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\.(?:json|docx|pdf)$/i, "")
    .replace(/[\s\-_—–·•.,:;!?/\\|"'`~@#$%^&*+=()（）[\]【】{}<>《》「」『』、，。？！：；“”‘’]+/g, "");
}

export function normalizeCourseTitle(raw: string): string {
  let text = stripPunctuation(raw);
  text = text.replace(/20\d{2}(?:[-年]20\d{2})?年?/g, "");
  text = text.replace(/第?\d+版/g, "");
  for (const word of NOISE_WORDS) {
    if (text.length > word.length + 1) {
      text = text.split(word).join("");
    }
  }
  return text.trim();
}

function lcsLength(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (!m || !n) return 0;
  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);
  for (let i = 1; i <= m; i += 1) {
    const ch = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      if (ch === b.charCodeAt(j - 1)) curr[j] = prev[j - 1] + 1;
      else curr[j] = prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1];
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
    curr.fill(0);
  }
  return prev[n];
}

function diceBigrams(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const map = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const bg = b.slice(i, i + 2);
    const count = map.get(bg) || 0;
    if (count > 0) {
      shared += 1;
      map.set(bg, count - 1);
    }
  }
  return (2 * shared) / (a.length - 1 + b.length - 1);
}

export function courseTitleSimilarity(input: string, existing: string): { score: number; exact: boolean } {
  const rawA = stripPunctuation(input);
  const rawB = stripPunctuation(existing);
  if (!rawA || !rawB) return { score: 0, exact: false };
  if (rawA === rawB) return { score: 1, exact: true };

  const a = normalizeCourseTitle(input) || rawA;
  const b = normalizeCourseTitle(existing) || rawB;
  if (a.length < 2 || b.length < 2) return { score: 0, exact: false };
  if (a === b) return { score: 0.98, exact: true };

  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  const lcs = lcsLength(a, b);
  const lcsAvg = (2 * lcs) / (a.length + b.length);
  const lcsShort = lcs / shorter.length;
  const dice = diceBigrams(a, b);

  // Containment check: e.g. "园林艺术" vs "园林艺术概论"
  if (longer.includes(shorter) && (shorter.length >= 3 || shorter.length / longer.length >= 0.55)) {
    const containScore = Math.min(0.95, 0.78 + 0.17 * (shorter.length / longer.length));
    return { score: Math.max(containScore, lcsAvg, dice), exact: false };
  }

  // High subsequence overlap + bigram overlap
  const blended = Math.max(
    dice,
    lcsShort >= 0.8 && lcsAvg >= 0.62 ? (lcsAvg * 0.65 + lcsShort * 0.35) : lcsAvg,
  );
  return { score: blended, exact: false };
}

export function findSimilarBanks<T extends NamedBank>(
  inputName: string,
  courses: readonly T[],
  { threshold = 0.62, limit = 3 }: { threshold?: number; limit?: number } = {},
): SimilarBankMatch<T>[] {
  const trimmed = String(inputName || "").trim();
  if (trimmed.length < 2 || !courses.length) return [];

  const matches: SimilarBankMatch<T>[] = [];
  for (const bank of courses) {
    const { score, exact } = courseTitleSimilarity(trimmed, bank.course);
    if (exact || score >= threshold) {
      matches.push({ bank, score, exact });
    }
  }
  matches.sort((left, right) => {
    if (left.exact !== right.exact) return left.exact ? -1 : 1;
    if (Math.abs(right.score - left.score) > 0.001) return right.score - left.score;
    return right.bank.questionCount - left.bank.questionCount;
  });
  return matches.slice(0, limit);
}
