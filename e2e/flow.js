const { chromium } = require("playwright");

const BASE = process.env.BASE_URL || "http://localhost:5055";
const SHOTS = process.env.SCREENSHOT_DIR || __dirname + "/screenshots";
require("fs").mkdirSync(SHOTS, { recursive: true });
let step = 0;
const results = [];

async function check(name, fn) {
  step++;
  try {
    await fn();
    results.push(`PASS ${step}. ${name}`);
  } catch (e) {
    results.push(`FAIL ${step}. ${name}\n      ${e.message.split("\n")[0]}`);
    throw e;
  }
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on("dialog", d => d.accept());
  const consoleErrors = [];
  page.on("pageerror", e => consoleErrors.push(e.message));
  const expect = async (locator, ms = 5000) => locator.waitFor({ state: "visible", timeout: ms });

  try {
    await page.goto(BASE);
    await page.locator(".cookie-banner").getByRole("button", { name: "Accept" }).click();

    await check("signup: email format hint is shown", async () => {
      await page.getByRole("button", { name: /Create an account/ }).click();
      await expect(page.getByText("Format: yourname@mitwpu.edu.in"));
    });

    await check("signup: rejects gmail address, weak password and mismatched confirm inline", async () => {
      await page.fill("#auth-name", "Riya Sharma");
      await page.fill("#auth-student-id", "1032230001");
      await page.fill("#auth-email", "riya@gmail.com");
      await page.fill("#auth-password", "short");
      await page.fill("#auth-confirm-password", "different");
      await page.getByRole("button", { name: /Create account/ }).click();
      await expect(page.locator(".field-error", { hasText: "Use the format yourname@mitwpu.edu.in" }));
      await expect(page.locator(".field-error", { hasText: "At least 8 characters" }));
      await expect(page.locator(".field-error", { hasText: "Passwords don't match" }));
    });

    await check("signup: valid details show 'Account created' popup", async () => {
      await page.fill("#auth-email", "Riya.Sharma@mitwpu.edu.in");
      await page.fill("#auth-password", "Password123");
      await page.fill("#auth-confirm-password", "Password123");
      await page.getByRole("button", { name: /Create account/ }).click();
      await expect(page.getByRole("dialog").getByText("Account created!")); await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/01-account-created.png` });
    });

    await check("signup: duplicate email is reported on the email field", async () => {
      await page.getByRole("button", { name: /Go to login/ }).click();
      await page.getByRole("button", { name: /Create an account/ }).click();
      await page.fill("#auth-name", "Riya Again");
      await page.fill("#auth-student-id", "1032230099");
      await page.fill("#auth-email", "riya.sharma@mitwpu.edu.in");
      await page.fill("#auth-password", "Password123");
      await page.fill("#auth-confirm-password", "Password123");
      await page.getByRole("button", { name: /Create account/ }).click();
      await expect(page.locator(".field-error", { hasText: "already exists" }));
      await page.getByRole("button", { name: /Already registered/ }).click();
    });

    await check("login: wrong password shows an error", async () => {
      await page.fill("#auth-email", "riya.sharma@mitwpu.edu.in");
      await page.fill("#auth-password", "WrongPass1");
      await page.getByRole("button", { name: /^Log in$/ }).click();
      await expect(page.getByText("Incorrect email or password"));
    });

    await check("login: correct password opens setup step 1 with default categories", async () => {
      await page.fill("#auth-password", "Password123");
      await page.getByRole("button", { name: /^Log in$/ }).click();
      await expect(page.getByText("Step 1 of 3: Spending categories"));
      for (const name of ["Food", "Travel", "Books", "Entertainment", "Other"]) {
        await expect(page.locator(".category-name", { hasText: new RegExp(`^${name}$`) }));
      }
      await page.screenshot({ path: `${SHOTS}/02-setup-step1.png` });
    });

    await check("setup step 1: add, rename and delete categories", async () => {
      await page.fill("#new-category", "Hostel Rent");
      await page.getByRole("button", { name: "Add category" }).click();
      await expect(page.locator(".category-name", { hasText: "Hostel Rent" }));
      await page.getByRole("button", { name: "Rename Hostel Rent" }).click();
      await page.getByRole("textbox", { name: "Rename Hostel Rent" }).fill("Rent");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.locator(".category-name", { hasText: /^Rent$/ }));
      await page.getByRole("button", { name: "Delete Books" }).click();
      await page.locator(".category-name", { hasText: /^Books$/ }).waitFor({ state: "detached" });
    });

    await check("setup: stepper bubbles navigate directly (1 → 3 → 1 → 2)", async () => {
      await page.getByRole("button", { name: "Step 3: Review" }).click();
      await expect(page.getByText("Step 3 of 3: Review"));
      await page.getByRole("button", { name: "Step 1: Categories" }).click();
      await expect(page.getByText("Step 1 of 3"));
      await page.getByRole("button", { name: "Step 2: Budgets" }).click();
      await expect(page.getByText("Step 2 of 3: Monthly budgets"));
    });

    await check("setup step 2: invalid budget is rejected, valid ones saved on Next", async () => {
      const foodInput = page.locator(".budget-input-row", { hasText: "Food" }).locator("input");
      await foodInput.fill("-5");
      await page.getByRole("button", { name: /Next: Review/ }).click();
      await expect(page.locator(".form-error", { hasText: "positive amount for Food" }));
      await foodInput.fill("3000");
      await page.locator(".budget-input-row", { hasText: "Rent" }).locator("input").fill("8000");
      await page.screenshot({ path: `${SHOTS}/03-setup-step2.png` });
      await page.getByRole("button", { name: /Next: Review/ }).click();
      await expect(page.getByText("Step 3 of 3: Review"));
      await expect(page.locator(".review-table", { hasText: "₹11,000" }));
    });

    await check("setup: Back keeps the saved values", async () => {
      await page.getByRole("button", { name: "← Back" }).click();
      const value = await page.locator(".budget-input-row", { hasText: "Food" }).locator("input").inputValue();
      if (value !== "3000") throw new Error(`Food budget was ${value}`);
      await page.getByRole("button", { name: /Next: Review/ }).click();
      await page.screenshot({ path: `${SHOTS}/04-setup-review.png` });
    });

    await check("setup: Finish lands on the dashboard", async () => {
      await page.getByRole("button", { name: "Finish setup" }).click();
      await expect(page.getByRole("button", { name: /Transactions & Ledger/ }));
    });

    await check("REGRESSION: logging an expense stays on the app (does not return to setup)", async () => {
      await page.getByRole("button", { name: /Transactions & Ledger/ }).click();
      await page.getByPlaceholder("e.g. Chai, Zomato lunch").fill("Zomato lunch");
      const category = await page.locator("form select.nb-select").first().inputValue();
      if (category !== "Food") throw new Error(`auto-detected category was ${category}`);
      await page.getByPlaceholder("0.00").fill("250");
      await page.getByRole("button", { name: /Log Expense Record/ }).click();
      await expect(page.locator(".ledger-row", { hasText: "Zomato lunch" }));
      if (await page.getByText(/Step \d of 3/).count()) throw new Error("setup wizard reappeared");
    });

    await check("quick expense + UNDO toast", async () => {
      await page.locator(".quick-preset-btn", { hasText: "Chai" }).first().click();
      await expect(page.locator(".ledger-row", { hasText: "Chai" }));
      await page.locator(".toast-item", { hasText: "for Chai" }).getByRole("button", { name: "UNDO" }).click();
      await page.locator(".ledger-row", { hasText: "Chai" }).waitFor({ state: "detached" });
    });

    await check("edit an expense inline", async () => {
      await page.getByRole("button", { name: "Edit Zomato lunch" }).click();
      await page.getByRole("spinbutton", { name: "Amount" }).fill("3500");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.locator(".ledger-row", { hasText: "-₹3500.00" }));
    });

    await check("budget breach banner appears when Food goes over ₹3000", async () => {
      await expect(page.locator(".alert-banner", { hasText: "Over budget in: Food" }));
      await page.screenshot({ path: `${SHOTS}/05-ledger.png` });
    });

    await check("reload keeps the session and does not show setup", async () => {
      await page.reload();
      await expect(page.getByRole("button", { name: /Transactions & Ledger/ }));
      if (await page.getByText(/Step \d of 3/).count()) throw new Error("setup wizard reappeared after reload");
    });

    await check("budgets tab: meters, edit cap, remove cap", async () => {
      await page.getByRole("button", { name: /Budgets & Savings/ }).click();
      await expect(page.getByText("₹3500 / ₹3000"));
      await page.getByRole("button", { name: "Remove Rent budget" }).click();
      await page.getByText("₹0 / ₹8000").waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Edit Food budget" }).click();
      await page.getByPlaceholder("Monthly cap (₹)").fill("5000");
      await page.getByRole("button", { name: "Apply Budget Cap" }).click();
      await expect(page.getByText("₹3500 / ₹5000"));
    });

    await check("budgets tab: manage categories later (delete moves expenses to Other)", async () => {
      await page.getByRole("button", { name: "Delete Food" }).click();
      await expect(page.locator(".toast-item", { hasText: "moved to 'Other'" }));
      await page.getByRole("button", { name: /Transactions & Ledger/ }).click();
      await expect(page.locator(".ledger-row", { hasText: "Other" }));
      await page.getByRole("button", { name: /Budgets & Savings/ }).click();
    });

    await check("savings: create, deposit, over-deposit rejected, withdraw, delete", async () => {
      await page.getByPlaceholder("Goal (e.g. Laptop, Trip)").fill("Laptop");
      await page.getByPlaceholder("Target (₹)").fill("1000");
      await page.getByRole("button", { name: "Create" }).click();
      const amount = page.getByRole("spinbutton", { name: "Amount for Laptop" });
      await amount.fill("400");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.locator(".jar-card", { hasText: "₹400 / ₹1000" }));
      await amount.fill("700");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.locator(".toast-item.error", { hasText: "600.00 left" }));
      await amount.fill("100");
      await page.getByRole("button", { name: "Withdraw" }).click();
      await expect(page.locator(".jar-card", { hasText: "₹300 / ₹1000" }));
      await page.screenshot({ path: `${SHOTS}/06-budgets.png`, fullPage: true });
      await page.getByRole("button", { name: "Delete Laptop goal" }).click();
      await page.locator(".jar-card").waitFor({ state: "detached" });
    });

    await check("coach chat answers from real data", async () => {
      await page.locator(".chat-floating-btn").click();
      await page.getByPlaceholder("Ask Pocky anything").fill("how much have I spent");
      await page.getByRole("button", { name: "Ask" }).click();
      await expect(page.locator(".chat-bubble.ai", { hasText: "₹3,500 so far this month" }));
      await page.locator(".chat-drawer-header button").click();
    });

    await check("profile: rejects non-college email, saves name", async () => {
      await page.getByRole("button", { name: /Profile/ }).click();
      await page.fill("#profile-email", "riya@gmail.com");
      await page.getByRole("button", { name: "Save profile" }).click();
      await expect(page.locator(".toast-item.error", { hasText: "yourname@mitwpu.edu.in" }));
      await page.fill("#profile-email", "riya.sharma@mitwpu.edu.in");
      await page.fill("#profile-name", "Riya S Sharma");
      await page.getByRole("button", { name: "Save profile" }).click();
      await expect(page.getByText("WELCOME, RIYA S SHARMA"));
    });

    await check("profile: change password needs the current one", async () => {
      await page.getByPlaceholder("Current password").fill("WrongPass1");
      await page.getByPlaceholder(/New password \(8\+/).fill("NewPass456");
      await page.getByPlaceholder("Confirm new password").fill("NewPass456");
      await page.getByRole("button", { name: "Change password" }).click();
      await expect(page.locator(".toast-item.error", { hasText: "Current password is incorrect" }));
      await page.getByPlaceholder("Current password").fill("Password123");
      await page.getByRole("button", { name: "Change password" }).click();
      await expect(page.locator(".toast-item", { hasText: "Password changed" }));
    });

    await check("profile: re-open setup wizard and close it again", async () => {
      await page.getByRole("button", { name: "Open setup wizard" }).click();
      await expect(page.getByText("Step 1 of 3"));
      await page.getByRole("button", { name: /Close and go back/ }).click();
      await expect(page.getByRole("button", { name: /Transactions & Ledger/ }));
    });

    await check("logout, then log in with the new password", async () => {
      await page.getByRole("button", { name: /Exit/ }).click();
      await page.fill("#auth-email", "riya.sharma@mitwpu.edu.in");
      await page.fill("#auth-password", "NewPass456");
      await page.getByRole("button", { name: /^Log in$/ }).click();
      await expect(page.getByRole("button", { name: /Transactions & Ledger/ }));
      await page.getByRole("button", { name: /Exit/ }).click();
    });

    await check("second user: skip setup, add expense with no budgets, wizard stays gone", async () => {
      await page.getByRole("button", { name: /Create an account/ }).click();
      await page.fill("#auth-name", "Arjun Mehta");
      await page.fill("#auth-student-id", "1032230002");
      await page.fill("#auth-email", "arjun.mehta@mitwpu.edu.in");
      await page.fill("#auth-password", "Password123");
      await page.fill("#auth-confirm-password", "Password123");
      await page.getByRole("button", { name: /Create account/ }).click();
      await page.getByRole("button", { name: /Go to login/ }).click();
      const prefilled = await page.inputValue("#auth-email");
      if (prefilled !== "arjun.mehta@mitwpu.edu.in") throw new Error(`login email prefilled as ${prefilled}`);
      await page.fill("#auth-password", "Password123");
      await page.getByRole("button", { name: /^Log in$/ }).click();
      await page.getByRole("button", { name: "Skip setup for now" }).click();
      await expect(page.locator(".quick-preset-btn").first());
      await page.locator(".quick-preset-btn", { hasText: "Canteen" }).first().click();
      await expect(page.locator(".toast-item", { hasText: "Canteen" }));
      await page.waitForTimeout(800);
      if (await page.getByText(/Step \d of 3/).count()) throw new Error("setup wizard reappeared");
      await page.screenshot({ path: `${SHOTS}/07-dashboard.png` });
    });

    await check("second user sees none of the first user's data", async () => {
      await page.getByRole("button", { name: /Transactions & Ledger/ }).click();
      if (await page.locator(".ledger-row", { hasText: "Zomato" }).count()) throw new Error("data leak");
    });

    await check("tampered session token logs the user out cleanly", async () => {
      await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("unipocket_session"));
        s.token = "tampered";
        localStorage.setItem("unipocket_session", JSON.stringify(s));
      });
      await page.reload();
      await expect(page.locator("#auth-email"));
    });

    if (consoleErrors.length) throw new Error("page errors: " + consoleErrors.join(" | "));
  } catch (e) {
    await page.screenshot({ path: `${SHOTS}/failure.png`, fullPage: true });
  } finally {
    console.log(results.join("\n"));
    if (consoleErrors.length) console.log("PAGE ERRORS:", consoleErrors);
    await browser.close();
  }
})();
