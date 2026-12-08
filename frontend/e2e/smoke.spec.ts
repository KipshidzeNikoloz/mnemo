import { expect, test } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.describe("journal smoke", () => {
  test("login page renders when signed out, feed when signed in", async ({ page }) => {
    await page.goto("/");

    const loginHeading = page.getByRole("heading", { name: "Welcome back" });
    const composer = page.getByPlaceholder(/What happened today/);

    await expect(loginHeading.or(composer)).toBeVisible();
  });

  test("signs in and loads the feed", async ({ page }) => {
    test.skip(
      !email || !password,
      "Set E2E_EMAIL and E2E_PASSWORD to run the authenticated smoke test.",
    );

    await page.goto("/");

    const loginHeading = page.getByRole("heading", { name: "Welcome back" });
    const composer = page.getByPlaceholder(/What happened today/);

    await expect(loginHeading.or(composer)).toBeVisible();

    if (await loginHeading.isVisible()) {
      await page.getByLabel("Email or username").fill(email!);
      await page.getByLabel("Password", { exact: true }).fill(password!);
      await page.getByRole("button", { name: "Sign in" }).click();
    }

    await expect(composer).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});
