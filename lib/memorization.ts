export type MemoryQuestion = {
  id: string;
  type: "single_choice" | "multiple_choice" | "true_false" | "fill_blank" | "short_answer";
  question: string;
  options: Record<string, string>;
  answers: string[];
  section?: string;
  explanation?: string;
  aiExplanation?: string;
};

export type MemoryMode = "recall" | "skim";

export type MemoryOutcome = "correct" | "wrong" | "reveal";

export type QuestionMastery = {
  /** 0 = 未掌握/答错重置, 1 = 已回忆 1 次待间隔巩固, 2 = 已掌握 */
  level: 0 | 1 | 2;
  /** 累计答错或偷看答案次数 */
  lapses: number;
  /** 累计作答/查看次数 */
  attempts: number;
  /** 最近一次出现的逻辑步数 */
  lastSeenStep: number;
};

export type MemoryDeck = {
  version: 2;
  batchSize: number;
  shuffleOptions: boolean;
  mode: MemoryMode;
  weakOnly: boolean;
  step: number;
  queue: string[];
  batchIds: string[];
  reviewIds: string[];
  mastery: Record<string, QuestionMastery>;
};

export type DisplayOption = {
  displayKey: string;
  originalKey: string;
  text: string;
};

export type DeckStats = {
  total: number;
  mastered: number;
  learning: number;
  unseen: number;
  weak: number;
  remainingInBatch: number;
  batchTotal: number;
  batchDone: number;
};

const VALID_MODES = new Set<MemoryMode>(["recall", "skim"]);
const DISPLAY_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const ORDER_DEPENDENT_RE = /(?:以上(?:都|全|均|皆|各项|选项|说法|答案|几项)|上述(?:都|全|均|皆|各项|说法)|(?:选|为|和|与|、|或)\s*[A-F]\s*(?:和|与|、|或)\s*[A-F]|[A-F]\s*(?:和|与|、|或)\s*[A-F]\s*(?:都|均|全|正确|对|错))/i;

const normalizeText = (value: string) => value.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();

function hasReference(question: MemoryQuestion): boolean {
  return Array.isArray(question?.answers) && question.answers.length > 0 &&
    Array.from(question.answers).every((answer) => typeof answer === "string" && normalizeText(answer).length > 0);
}

/** Call once when loading a bank, then use the resulting list for all deck APIs. */
export function eligibleQuestions<T extends MemoryQuestion>(questions: readonly T[]): T[] {
  return questions.filter(hasReference);
}

function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash = Math.imul(hash ^ input.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

function seededNext(state: number): number {
  let next = (state + 0x6d2b79f5) >>> 0;
  next = Math.imul(next ^ (next >>> 15), next | 1);
  next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
  return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const sample = rng();
    const fraction = Number.isFinite(sample) && sample >= 0 && sample < 1 ? sample : 0;
    const target = Math.floor(fraction * (index + 1));
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

export function shouldPreserveOptionOrder(question: MemoryQuestion): boolean {
  if (question.type !== "single_choice" && question.type !== "multiple_choice") return true;
  const entries = Object.entries(question.options ?? {});
  if (entries.length < 2) return true;
  if (ORDER_DEPENDENT_RE.test(question.question.normalize("NFKC"))) return true;
  return entries.some(([, text]) => ORDER_DEPENDENT_RE.test(String(text || "").normalize("NFKC")));
}

/**
 * Deterministically prepares options for rendering. When shuffle is enabled and
 * options are not order-dependent, re-labels shuffled options as A, B, C...
 * while preserving each option's originalKey for grading.
 */
export function buildDisplayOptions(
  question: MemoryQuestion,
  shuffleEnabled: boolean,
  seedSalt: string | number = 0,
): { options: DisplayOption[]; shuffled: boolean } {
  const sorted = Object.entries(question.options ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([originalKey, text]) => ({ originalKey, text }));

  if (!shuffleEnabled || shouldPreserveOptionOrder(question) || sorted.length < 2 || sorted.length > DISPLAY_LETTERS.length) {
    return {
      options: sorted.map((entry) => ({ displayKey: entry.originalKey, originalKey: entry.originalKey, text: entry.text })),
      shuffled: false,
    };
  }

  let state = hashSeed(`${question.id}:${seedSalt}`);
  const rng = () => {
    state = (state + 0x9e3779b9) >>> 0;
    return seededNext(state);
  };
  let ordered = shuffleWithRng(sorted, rng);
  if (ordered.every((entry, index) => entry.originalKey === sorted[index].originalKey)) {
    ordered = [...sorted.slice(1), sorted[0]];
  }

  return {
    options: ordered.map((entry, index) => ({
      displayKey: DISPLAY_LETTERS[index],
      originalKey: entry.originalKey,
      text: entry.text,
    })),
    shuffled: true,
  };
}

function clampBatchSize(batchSize: number, total: number): number {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new RangeError("每批题数必须是正整数");
  }
  return Math.min(batchSize, Math.max(1, total));
}

function interleaveQueue(primary: readonly string[], review: readonly string[], rng: () => number): string[] {
  if (!review.length) return [...primary];
  if (!primary.length) return shuffleWithRng(review, rng);
  const shuffledReview = shuffleWithRng(review, rng);
  const result = [...primary];
  const stride = Math.max(2, Math.floor((result.length + 1) / (shuffledReview.length + 1)));
  let cursor = Math.min(result.length, Math.max(1, stride));
  for (const id of shuffledReview) {
    result.splice(Math.min(cursor, result.length), 0, id);
    cursor += stride + 1;
  }
  return result;
}

export function startNextBatch(
  deck: MemoryDeck,
  questions: readonly MemoryQuestion[],
  options: { weakOnly?: boolean; batchSize?: number; rng?: () => number } = {},
): MemoryDeck {
  if (!questions.length) {
    return { ...deck, queue: [], batchIds: [], reviewIds: [] };
  }
  const rng = options.rng ?? Math.random;
  const batchSize = options.batchSize !== undefined ? clampBatchSize(options.batchSize, questions.length) : clampBatchSize(deck.batchSize, questions.length);
  const weakOnly = options.weakOnly ?? deck.weakOnly;
  const mastery = { ...deck.mastery };

  if (weakOnly) {
    const weakCandidates = questions
      .filter((q) => (mastery[q.id]?.lapses ?? 0) > 0)
      .sort((a, b) => {
        const ma = mastery[a.id];
        const mb = mastery[b.id];
        const levelDiff = (ma?.level ?? 0) - (mb?.level ?? 0);
        if (levelDiff !== 0) return levelDiff;
        const lapseDiff = (mb?.lapses ?? 0) - (ma?.lapses ?? 0);
        if (lapseDiff !== 0) return lapseDiff;
        return (ma?.lastSeenStep ?? 0) - (mb?.lastSeenStep ?? 0);
      })
      .slice(0, batchSize)
      .map((q) => q.id);

    const queue = shuffleWithRng(weakCandidates, rng);
    const reviewIds = queue.filter((id) => mastery[id]?.level === 2);
    return {
      ...deck,
      batchSize,
      weakOnly: true,
      queue,
      batchIds: [...queue],
      reviewIds,
      mastery,
    };
  }

  // Prioritize previously attempted but unmastered questions, then unseen in bank order.
  const learning: MemoryQuestion[] = [];
  const unseen: MemoryQuestion[] = [];
  const mastered: MemoryQuestion[] = [];
  for (const q of questions) {
    const m = mastery[q.id];
    if (!m || m.attempts === 0) unseen.push(q);
    else if (m.level >= 2) mastered.push(q);
    else learning.push(q);
  }

  learning.sort((a, b) => {
    const ma = mastery[a.id];
    const mb = mastery[b.id];
    const lapseDiff = (mb?.lapses ?? 0) - (ma?.lapses ?? 0);
    if (lapseDiff !== 0) return lapseDiff;
    return (ma?.lastSeenStep ?? 0) - (mb?.lastSeenStep ?? 0);
  });

  const primaryIds = [...learning, ...unseen].slice(0, batchSize).map((q) => q.id);
  if (!primaryIds.length) {
    return {
      ...deck,
      batchSize,
      weakOnly: false,
      queue: [],
      batchIds: [],
      reviewIds: [],
      mastery,
    };
  }

  // Cross-batch spaced review ("回头考"): mix 20-25% of oldest / highest-lapse mastered items.
  let reviewIds: string[] = [];
  if (mastered.length > 0) {
    const reviewQuota = Math.min(4, Math.max(1, Math.round(primaryIds.length * 0.25)), mastered.length);
    const rankedMastered = [...mastered].sort((a, b) => {
      const ma = mastery[a.id];
      const mb = mastery[b.id];
      // Prioritize items with past lapses that haven't been seen recently.
      const scoreA = (deck.step - (ma?.lastSeenStep ?? 0)) + (ma?.lapses ?? 0) * 12;
      const scoreB = (deck.step - (mb?.lastSeenStep ?? 0)) + (mb?.lapses ?? 0) * 12;
      return scoreB - scoreA;
    });
    reviewIds = rankedMastered.slice(0, reviewQuota).map((q) => q.id);
  }

  const queue = interleaveQueue(primaryIds, reviewIds, rng);
  return {
    ...deck,
    batchSize,
    weakOnly: false,
    queue,
    batchIds: [...queue],
    reviewIds,
    mastery,
  };
}

export function createMemoryDeck(
  questions: readonly MemoryQuestion[],
  config: { batchSize?: number; shuffleOptions?: boolean; mode?: MemoryMode; weakOnly?: boolean; rng?: () => number } = {},
): MemoryDeck {
  if (!questions.length) throw new RangeError("题库为空，无法开始背诵");
  const batchSize = clampBatchSize(config.batchSize ?? Math.min(10, questions.length), questions.length);
  const base: MemoryDeck = {
    version: 2,
    batchSize,
    shuffleOptions: config.shuffleOptions ?? true,
    mode: config.mode && VALID_MODES.has(config.mode) ? config.mode : "recall",
    weakOnly: Boolean(config.weakOnly),
    step: 0,
    queue: [],
    batchIds: [],
    reviewIds: [],
    mastery: {},
  };
  return startNextBatch(base, questions, { rng: config.rng });
}

export function currentDeckQuestion<T extends MemoryQuestion>(questions: readonly T[], deck: MemoryDeck): T | null {
  if (!deck.queue.length) return null;
  const frontId = deck.queue[0];
  return questions.find((q) => q.id === frontId) ?? null;
}

export function currentQuestionTag(deck: MemoryDeck, questionId: string): "review" | "reinforce" | "retry" | "new" {
  const m = deck.mastery[questionId];
  if (deck.reviewIds.includes(questionId) && m?.level === 2) return "review";
  if (!m || m.attempts === 0) return "new";
  if (m.level === 1) return "reinforce";
  return "retry";
}

/**
 * Advances the active question by spaced repetition rules:
 * - First-try correct: immediately mastered (level 2), leaves queue.
 * - Cross-batch review correct: stays mastered (level 2), leaves queue.
 * - Learning correct (level 0 -> 1): re-inserted 5–8 cards later for spaced confirmation.
 * - Learning correct (level 1 -> 2): mastered, leaves queue.
 * - Wrong or revealed: level reset to 0, lapses +1, re-inserted 2 cards later (only this card!).
 */
export function recordMemoryOutcome(deck: MemoryDeck, outcome: MemoryOutcome): MemoryDeck {
  if (!deck.queue.length) return deck;
  const [currentId, ...restQueue] = deck.queue;
  const nextStep = deck.step + 1;
  const prev = deck.mastery[currentId] ?? { level: 0 as const, lapses: 0, attempts: 0, lastSeenStep: 0 };
  const isReview = deck.reviewIds.includes(currentId);

  let nextLevel: 0 | 1 | 2;
  let nextLapses = prev.lapses;
  let reinsertGap: number | null = null;
  let nextReviewIds = deck.reviewIds;

  if (outcome === "correct") {
    if (prev.attempts === 0) {
      // Already knew it on first try -> 1-shot mastery.
      nextLevel = 2;
    } else if (isReview && prev.level === 2) {
      // Cross-batch review passed -> stays mastered.
      nextLevel = 2;
      nextReviewIds = deck.reviewIds.filter((id) => id !== currentId);
    } else if (prev.level === 0) {
      // First successful recall after a miss -> test once more after wider spacing.
      nextLevel = 1;
      reinsertGap = Math.min(restQueue.length, Math.max(5, Math.min(8, restQueue.length)));
    } else {
      // Second spaced recall succeeded -> mastered!
      nextLevel = 2;
      nextReviewIds = deck.reviewIds.filter((id) => id !== currentId);
    }
  } else {
    // Missed or peeked at answer -> short-gap re-test (2 cards later), no group-wide punishment.
    nextLevel = 0;
    nextLapses = prev.lapses + 1;
    reinsertGap = Math.min(restQueue.length, 2);
    if (isReview) nextReviewIds = deck.reviewIds.filter((id) => id !== currentId);
  }

  const nextQueue = [...restQueue];
  if (reinsertGap !== null) {
    nextQueue.splice(reinsertGap, 0, currentId);
  }

  return {
    ...deck,
    step: nextStep,
    queue: nextQueue,
    reviewIds: nextReviewIds,
    mastery: {
      ...deck.mastery,
      [currentId]: {
        level: nextLevel,
        lapses: nextLapses,
        attempts: prev.attempts + 1,
        lastSeenStep: nextStep,
      },
    },
  };
}

/**
 * In skim (速览) mode, marking a card as "已眼熟" moves it to the end of the
 * batch (or out of skim view) without marking it mastered; "加入重点" raises
 * its lapse priority so recall mode drills it harder.
 */
export function advanceSkimCard(deck: MemoryDeck, markWeak: boolean): MemoryDeck {
  if (!deck.queue.length) return deck;
  const [currentId, ...restQueue] = deck.queue;
  const prev = deck.mastery[currentId] ?? { level: 0 as const, lapses: 0, attempts: 0, lastSeenStep: 0 };
  const nextStep = deck.step + 1;
  const nextMastery = markWeak
    ? {
      ...deck.mastery,
      [currentId]: {
        level: 0 as const,
        lapses: prev.lapses + 1,
        attempts: Math.max(1, prev.attempts),
        lastSeenStep: nextStep,
      },
    }
    : deck.mastery;

  // Keep card in batchIds; cycle it to the back of queue or finish skim pass when switching to recall.
  return {
    ...deck,
    step: nextStep,
    queue: restQueue,
    mastery: nextMastery,
  };
}

export function switchDeckMode(deck: MemoryDeck, mode: MemoryMode, questions: readonly MemoryQuestion[]): MemoryDeck {
  if (!VALID_MODES.has(mode) || deck.mode === mode) return deck;
  // When switching from skim -> recall, ensure all unmastered cards in the current batch are in the recall queue.
  if (mode === "recall" && deck.batchIds.length > 0) {
    const validIds = new Set(questions.map((q) => q.id));
    const remaining = new Set(deck.queue.filter((id) => validIds.has(id)));
    const restoredBatch = deck.batchIds.filter((id) => {
      if (!validIds.has(id)) return false;
      const m = deck.mastery[id];
      return !m || m.level < 2 || deck.reviewIds.includes(id);
    });
    const mergedQueue = [...restoredBatch.filter((id) => !remaining.has(id)), ...deck.queue.filter((id) => validIds.has(id))];
    return { ...deck, mode, queue: mergedQueue };
  }
  return { ...deck, mode };
}

export function deckStats(questions: readonly MemoryQuestion[], deck: MemoryDeck): DeckStats {
  let mastered = 0;
  let learning = 0;
  let unseen = 0;
  let weak = 0;
  for (const q of questions) {
    const m = deck.mastery[q.id];
    if (!m || m.attempts === 0) {
      unseen += 1;
    } else if (m.level >= 2) {
      mastered += 1;
    } else {
      learning += 1;
    }
    if (m && m.lapses > 0) weak += 1;
  }
  const batchTotal = deck.batchIds.length;
  const remainingSet = new Set(deck.queue);
  const batchDone = deck.batchIds.filter((id) => !remainingSet.has(id)).length;
  return {
    total: questions.length,
    mastered,
    learning,
    unseen,
    weak,
    remainingInBatch: deck.queue.length,
    batchTotal,
    batchDone,
  };
}

/** null means no automatic grade: short answers need explicit self-assessment. */
export function evaluateMemoryAnswer(question: MemoryQuestion, choices: readonly string[] = [], text = ""): boolean | null {
  if (!hasReference(question) || question.type === "short_answer") return null;
  if (question.type === "fill_blank") {
    if (typeof text !== "string") return false;
    const answer = normalizeText(text);
    return answer.length > 0 && question.answers.some((candidate) => normalizeText(candidate) === answer);
  }
  if (!["single_choice", "multiple_choice", "true_false"].includes(question.type)) return null;
  if (!Array.isArray(choices) || !choices.length || Array.from(choices).some((choice) => typeof choice !== "string")) return false;
  const selected = choices.map((choice) => choice.normalize("NFKC").trim().toUpperCase());
  if (new Set(selected).size !== selected.length || selected.some((choice) => !Object.hasOwn(question.options ?? {}, choice))) return false;
  const answers = new Set(question.answers.map((answer) => answer.normalize("NFKC").trim().toUpperCase()));
  if (question.type !== "multiple_choice" && (selected.length !== 1 || answers.size !== 1)) return false;
  return selected.length === answers.size && selected.every((answer) => answers.has(answer));
}

/**
 * Restores saved v2 deck resiliently by question.id: adding/editing/removing
 * questions in the bank preserves mastery progress for all surviving questions.
 */
export function restoreMemoryDeck(raw: unknown, questions: readonly MemoryQuestion[]): MemoryDeck | null {
  try {
    if (!questions.length) return null;
    const value = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (record.version !== 2) return null;

    const validIds = new Set(questions.map((q) => q.id));
    const rawBatchSize = typeof record.batchSize === "number" && Number.isSafeInteger(record.batchSize) && record.batchSize >= 1
      ? Math.min(record.batchSize, questions.length)
      : Math.min(10, questions.length);
    const shuffleOptions = typeof record.shuffleOptions === "boolean" ? record.shuffleOptions : true;
    const mode: MemoryMode = typeof record.mode === "string" && VALID_MODES.has(record.mode as MemoryMode) ? (record.mode as MemoryMode) : "recall";
    const weakOnly = typeof record.weakOnly === "boolean" ? record.weakOnly : false;
    const step = typeof record.step === "number" && Number.isSafeInteger(record.step) && record.step >= 0 ? record.step : 0;

    const mastery: Record<string, QuestionMastery> = {};
    if (record.mastery && typeof record.mastery === "object" && !Array.isArray(record.mastery)) {
      for (const [id, item] of Object.entries(record.mastery as Record<string, unknown>)) {
        if (!validIds.has(id) || !item || typeof item !== "object" || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        const level = entry.level === 2 ? 2 : entry.level === 1 ? 1 : 0;
        const lapses = typeof entry.lapses === "number" && Number.isSafeInteger(entry.lapses) && entry.lapses >= 0 ? entry.lapses : 0;
        const attempts = typeof entry.attempts === "number" && Number.isSafeInteger(entry.attempts) && entry.attempts >= 0 ? entry.attempts : 0;
        const lastSeenStep = typeof entry.lastSeenStep === "number" && Number.isSafeInteger(entry.lastSeenStep) && entry.lastSeenStep >= 0 ? entry.lastSeenStep : 0;
        mastery[id] = { level, lapses, attempts, lastSeenStep };
      }
    }

    const dedupeValid = (list: unknown): string[] => {
      if (!Array.isArray(list)) return [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const item of list) {
        if (typeof item === "string" && validIds.has(item) && !seen.has(item)) {
          seen.add(item);
          out.push(item);
        }
      }
      return out;
    };

    const queue = dedupeValid(record.queue);
    const batchIds = dedupeValid(record.batchIds);
    const reviewIds = dedupeValid(record.reviewIds);

    return {
      version: 2,
      batchSize: rawBatchSize,
      shuffleOptions,
      mode,
      weakOnly,
      step,
      queue,
      batchIds: batchIds.length ? batchIds : [...queue],
      reviewIds,
      mastery,
    };
  } catch {
    return null;
  }
}
