import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advanceSkimCard, buildDisplayOptions, createMemoryDeck, currentDeckQuestion, currentQuestionTag,
  deckStats, eligibleQuestions, evaluateMemoryAnswer, recordMemoryOutcome, restoreMemoryDeck,
  shouldPreserveOptionOrder, startNextBatch, switchDeckMode,
} from "./memorization.ts";

const makeQuestion = (id, changes = {}) => ({
  id,
  type: "single_choice",
  question: `题目 ${id}`,
  options: { A: "选项甲", B: "选项乙", C: "选项丙", D: "选项丁" },
  answers: ["A"],
  ...changes,
});

const makeBank = (count) => Array.from({ length: count }, (_, index) => makeQuestion(`q${index + 1}`));

test("eligibleQuestions filters out missing or empty reference answers", () => {
  const source = [
    makeQuestion("ok1"),
    makeQuestion("empty", { answers: [] }),
    makeQuestion("blank", { answers: ["  "] }),
    makeQuestion("short", { type: "short_answer", options: {}, answers: ["要点"] }),
  ];
  assert.deepEqual(eligibleQuestions(source).map((q) => q.id), ["ok1", "short"]);
});

test("first-try correct achieves 1-shot mastery without redundant repetition", () => {
  const bank = makeBank(5);
  let deck = createMemoryDeck(bank, { batchSize: 5 });
  assert.equal(deck.queue.length, 5);
  assert.equal(currentDeckQuestion(bank, deck)?.id, "q1");
  assert.equal(currentQuestionTag(deck, "q1"), "new");

  deck = recordMemoryOutcome(deck, "correct");
  assert.equal(deck.mastery.q1.level, 2);
  assert.equal(deck.mastery.q1.lapses, 0);
  assert.equal(deck.queue.length, 4);
  assert.equal(deck.queue.includes("q1"), false);
  assert.equal(deckStats(bank, deck).mastered, 1);
});

test("wrong or reveal only re-queues the missed card with spaced intervals without resetting other cards", () => {
  const bank = makeBank(10);
  let deck = createMemoryDeck(bank, { batchSize: 10 });

  // Answer q1 right -> mastered immediately
  deck = recordMemoryOutcome(deck, "correct");
  assert.equal(deck.mastery.q1.level, 2);

  // Miss q2 -> q1 stays mastered; q2 is re-inserted at gap 2 (after q3, q4)
  assert.equal(currentDeckQuestion(bank, deck)?.id, "q2");
  deck = recordMemoryOutcome(deck, "wrong");
  assert.equal(deck.mastery.q1.level, 2);
  assert.equal(deck.mastery.q2.level, 0);
  assert.equal(deck.mastery.q2.lapses, 1);
  assert.deepEqual(deck.queue.slice(0, 4), ["q3", "q4", "q2", "q5"]);

  // Answer q3 and q4 right -> q2 returns
  deck = recordMemoryOutcome(deck, "correct");
  deck = recordMemoryOutcome(deck, "correct");
  assert.equal(currentDeckQuestion(bank, deck)?.id, "q2");
  assert.equal(currentQuestionTag(deck, "q2"), "retry");

  // Answer q2 right once -> level 1, spaced further back (5-8 cards later)
  deck = recordMemoryOutcome(deck, "correct");
  assert.equal(deck.mastery.q2.level, 1);
  const pos = deck.queue.indexOf("q2");
  assert.ok(pos >= 5, `expected spaced re-insert >= 5, got ${pos}`);
  assert.equal(currentQuestionTag(deck, "q2"), "reinforce");

  // Answer until q2 comes up again, then pass -> level 2 mastered
  while (currentDeckQuestion(bank, deck)?.id !== "q2") {
    deck = recordMemoryOutcome(deck, "correct");
  }
  deck = recordMemoryOutcome(deck, "correct");
  assert.equal(deck.mastery.q2.level, 2);
  assert.equal(deck.queue.includes("q2"), false);
});

test("cross-batch spaced review interleaves previously mastered cards and prioritizes lapsed ones", () => {
  const bank = makeBank(12);
  let deck = createMemoryDeck(bank, { batchSize: 6 });

  // Miss q2 once, pass everything else in batch 1
  deck = recordMemoryOutcome(deck, "correct"); // q1
  deck = recordMemoryOutcome(deck, "reveal"); // q2 -> lapse 1
  while (deck.queue.length > 0) {
    deck = recordMemoryOutcome(deck, "correct");
  }
  assert.equal(deckStats(bank, deck).mastered, 6);
  assert.equal(deckStats(bank, deck).weak, 1);

  // Batch 2 should include the 6 new questions PLUS spaced review cards (including lapsed q2!)
  deck = startNextBatch(deck, bank, { rng: () => 0.4 });
  assert.ok(deck.reviewIds.length >= 1);
  assert.ok(deck.reviewIds.includes("q2"), "lapsed question q2 should be prioritized in cross-batch review");
  assert.equal(deck.queue.length, 6 + deck.reviewIds.length);
  assert.equal(currentQuestionTag(deck, "q2"), "review");
});

test("weakOnly mode drills only questions with past lapses", () => {
  const bank = makeBank(8);
  let deck = createMemoryDeck(bank, { batchSize: 4 });
  deck = recordMemoryOutcome(deck, "correct"); // q1
  deck = recordMemoryOutcome(deck, "wrong"); // q2
  deck = recordMemoryOutcome(deck, "correct"); // q3
  deck = recordMemoryOutcome(deck, "reveal"); // q4
  while (deck.queue.length > 0) deck = recordMemoryOutcome(deck, "correct");

  const weakDeck = startNextBatch(deck, bank, { weakOnly: true, rng: () => 0.5 });
  assert.equal(weakDeck.weakOnly, true);
  assert.deepEqual([...weakDeck.queue].sort(), ["q2", "q4"]);
});

test("smart option shuffling shuffles regular choices but preserves order-dependent options", () => {
  const regular = makeQuestion("reg", {
    options: { A: "北京", B: "上海", C: "广州", D: "深圳" },
    answers: ["C"],
  });
  assert.equal(shouldPreserveOptionOrder(regular), false);
  const shuffled = buildDisplayOptions(regular, true, 1);
  assert.equal(shuffled.shuffled, true);
  assert.deepEqual(shuffled.options.map((o) => o.displayKey), ["A", "B", "C", "D"]);
  const correctDisplay = shuffled.options.find((o) => o.originalKey === "C");
  assert.equal(correctDisplay?.text, "广州");
  assert.equal(evaluateMemoryAnswer(regular, [correctDisplay.originalKey]), true);

  const aboveAll = makeQuestion("above", {
    options: { A: "甲", B: "乙", C: "丙", D: "以上都对" },
    answers: ["D"],
  });
  assert.equal(shouldPreserveOptionOrder(aboveAll), true);
  assert.equal(buildDisplayOptions(aboveAll, true, 1).shuffled, false);

  const letterRef = makeQuestion("ref", {
    options: { A: "速度", B: "质量", C: "A和B都正确", D: "都不正确" },
    answers: ["C"],
  });
  assert.equal(shouldPreserveOptionOrder(letterRef), true);
  assert.equal(buildDisplayOptions(letterRef, true, 1).shuffled, false);

  const tf = makeQuestion("tf", { type: "true_false", options: { A: "正确", B: "错误" }, answers: ["A"] });
  assert.equal(shouldPreserveOptionOrder(tf), true);
});

test("restoreMemoryDeck preserves progress by question.id even when bank adds or removes questions", () => {
  const originalBank = makeBank(6);
  let deck = createMemoryDeck(originalBank, { batchSize: 4 });
  deck = recordMemoryOutcome(deck, "correct"); // q1 mastered
  deck = recordMemoryOutcome(deck, "wrong"); // q2 lapsed

  const serialized = JSON.stringify(deck);
  // Bank updated: q3 removed, q7 & q8 added, q1 text edited
  const updatedBank = [
    makeQuestion("q1", { question: "修正后的题干" }),
    makeQuestion("q2"),
    makeQuestion("q4"),
    makeQuestion("q5"),
    makeQuestion("q6"),
    makeQuestion("q7"),
    makeQuestion("q8"),
  ];
  const restored = restoreMemoryDeck(serialized, updatedBank);
  assert.ok(restored);
  assert.equal(restored.mastery.q1.level, 2);
  assert.equal(restored.mastery.q2.lapses, 1);
  assert.equal(restored.queue.includes("q3"), false);
  assert.equal(restoreMemoryDeck({ version: 1 }, updatedBank), null);
});

test("skim mode advances cleanly and switching back to recall restores unmastered batch cards", () => {
  const bank = makeBank(5);
  let deck = createMemoryDeck(bank, { batchSize: 3, mode: "skim" });
  deck = advanceSkimCard(deck, false); // q1 glanced
  deck = advanceSkimCard(deck, true); // q2 marked weak
  assert.equal(deck.mastery.q2.lapses, 1);
  assert.equal(deck.queue.length, 1);

  deck = switchDeckMode(deck, "recall", bank);
  assert.equal(deck.mode, "recall");
  assert.equal(deck.queue.length, 3);
  assert.deepEqual([...deck.queue].sort(), ["q1", "q2", "q3"]);
});
