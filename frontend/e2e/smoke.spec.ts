import { expect, test } from "@playwright/test";

test("registers a fresh user and exercises the core journal flow", async ({ page }) => {
  // The stack is ephemeral, so every run gets its own account. First-user
  // registration and ALLOW_REGISTRATION=true in CI make this deterministic.
  const unique = `${Date.now()}${Math.floor(Math.random() * 10_000)}`;
  const email = `e2e-${unique}@example.com`;
  const username = `e2e_${unique}`;
  const password = `E2ePass-${unique}!`;
  const title = `E2E note ${unique}`;
  const body = `Smoke entry ${unique}: this note should survive a reload, trash and restore.`;

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

  await page.getByRole("tab", { name: "Register" }).click();
  await expect(page.getByRole("heading", { name: "Create your journal" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  const composer = page.getByPlaceholder(/What happened today/);
  await expect(composer).toBeVisible();

  await page.getByPlaceholder("Title (optional)").fill(title);
  await composer.fill(body);
  await page.getByRole("button", { name: "Post" }).click();

  const noteCard = page.locator('article[id^="note-"]').filter({ hasText: body });
  await expect(noteCard.getByRole("link", { name: title, exact: true })).toBeVisible();

  await page.reload();
  const persistedCard = page.locator('article[id^="note-"]').filter({ hasText: body });
  await expect(
    persistedCard.getByRole("link", { name: title, exact: true }),
  ).toBeVisible();

  await persistedCard.getByRole("button", { name: "Note actions" }).click();
  await persistedCard.getByRole("menuitem", { name: "Move to Trash" }).click();
  await expect(persistedCard).toHaveCount(0);

  await page.getByTitle("Open Trash to restore or permanently delete notes").click();
  await expect(page.getByRole("heading", { name: "Trash" })).toBeVisible();
  const trashedCard = page.locator("article").filter({ hasText: body });
  await expect(trashedCard).toBeVisible();

  await trashedCard.getByRole("button", { name: "Restore" }).click();
  await expect(trashedCard).toHaveCount(0);
  await page.getByRole("link", { name: "Back to notes" }).first().click();
  await expect(
    page.locator('article[id^="note-"]').filter({ hasText: body }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(composer).toHaveCount(0);
});
