export type MockExamQuestionLike = {
  id: string;
  type: "single_choice" | "multiple_choice" | "true_false" | "fill_blank" | "short_answer";
  question?: string;
  options?: Record<string, string>;
  answers?: readonly string[];
  optionKeyMap?: Record<string, string>;
};

export type MockExamSectionSpec = {
  type: "single_choice" | "multiple_choice" | "true_false";
  label: string;
  quota: number;
};

export const MOCK_EXAM_SECTIONS: readonly MockExamSectionSpec[] = [
  { type: "single_choice", label: "单选题", quota: 40 },
  { type: "multiple_choice", label: "多选题", quota: 20 },
  { type: "true_false", label: "判断题", quota: 20 },
];

const ORDER_DEPENDENT_RE = /(?:以上(?:都|全|均|皆|各项|选项|说法|答案|几项)|上述(?:都|全|均|皆|各项|说法)|(?:选|为|和|与|、|或)\s*[A-F]\s*(?:和|与|、|或)\s*[A-F]|[A-F]\s*(?:和|与|、|或)\s*[A-F]\s*(?:都|均|全|正确|对|错))/i;

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const sample = rng();
    const fraction = Number.isFinite(sample) && sample >= 0 && sample < 1 ? sample : 0;
    const j = Math.floor(fraction * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function hasReferenceAnswer(question: MockExamQuestionLike): boolean {
  return Array.isArray(question.answers) && question.answers.some((item) => typeof item === "string" && item.trim().length > 0);
}

export function shouldPreserveMockOptionOrder(question: MockExamQuestionLike): boolean {
  if (question.type !== "single_choice" && question.type !== "multiple_choice") return true;
  const entries = Object.entries(question.options ?? {});
  if (entries.length < 2) return true;
  if (typeof question.question === "string" && ORDER_DEPENDENT_RE.test(question.question.normalize("NFKC"))) return true;
  return entries.some(([, text]) => ORDER_DEPENDENT_RE.test(String(text || "").normalize("NFKC")));
}

/**
 * Shuffles option values for single/multiple choice questions, re-labelling them
 * onto the sorted option keys (A, B, C...) and remapping answers consistently.
 * Stores `optionKeyMap` (displayKey -> originalKey) so backend attempt syncing
 * can still submit original option keys if needed.
 */
export function shuffleMockQuestionOptions<T extends MockExamQuestionLike>(
  question: T,
  rng: () => number = Math.random,
): T {
  if (!question.options || shouldPreserveMockOptionOrder(question)) return question;
  const sortedEntries = Object.entries(question.options).sort(([left], [right]) => left.localeCompare(right));
  if (sortedEntries.length < 2) return question;

  let ordered = shuffleWithRng(sortedEntries, rng);
  if (ordered.every(([origKey], idx) => origKey === sortedEntries[idx][0])) {
    ordered = [...sortedEntries.slice(1), sortedEntries[0]];
  }

  const sortedKeys = sortedEntries.map(([key]) => key);
  const nextOptions: Record<string, string> = {};
  const displayToOriginal: Record<string, string> = {};
  const originalToDisplay = new Map<string, string>();

  ordered.forEach(([origKey, value], idx) => {
    const displayKey = sortedKeys[idx];
    nextOptions[displayKey] = value;
    displayToOriginal[displayKey] = origKey;
    originalToDisplay.set(origKey, displayKey);
  });

  const nextAnswers = Array.isArray(question.answers)
    ? question.answers
      .map((ans) => originalToDisplay.get(ans) ?? ans)
      .sort((a, b) => a.localeCompare(b))
    : question.answers;

  return {
    ...question,
    options: nextOptions,
    answers: nextAnswers,
    optionKeyMap: displayToOriginal,
  } as T;
}

/**
 * Builds a mock exam paper in strict order:
 * 1. up to 40 single_choice
 * 2. up to 20 multiple_choice
 * 3. up to 20 true_false
 * If a bank has fewer than the quota for any type, includes all available of that type.
 * Prefers questions with reference answers when down-sampling above quota.
 * Also shuffles choice options (except order-dependent questions and true/false).
 */
export function buildMockExamPaper<T extends MockExamQuestionLike>(
  allQuestions: readonly T[],
  rng: () => number = Math.random,
): {
  questions: T[];
  counts: Record<"single_choice" | "multiple_choice" | "true_false", number>;
} {
  const picked: T[] = [];
  const counts: Record<"single_choice" | "multiple_choice" | "true_false", number> = {
    single_choice: 0,
    multiple_choice: 0,
    true_false: 0,
  };

  for (const { type, quota } of MOCK_EXAM_SECTIONS) {
    const matching = allQuestions.filter((q) => q.type === type);
    const withRef = shuffleWithRng(matching.filter(hasReferenceAnswer), rng);
    const withoutRef = shuffleWithRng(matching.filter((q) => !hasReferenceAnswer(q)), rng);
    const selected = [...withRef, ...withoutRef]
      .slice(0, quota)
      .map((q) => shuffleMockQuestionOptions(q, rng));
    counts[type] = selected.length;
    picked.push(...selected);
  }

  return { questions: picked, counts };
}
