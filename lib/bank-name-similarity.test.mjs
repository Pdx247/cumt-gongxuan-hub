import test from "node:test";
import assert from "node:assert/strict";
import { findSimilarBanks, normalizeCourseTitle } from "./bank-name-similarity.ts";

const SAMPLE_BANKS = [
  { slug: "b1", course: "园林艺术概论", questionCount: 256, sourceFile: "a.docx", generatedAt: "2026-11-26" },
  { slug: "b2", course: "创新发明与专利实务", questionCount: 255, sourceFile: "b.docx", generatedAt: "2026-11-26" },
  { slug: "b3", course: "中国近现代史纲要", questionCount: 410, sourceFile: "c.json", generatedAt: "2026-11-26" },
  { slug: "b4", course: "影视鉴赏", questionCount: 180, sourceFile: "d.pdf", generatedAt: "2026-11-26" },
];

test("normalizeCourseTitle strips noise words, years, and punctuation", () => {
  assert.equal(normalizeCourseTitle("2026 园林艺术概论（期末复习题库）.pdf"), "园林艺术概论");
  assert.equal(normalizeCourseTitle("超星尔雅学习通-创新、发明与专利实务网课答案"), "创新发明与专利实务");
});

test("findSimilarBanks catches exact, noise-suffixed, contained, and typo titles", () => {
  const exact = findSimilarBanks("园林艺术概论（期末题库）", SAMPLE_BANKS);
  assert.equal(exact[0]?.bank.slug, "b1");
  assert.equal(exact[0]?.exact, true);

  const contained = findSimilarBanks("园林艺术", SAMPLE_BANKS);
  assert.equal(contained[0]?.bank.slug, "b1");
  assert.equal(contained[0]?.exact, false);

  const punct = findSimilarBanks("创新、发明与专利实务", SAMPLE_BANKS);
  assert.equal(punct[0]?.bank.slug, "b2");
  assert.equal(punct[0]?.exact, true);

  const typo = findSimilarBanks("中国近代史纲要", SAMPLE_BANKS);
  assert.equal(typo[0]?.bank.slug, "b3");

  const unrelated = findSimilarBanks("人工智能导论", SAMPLE_BANKS);
  assert.equal(unrelated.length, 0);
});
