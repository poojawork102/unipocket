// Voice logging in a real browser. SpeechRecognition is faked, since headless Chromium has no microphone.
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:5055";
const SHOTS = process.env.SCREENSHOT_DIR || __dirname + "/screenshots";
require("fs").mkdirSync(SHOTS, { recursive: true });
const results = []; let n = 0;
async function check(name, fn) { n++; try { await fn(); results.push(`PASS ${n}. ${name}`); } catch (e) { results.push(`FAIL ${n}. ${name}\n      ${e.message.split("\n")[0]}`); } }
const ok = (c, m) => { if (!c) throw new Error(m); };
const vis = (l, ms = 5000) => l.waitFor({ state: "visible", timeout: ms });

const FAKE = () => {
  window.__mic = { text: "", error: null };
  class Fake {
    start() {
      setTimeout(() => {
        if (window.__mic.error) { this.onerror && this.onerror({ error: window.__mic.error }); this.onend && this.onend(); return; }
        const mk = (t, f) => { const r = [{ transcript: t }]; r.isFinal = f; return r; };
        this.onresult && this.onresult({ resultIndex: 0, results: [mk(window.__mic.text, false)] });
        this.onresult && this.onresult({ resultIndex: 0, results: [mk(window.__mic.text, true)] });
        this.onend && this.onend();
      }, 150);
    }
    stop() {} abort() {}
  }
  window.SpeechRecognition = Fake;
};

(async () => {
  const browser = await chromium.launch();
  const uid = Date.now() % 1e9;
  const user = { name: "Voice Tester", student_id: String(4000000000 + uid % 1e6), email: `voice${uid}@mitwpu.edu.in`, password: "Password123" };
  const r = await fetch(BASE + "/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.9.9.9" }, body: JSON.stringify(user) });
  ok(r.status === 201, "register " + r.status);

  async function open(vp, withMic = true) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", e => errs.push(e.message));
    page.on("console", m => { if (m.type() === "error" && !/40\d|429/.test(m.text())) errs.push(m.text()); });
    if (withMic) await page.addInitScript(FAKE);
    else await page.addInitScript(() => { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; });
    await page.goto(BASE);
    const cb = page.locator(".cookie-banner").getByRole("button", { name: "Accept" }); if (await cb.count()) await cb.click();
    await page.fill("#auth-email", user.email); await page.fill("#auth-password", user.password);
    await page.getByRole("button", { name: /Log in/ }).first().click();
    await page.waitForSelector("text=/Step 1 of 3|Overview/", { timeout: 6000 });
    const skip = page.getByRole("button", { name: /Skip/ }); if (await skip.count()) await skip.first().click();
    await vis(page.getByRole("button", { name: /^Transactions$/ }));
    await page.locator(".chat-floating-btn").click(); await vis(page.locator(".chat-floating-drawer"));
    return { ctx, page, errs };
  }
  const say = async (page, text) => { await page.evaluate(t => { window.__mic.text = t; window.__mic.error = null; }, text); await page.getByRole("button", { name: "Speak an expense" }).click(); };

  const { ctx, page, errs } = await open({ width: 1280, height: 900 });
  await check("mic button is shown when the browser supports speech", async () => vis(page.getByRole("button", { name: "Speak an expense" })));
  await check("speaking shows a confirm card with amount, title, category, and saves nothing yet", async () => {
    await say(page, "I spent 250 on lunch");
    const card = page.locator(".draft-card").first(); await vis(card);
    const t = await card.innerText(); ok(/250/.test(t) && /Lunch/.test(t), t);
    ok((await card.locator("select").inputValue()) === "Food", "category Food");
    await page.getByRole("button", { name: /^Transactions$/ }).click();
    ok(await page.locator(".ledger-row", { hasText: "Lunch" }).count() === 0, "saved before confirm");
    await page.screenshot({ path: `${SHOTS}/voice-confirm.png` });
  });
  await check("Log it saves the expense and marks the card Logged", async () => {
    await page.locator(".draft-card").first().getByRole("button", { name: "Log it" }).click();
    await vis(page.locator(".draft-done", { hasText: "Logged" })); await vis(page.locator(".ledger-row", { hasText: "Lunch" }));
  });
  await check("category can be changed on the card before logging", async () => {
    await say(page, "paid 60 for auto yesterday");
    const card = page.locator(".draft-card").nth(1); await vis(card);
    await card.locator("select").selectOption("Other");
    await card.getByRole("button", { name: "Log it" }).click();
    await vis(page.locator(".ledger-row", { hasText: "Auto" }));
    ok(await page.locator(".ledger-row", { hasText: "Auto" }).innerText().then(t => /Other/.test(t)), "category not Other");
  });
  await check("Cancel discards the draft without saving", async () => {
    await say(page, "spent 999 on netflix");
    const card = page.locator(".draft-card").nth(2); await vis(card);
    await card.getByRole("button", { name: "Cancel" }).click(); await vis(card.locator(".draft-done", { hasText: "Cancelled" }));
    ok(await page.locator(".ledger-row", { hasText: "999" }).count() === 0, "saved after cancel");
  });
  await check("a spoken question gets a normal answer, not a draft", async () => {
    const before = await page.locator(".draft-card").count();
    await say(page, "how are my budgets"); await page.waitForTimeout(800);
    ok(await page.locator(".draft-card").count() === before, "draft created for a question");
  });
  await check("typing the same sentence also produces a draft", async () => {
    await page.getByLabel("Message Pocky").fill("bought books for 300"); await page.getByRole("button", { name: "Ask" }).click();
    await vis(page.locator(".draft-card", { hasText: "300" }).last());
  });
  await check("mic permission denied shows a helpful message", async () => {
    await page.evaluate(() => { window.__mic.error = "not-allowed"; });
    await page.getByRole("button", { name: "Speak an expense" }).click();
    await vis(page.locator(".chat-bubble", { hasText: "Microphone access is blocked" }));
  });
  await check("no uncaught errors on desktop", async () => ok(errs.length === 0, errs.join(" | ")));
  await ctx.close();

  const m = await open({ width: 375, height: 700 });
  await check("mobile: voice flow fits a 375px screen with no horizontal overflow", async () => {
    await say(m.page, "spent 120 on swiggy");
    await vis(m.page.locator(".draft-card").first());
    const o = await m.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(o <= 1, "overflow " + o);
    const box = await m.page.locator(".chat-floating-drawer").boundingBox(); ok(box.x >= 0 && box.x + box.width <= 376, "drawer off-screen");
    await m.page.screenshot({ path: `${SHOTS}/voice-mobile.png` });
  });
  await m.ctx.close();

  const nm = await open({ width: 1280, height: 900 }, false);
  await check("browsers without speech support: no mic button, typing still works", async () => {
    ok(await nm.page.getByRole("button", { name: "Speak an expense" }).count() === 0, "mic shown");
    await nm.page.getByLabel("Message Pocky").fill("paid 40 for chai"); await nm.page.getByRole("button", { name: "Ask" }).click();
    await vis(nm.page.locator(".draft-card").first());
  });
  await nm.ctx.close(); await browser.close();
  console.log(results.join("\n")); console.log(`\n${results.filter(x => x.startsWith("PASS")).length}/${results.length} passed`);
})();
