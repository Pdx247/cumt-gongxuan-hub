import assert from "node:assert/strict";
import { test } from "node:test";
import { matchCourseBanks, normalizeCourseTitle, scoreCourseMatch } from "./course-match.ts";

const sampleBanks = [
  { slug: "lunyu", course: "《论语》中的人生智慧与自我管理", questionCount: 200 },
  { slug: "comm", course: "有效沟通技巧", questionCount: 150 },
  { slug: "europe", course: "欧洲文明的现代历程", questionCount: 180 },
  { slug: "energy", course: "能源中国_章节测验题库", questionCount: 120 },
  { slug: "chuangye-base", course: "创新创业基础（中国青年政治学院）", questionCount: 300 },
  { slug: "patent", course: "创新发明与专利实务", questionCount: 210 },
  { slug: "art-phil", course: "艺术哲学：美是如何诞生的", questionCount: 140 },
  { slug: "art-app", course: "美术鉴赏", questionCount: 160 },
  { slug: "garden", course: "园林艺术概论", questionCount: 190 },
  { slug: "leadership", course: "创新创业领导力", questionCount: 170 },
  { slug: "management", course: "创业管理概论", questionCount: 130 },
  { slug: "pop-music", course: "中国流行音乐鉴赏", questionCount: 110 },
  { slug: "geo-up", course: "中国历史人文地理（上）", questionCount: 90 },
  { slug: "geo-down", course: "中国历史人文地理（下）", questionCount: 95 },
];

test("normalizeCourseTitle strips noise prefixes, suffixes, and punctuation", () => {
  assert.equal(normalizeCourseTitle("创新、发明与专利实务"), "创新发明与专利实务");
  assert.equal(normalizeCourseTitle("能源中国_章节测验题库"), "能源中国");
  assert.equal(normalizeCourseTitle("【网络班】超星尔雅《论语》中的人生智慧与自我管理"), "论语中的人生智慧与自我管理");
  assert.equal(normalizeCourseTitle("创新创业基础（中国青年政治学院）", true), "创新创业基础");
  assert.equal(normalizeCourseTitle("中国历史人文地理（上）", true), "中国历史人文地理上");
});

test("matches exact, punctuation-variant, suffix-variant, and transposed course names", () => {
  assert.equal(matchCourseBanks("《论语》中的人生智慧与自我管理", sampleBanks)[0]?.bank.slug, "lunyu");
  assert.equal(matchCourseBanks("创新、发明与专利实务", sampleBanks)[0]?.bank.slug, "patent");
  assert.equal(matchCourseBanks("能源中国", sampleBanks)[0]?.bank.slug, "energy");
  assert.equal(matchCourseBanks("创新创业基础", sampleBanks)[0]?.bank.slug, "chuangye-base");

  const transposed = matchCourseBanks("创业创新领导力", sampleBanks);
  assert.equal(transposed.length, 1);
  assert.equal(transposed[0].bank.slug, "leadership");
  assert.equal(transposed[0].exact, false);
  assert.ok(transposed[0].score >= 0.78);

  const subtitle = matchCourseBanks("艺术哲学", sampleBanks);
  assert.equal(subtitle[0]?.bank.slug, "art-phil");
  assert.equal(subtitle[0]?.exact, false);
});

test("avoids false positives across similar but distinct courses", () => {
  assert.deepEqual(matchCourseBanks("音乐鉴赏", sampleBanks), []);
  assert.deepEqual(matchCourseBanks("艺术鉴赏", sampleBanks), []);
  assert.deepEqual(matchCourseBanks("创业创新执行力", sampleBanks), []);
  assert.deepEqual(matchCourseBanks("大学生创业导论", sampleBanks), []);
  assert.equal(scoreCourseMatch("化学与中国文明", "化学与人类文明"), 0);
  assert.equal(scoreCourseMatch("物理学与人类文明", "前进中的物理学与人类文明"), 0);
  assert.equal(scoreCourseMatch("人工智能", "人工智能与信息社会"), 0);
  assert.equal(scoreCourseMatch("中国历史人文地理（上）", "中国历史人文地理（下）"), 0);
  assert.equal(matchCourseBanks("中国历史人文地理（上）", sampleBanks).map((item) => item.bank.slug).join(","), "geo-up");
  assert.equal(matchCourseBanks("中国历史人文地理（下）", sampleBanks).map((item) => item.bank.slug).join(","), "geo-down");
});

test("ranks higher-scoring and larger banks first when multiple banks match", () => {
  const candidates = [
    { slug: "a", course: "能源中国（复习版）", questionCount: 50 },
    { slug: "b", course: "能源中国", questionCount: 80 },
    { slug: "c", course: "能源中国_章节测验题库", questionCount: 120 },
  ];
  const result = matchCourseBanks("能源中国", candidates);
  assert.deepEqual(result.map((entry) => entry.bank.slug), ["c", "b", "a"]);
});
