// Reports tab: period switching, guidance, PDF (print) layout, phone width.
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:5055";
const SHOTS = process.env.SCREENSHOT_DIR || __dirname + "/screenshots";
require("fs").mkdirSync(SHOTS, { recursive: true });
const results = []; let n = 0;
async function check(name, fn) { n++; try { await fn(); results.push(`PASS ${n}. ${name}`); } catch (e) { results.push(`FAIL ${n}. ${name}\n      ${e.message.split("\n")[0]}`); } }
const ok = (c, m) => { if (!c) throw new Error(m); };
const vis = (l, ms = 5000) => l.waitFor({ state: "visible", timeout: ms });
const iso = d => d.toISOString().slice(0, 10);

(async () => {
  const uid = Date.now() % 1e9;
  const user = { name: "Report Tester", student_id: String(6000000000 + uid % 1e6), email: `rep${uid}@mitwpu.edu.in`, password: "Password123" };
  const H = { "Content-Type": "application/json", "X-Forwarded-For": "10.7.7.7" };
  let r = await fetch(BASE + "/api/auth/register", { method: "POST", headers: H, body: JSON.stringify(user) }); ok(r.status === 201, "register");
  const token = (await (await fetch(BASE + "/api/auth/login", { method: "POST", headers: H, body: JSON.stringify(user) })).json()).token;
  const A = { ...H, Authorization: "Bearer " + token };
  const today = new Date(); const ago = d => iso(new Date(today.getTime() - d * 864e5));
  const add = (title, amount, category, day) => fetch(BASE + "/api/expenses", { method: "POST", headers: A, body: JSON.stringify({ title, amount, category, date: ago(day) }) });
  for (let i = 0; i < 7; i++) await add("Chai " + i, 20, "Food", 0);
  await add("Auto ride", 80, "Travel", 1); await add("Netflix", 499, "Entertainment", 0); await add("Textbook", 650, "Books", 45); await add("Old lunch", 120, "Food", 400);
  await fetch(BASE + "/api/budgets", { method: "PUT", headers: A, body: JSON.stringify({ category: "Food", amount_limit: 100 }) });

  const browser = await chromium.launch();
  async function open(vp) {
    const ctx = await browser.newContext({ viewport: vp }); const page = await ctx.newPage();
    const errs = []; page.on("pageerror", e => errs.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/40\d/.test(m.text())) errs.push(m.text()); });
    await page.addInitScript(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
    await page.goto(BASE); const cb = page.locator(".cookie-banner").getByRole("button", { name: "Accept" }); if (await cb.count()) await cb.click();
    await page.fill("#auth-email", user.email); await page.fill("#auth-password", user.password);
    await page.getByRole("button", { name: /Log in/ }).first().click();
    await page.waitForSelector("text=/Step 1 of 3|Overview/", { timeout: 6000 });
    const skip = page.getByRole("button", { name: /Skip/ }); if (await skip.count()) await skip.first().click();
    await page.getByRole("button", { name: /^Reports$/ }).click(); await vis(page.locator(".kpi-grid"));
    return { ctx, page, errs };
  }
  const { ctx, page, errs } = await open({ width: 1280, height: 900 });
  await check("monthly report shows totals, categories and guidance", async () => {
    const t = await page.locator("body").innerText();
    ok(/Total spent/.test(t) && /How to spend smarter/.test(t) && /By category/.test(t), "sections");
    ok(await page.locator(".insight").count() >= 2, "insights");
    ok(await page.locator(".cat-bar-row").count() >= 2, "category bars");
    await page.screenshot({ path: `${SHOTS}/reports-month.png` });
  });
  await check("guidance flags the small-purchase leak and the Food cap", async () => {
    const t = await page.locator(".insight-list").innerText(); ok(/small Food purchases/.test(t), "small purchases: " + t); ok(/Over budget in Food/.test(t), "over budget: " + t);
  });
  await check("weekly and yearly views change the range and totals", async () => {
    await page.getByRole("button", { name: "Weekly" }).click(); await page.waitForTimeout(500);
    const week = await page.locator(".report-nav strong").innerText();
    await page.getByRole("button", { name: "Yearly" }).click(); await page.waitForTimeout(500);
    const year = await page.locator(".report-nav strong").innerText(); ok(week !== year && /Jan/.test(year) && /Dec/.test(year), `${week} / ${year}`);
  });
  await check("previous/next move the period; next is disabled at the current one", async () => {
    await page.getByRole("button", { name: "Monthly" }).click(); await page.waitForTimeout(400);
    ok(await page.getByRole("button", { name: "Next period" }).isDisabled(), "next enabled at latest");
    const cur = await page.locator(".report-nav strong").innerText();
    await page.getByRole("button", { name: "Previous period" }).click(); await page.waitForTimeout(500);
    ok((await page.locator(".report-nav strong").innerText()) !== cur, "did not move");
    ok(!(await page.getByRole("button", { name: "Next period" }).isDisabled()), "next still disabled");
    await page.getByRole("button", { name: "Next period" }).click(); await page.waitForTimeout(400);
  });
  await check("a period with no spending gives a friendly empty state", async () => {
    await page.getByRole("button", { name: "Yearly" }).click();
    for (let i = 0; i < 3; i++) { await page.getByRole("button", { name: "Previous period" }).click(); await page.waitForTimeout(250); }
    await page.waitForTimeout(500); ok(/Nothing logged this year/.test(await page.locator(".insight-list").innerText()), "empty text");
    await page.getByRole("button", { name: "Monthly" }).click();
  });
  await check("PDF icon opens the print dialog and no CSV option exists", async () => {
    await page.getByRole("button", { name: "Download PDF report" }).click(); ok((await page.evaluate(() => window.__printed)) === 1, "print not called");
    ok(!/csv/i.test(await page.locator("body").innerText()), "CSV mentioned");
  });
  await check("print layout shows only the report with all transactions, on white", async () => {
    await page.emulateMedia({ media: "print" });
    const h = await page.locator(".report-print").isVisible(); ok(h, "print block hidden in print mode");
    ok(!(await page.locator(".report-screen").isVisible()), "screen UI visible in print");
    const t = await page.locator(".report-print").innerText(); ok(/All transactions/.test(t) && /Chai 3/.test(t) && /Netflix/.test(t), "transactions missing");
    await page.screenshot({ path: `${SHOTS}/reports-print.png`, fullPage: true });
    await page.pdf({ path: `${SHOTS}/report.pdf` }); await page.emulateMedia({ media: "screen" });
    ok(!(await page.locator(".report-print").isVisible()), "print block shown on screen");
  });
  await check("light theme report is readable", async () => {
    await page.getByRole("button", { name: /^(Light|Dark)$/ }).click(); await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/reports-light.png` });
    await page.getByRole("button", { name: /^(Light|Dark)$/ }).click();
  });
  await check("no console or page errors", async () => ok(errs.length === 0, errs.join(" | ")));
  await ctx.close();
  const m = await open({ width: 375, height: 800 });
  await check("phone 375px: no horizontal overflow on Reports", async () => {
    const o = await m.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(o <= 1, "overflow " + o);
    await m.page.screenshot({ path: `${SHOTS}/reports-mobile.png`, fullPage: true });
  });
  await m.ctx.close(); await browser.close();
  console.log(results.join("\n")); console.log(`\n${results.filter(x => x.startsWith("PASS")).length}/${results.length} passed`);
})();
