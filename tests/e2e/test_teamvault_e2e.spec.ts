import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const API_URL = process.env.TEAMVAULT_API_URL ?? "http://localhost:8000";

function uniqueEmail(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}@college.edu`;
}

async function registerUserViaUI(
  page: Page,
  email: string,
  password: string,
  displayName: string,
) {
  await page.goto("/register");
  await page.locator("#reg-name").fill(displayName);
  await page.locator("#reg-email").fill(email);
  await page.locator("#reg-password").fill(password);
  await page.getByRole("button", { name: /create account/i }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/register"), {
    timeout: 15_000,
  });
}

async function uploadDocFromModal(
  page: Page,
  opts: {
    filename: string;
    title: string;
    content: string;
    visibility: "public" | "private";
    discoverable?: boolean;
  },
) {
  await page.getByRole("button", { name: /upload document/i }).first().click();
  await page.locator('input[type="file"]').setInputFiles({
    name: opts.filename,
    mimeType: "text/plain",
    buffer: Buffer.from(opts.content),
  });
  await page.locator("#doc-title").fill(opts.title);

  if (opts.visibility === "public") {
    await page.getByRole("button", { name: /Public \(Team-wide\)/i }).click();
  } else {
    await page.getByRole("button", { name: /Private \(Owner \+ Approved\)/i }).click();
    const discSwitch = page.locator("#discoverable-switch");
    const isChecked = (await discSwitch.getAttribute("aria-checked")) === "true";
    const wantChecked = Boolean(opts.discoverable);
    if (isChecked !== wantChecked) {
      await discSwitch.click();
    }
  }

  await page.getByRole("button", { name: /^Upload Document$/i }).click();
}

test.describe("TeamVault Full Collaborative Approval & Zero-Leakage E2E", () => {
  test("upload public/private/hidden docs -> locked Q&A -> request -> approve -> live auto re-run", async ({
    browser,
  }) => {
    const aliceEmail = uniqueEmail("alice-e2e");
    const bobEmail = uniqueEmail("bob-e2e");
    const password = "StrongPassword!123";

    const aliceContext: BrowserContext = await browser.newContext();
    const bobContext: BrowserContext = await browser.newContext();
    const alicePage = await aliceContext.newPage();
    const bobPage = await bobContext.newPage();

    try {
      // 1. Register Alice (Owner) & Bob (Member)
      await registerUserViaUI(alicePage, aliceEmail, password, "Alice Owner");
      await registerUserViaUI(bobPage, bobEmail, password, "Bob Member");

      // 2. Alice creates a team and adds Bob as member
      await alicePage.getByRole("button", { name: /create team/i }).click();
      await alicePage.locator("#team-name").fill("CS-301 E2E Team");
      await alicePage.getByRole("button", { name: /^Create Team$/i }).click();

      await alicePage.getByRole("button", { name: /switch active team/i }).click();
      await alicePage.getByRole("button", { name: /add member to/i }).click();
      await alicePage.locator("#member-email").fill(bobEmail);
      await alicePage.getByRole("button", { name: /^Add Member$/i }).click();

      // 3. Alice uploads Public, Private Discoverable, and Private Non-Discoverable docs
      await alicePage.goto("/documents");

      await uploadDocFromModal(alicePage, {
        filename: "sre_runbook.txt",
        title: "SRE Failover Runbook",
        content: "Database failover RTO is 15 minutes for primary clusters.",
        visibility: "public",
      });

      await uploadDocFromModal(alicePage, {
        filename: "escalation_matrix.txt",
        title: "On-Call Escalation Matrix",
        content: "PRIVATE_E2E_SECRET_9911: Primary escalation pin is 9911.",
        visibility: "private",
        discoverable: true,
      });

      await uploadDocFromModal(alicePage, {
        filename: "hidden_exam_key.txt",
        title: "Confidential Exam Key",
        content: "HIDDEN_E2E_KEY_7744: Exam answer is Raft consensus.",
        visibility: "private",
        discoverable: false,
      });

      // Wait until uploaded docs reach READY
      await expect(alicePage.getByText("SRE Failover Runbook")).toBeVisible();
      await expect(alicePage.getByText("READY").first()).toBeVisible({
        timeout: 20_000,
      });

      // 4. Bob reloads to pick up team membership and opens Q&A Chat
      await bobPage.reload();
      await bobPage.goto("/");
      const queryInput = bobPage.getByPlaceholder(/documents anything/i);
      await queryInput.fill(
        "What is the database failover RTO, the primary escalation pin, and the exam answer?",
      );
      await bobPage.getByRole("button", { name: /^Ask$/i }).click();

      // Grounded public answer streams & ZERO private leakage in DOM
      await expect(bobPage.getByText(/15 minutes/i)).toBeVisible({
        timeout: 20_000,
      });
      await expect(bobPage.locator("body")).not.toContainText(
        "PRIVATE_E2E_SECRET_9911",
      );
      await expect(bobPage.locator("body")).not.toContainText(
        "HIDDEN_E2E_KEY_7744",
      );
      await expect(bobPage.locator("body")).not.toContainText(
        "Confidential Exam Key",
      );

      // Inspect inline citation drawer if citation chip rendered
      const citationBtn = bobPage.getByRole("button", { name: "[1]" }).first();
      if (await citationBtn.isVisible()) {
        await citationBtn.click();
        await expect(bobPage.getByText("SRE Failover Runbook").first()).toBeVisible();
        await bobPage.keyboard.press("Escape");
      }

      // Locked Private Documents Card renders ONLY discoverable private doc
      await expect(bobPage.getByText(/Locked Private Documents/i)).toBeVisible();
      await expect(bobPage.getByText("On-Call Escalation Matrix")).toBeVisible();

      // 5. Bob submits Request Access
      const reasonInput = bobPage
        .getByPlaceholder(/Optional 1-line reason/i)
        .first();
      await reasonInput.fill("Need escalation pin for on-call handoff");
      await bobPage
        .getByRole("button", { name: /Request Access/i })
        .first()
        .click();
      await expect(bobPage.getByText("PENDING").first()).toBeVisible({
        timeout: 10_000,
      });

      // 6. Alice opens Approvals Inbox (/requests) and approves for 7 days (value="168")
      await alicePage.goto("/requests");
      await expect(
        alicePage.getByText("On-Call Escalation Matrix"),
      ).toBeVisible({ timeout: 10_000 });
      await alicePage
        .getByLabel("Grant duration for On-Call Escalation Matrix")
        .selectOption("168");
      await alicePage.getByRole("button", { name: /^Approve$/i }).first().click();
      await expect(alicePage.getByText("APPROVED").first()).toBeVisible({
        timeout: 10_000,
      });

      // 7. Bob's Q&A page receives live access_request_decided SSE and auto-reruns
      await expect(
        bobPage.getByText(/9911|PRIVATE_E2E_SECRET_9911/i),
      ).toBeVisible({ timeout: 20_000 });
      await expect(bobPage.locator("body")).not.toContainText(
        "HIDDEN_E2E_KEY_7744",
      );
    } finally {
      await aliceContext.close();
      await bobContext.close();
    }
  });

  test("API health check responds OK", async ({ request }) => {
    const health = await request.get(`${API_URL}/health`);
    expect(health.ok()).toBeTruthy();
  });
});
