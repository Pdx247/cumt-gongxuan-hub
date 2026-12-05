// Run with Node.js, Playwright and Chromium installed in the course client:
// ip netns exec gx-course-ergp node assigned-ip-browser.cjs
// For a browser outside the VM, COURSE_CLIENT_PROXY must relay through that namespace.
// The test gateway returns X-Course-Test-Client from nginx's $remote_addr.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { chromium } = require("playwright");

const origin = "http://172.17.167.20:18081";
const clientIP = "172.17.171.2";
const slug = "course-b8b94551aeb01245";
const bankPage = "/banks/" + slug;
const api = "/api/ai";
const bankAPI = api + bankPage;
const runID = randomUUID();

function checkResponse(response) {
  const url = new URL(response.url());
  assert.equal(url.origin, origin);
  assert.equal(response.status(), 200, response.request().method() + " " + url.pathname);
  assert.equal(response.headers()["x-course-test-client"], clientIP, "web gateway observed a different client");
}

async function receive(page, method, path, action) {
  const [response] = await Promise.all([
    page.waitForResponse(res => res.request().method() === method && new URL(res.url()).pathname === path),
    action(),
  ]);
  checkResponse(response);
  return { data: await response.json(), request: response.request() };
}

// Read back committed state using the same browser session and origin as the UI.
async function getJSON(page, path) {
  return page.evaluate(async path => {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(path + " returned HTTP " + response.status);
    return response.json();
  }, path);
}

async function practice(page) {
  const before = await getJSON(page, bankAPI + "/my-progress");
  assert.equal(before.answered, 0);
  await page.getByRole("button", { name: /顺序练习/ }).click();
  await page.locator(".practice-screen .option-list button:visible").first().click();
  const { data, request } = await receive(page, "POST", bankAPI + "/attempts", () =>
    page.getByRole("button", { name: "提交答案", exact: true }).click());
  assert.equal(data.ok, true);
  const { questionId, choices } = request.postDataJSON();
  assert.ok(questionId && choices.length > 0);
  const after = await getJSON(page, bankAPI + "/my-progress");
  assert.equal(after.answered, before.answered + 1);
  assert.ok(after.practicedIds.includes(questionId));
  console.log("练习：进度 %d → %d，题目 %s", before.answered, after.answered, questionId);
}

async function mockExam(page) {
  await page.goto(origin + bankPage, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /模拟考试/ }).click();
  const dialog = page.locator(".mock-exam-screen");
  const answerSheet = dialog.locator("header").getByRole("button", { name: /答题卡.*\/80/ });
  await answerSheet.waitFor();
  for (let index = 0; index < 80; index++) {
    const option = dialog.locator(".option-list button").first();
    await option.click();
    if (index < 79) await dialog.getByRole("button", { name: "下一题" }).click();
  }
  assert.match(await answerSheet.innerText(), /80\s*\/\s*80/);
  const { data, request } = await receive(page, "POST", bankAPI + "/mock-exams", () =>
    dialog.getByRole("button", { name: "交卷", exact: true }).click());
  await page.getByRole("heading", { name: "模拟考试完成" }).waitFor();
  const submitted = request.postDataJSON();
  assert.equal(submitted.totalCount, 80);
  assert.equal(submitted.unansweredCount, 0);
  assert.equal(submitted.correctCount + submitted.wrongCount, submitted.gradableCount);
  assert.ok(submitted.gradableCount > 0);
  assert.equal(submitted.score, Math.round(100 * submitted.correctCount / submitted.gradableCount));
  const { records } = await getJSON(page, bankAPI + "/mock-exams");
  const record = records.find(row => row.id === data.record.id);
  assert.ok(record, "submitted exam missing from history");
  for (const field of Object.keys(submitted)) assert.equal(record[field], submitted[field], field);
  console.log("模考：%d 题，正确 %d，错误 %d，成绩 %d，记录 %s",
    record.totalCount, record.correctCount, record.wrongCount, record.score, record.id);
}

async function queryIssue(page) {
  const { data: list } = await receive(page, "GET", api + "/issues", () =>
    page.goto(origin + "/issues", { waitUntil: "domcontentloaded" }));
  assert.ok(list.items.length > 0, "expected a seeded Issue in the test database");
  const target = list.items[0];
  const link = page.getByRole("link", { name: target.title, exact: true });
  const { data } = await receive(page, "GET", api + "/issues/" + target.num, () => link.click());
  assert.equal(data.issue.id, target.id);
  assert.equal(data.issue.num, target.num);
  assert.equal(data.issue.title, target.title);
  assert.ok(Array.isArray(data.comments));
  await page.getByRole("heading").filter({ hasText: target.title }).waitFor();
  console.log("Issue：#%d %s，回复 %d 条", target.num, target.title, data.comments.length);
}

async function main() {
  console.log("run=%s gateway=%s client=%s", runID, origin, clientIP);
  const proxy = process.env.COURSE_CLIENT_PROXY;
  const browser = await chromium.launch({
    channel: process.env.COURSE_BROWSER_CHANNEL || undefined,
    proxy: proxy ? { server: proxy } : undefined,
  });
  try {
    const context = await browser.newContext({
      locale: "zh-CN", viewport: { width: 1400, height: 920 }, serviceWorkers: "block",
      extraHTTPHeaders: { "X-Course-Test-Run": runID },
    });
    await context.route("**/*", route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const home = await page.goto(origin, { waitUntil: "domcontentloaded" });
    checkResponse(home);
    assert.match(await page.title(), /公选课/);
    await page.getByRole("button", { name: "我知道了", exact: true }).click();
    // New user per run so progress starts at zero and exam history is independent.
    const email = "browser-" + runID + "@example.invalid";
    const status = await page.evaluate(async credentials => {
      const response = await fetch("/api/ai/auth/register", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(credentials),
      });
      return response.status;
    }, { email, name: "课程网络测试", password: randomUUID() });
    assert.equal(status, 200, "test account registration");
    await page.goto(origin + bankPage, { waitUntil: "domcontentloaded" });
    const me = await getJSON(page, api + "/auth/me");
    assert.equal(me.user.email, email);
    await practice(page);
    await mockExam(page);
    await queryIssue(page);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
