import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMockExamPaper, shuffleMockQuestionOptions } from "./mock-exam.ts";

const make = (prefix, type, count, answers = ["A"]) =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}-${i + 1}`, type, answers }));

test("picks 40 single, 20 multiple, 20 true_false in strict order when bank has surplus", () => {
  const bank = [
    ...make("tf", "true_false", 30),
    ...make("fb", "fill_blank", 15),
    ...make("mc", "multiple_choice", 28),
    ...make("sa", "short_answer", 10),
    ...make("sc", "single_choice", 60),
  ];
  const { questions, counts } = buildMockExamPaper(bank);
  assert.deepEqual(counts, { single_choice: 40, multiple_choice: 20, true_false: 20 });
  assert.equal(questions.length, 80);
  assert.ok(questions.slice(0, 40).every((q) => q.type === "single_choice"));
  assert.ok(questions.slice(40, 60).every((q) => q.type === "multiple_choice"));
  assert.ok(questions.slice(60, 80).every((q) => q.type === "true_false"));
  assert.equal(new Set(questions.map((q) => q.id)).size, 80);
});

test("takes all available questions when a type has fewer than quota (e.g. 17 multiple_choice)", () => {
  const bank = [
    ...make("sc", "single_choice", 50),
    ...make("mc", "multiple_choice", 17),
    ...make("tf", "true_false", 8),
  ];
  const { questions, counts } = buildMockExamPaper(bank);
  assert.deepEqual(counts, { single_choice: 40, multiple_choice: 17, true_false: 8 });
  assert.equal(questions.length, 65);
  assert.ok(questions.slice(0, 40).every((q) => q.type === "single_choice"));
  assert.ok(questions.slice(40, 57).every((q) => q.type === "multiple_choice"));
  assert.ok(questions.slice(57, 65).every((q) => q.type === "true_false"));
});

test("prefers questions with reference answers when down-sampling above quota", () => {
  const bank = [
    ...make("pending", "single_choice", 10, []),
    ...make("graded", "single_choice", 40, ["A"]),
  ];
  const { questions } = buildMockExamPaper(bank);
  assert.equal(questions.length, 40);
  assert.ok(questions.every((q) => q.id.startsWith("graded-")));
});

test("handles bank missing one or all objective types cleanly", () => {
  const onlySingle = make("sc", "single_choice", 12);
  const res1 = buildMockExamPaper(onlySingle);
  assert.deepEqual(res1.counts, { single_choice: 12, multiple_choice: 0, true_false: 0 });
  assert.equal(res1.questions.length, 12);

  const onlyEssay = make("sa", "short_answer", 5);
  const res2 = buildMockExamPaper(onlyEssay);
  assert.deepEqual(res2.counts, { single_choice: 0, multiple_choice: 0, true_false: 0 });
  assert.equal(res2.questions.length, 0);
});

test("shuffles single & multiple choice options and remaps answers and optionKeyMap accurately", () => {
  const q = {
    id: "q-1",
    type: "multiple_choice",
    question: "苏州四大名园包括以下哪些？",
    options: { A: "沧浪亭", B: "狮子林", C: "拙政园", D: "圆明园" },
    answers: ["A", "B", "C"],
  };
  const shuffled = shuffleMockQuestionOptions(q, () => 0.37);
  assert.deepEqual(Object.keys(shuffled.options).sort(), ["A", "B", "C", "D"]);
  // Order must differ from original
  const sameOrder = Object.keys(q.options).every((k) => shuffled.options[k] === q.options[k]);
  assert.equal(sameOrder, false);
  // Every remapped answer points to the exact original answer texts
  const originalAnswerTexts = q.answers.map((k) => q.options[k]).sort();
  const shuffledAnswerTexts = shuffled.answers.map((k) => shuffled.options[k]).sort();
  assert.deepEqual(shuffledAnswerTexts, originalAnswerTexts);
  // Mapping back through optionKeyMap yields original answer keys
  const mappedBack = shuffled.answers.map((k) => shuffled.optionKeyMap[k]).sort();
  assert.deepEqual(mappedBack, q.answers);
});

test("preserves option order for true_false and order-dependent choice questions", () => {
  const tf = {
    id: "tf-1",
    type: "true_false",
    question: "颐和园是清代皇家园林。",
    options: { A: "正确", B: "错误" },
    answers: ["A"],
  };
  assert.deepEqual(shuffleMockQuestionOptions(tf).options, tf.options);

  const aboveAll = {
    id: "sc-above",
    type: "single_choice",
    question: "园林水系设计的要求包括？",
    options: { A: "自成系统", B: "主次分明", C: "疏水之去由", D: "以上都是" },
    answers: ["D"],
  };
  assert.deepEqual(shuffleMockQuestionOptions(aboveAll).options, aboveAll.options);
});
