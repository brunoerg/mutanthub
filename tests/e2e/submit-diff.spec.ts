import { expect, test } from "@playwright/test";

/**
 * Submitting from a pasted git diff: the diff is located in the fixture file,
 * previewed, and the drawer opens pre-filled with the change.
 */

const DIFF = `diff --git a/lib/url.c b/lib/url.c
--- a/lib/url.c
+++ b/lib/url.c
@@ -115,4 +115,4 @@
   while(ISDIGIT(*p)) {
     value = value * 10 + (unsigned long)(*p - '0');
-    if(value > MAX_PORT)
+    if(value >= MAX_PORT)
       return CURLUE_BAD_PORT_NUMBER;
`;

test("a pasted git diff is previewed and submitted", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/signin");
  await page.getByTestId("mock-user-frank").click();
  await page.getByTestId("mock-sign-in-submit").click();
  await page.waitForURL(/\/dashboard/);

  await page.goto("/projects/curl/curl");
  await page.getByTestId("submit-mutant-link").click();
  await page.waitForURL(/\/projects\/curl\/curl\/submit$/);

  await page.getByTestId("diff-input").fill(DIFF);
  await page.getByTestId("diff-preview").click();
  const preview = page.getByTestId("diff-preview-result");
  await expect(preview).toContainText("lib/url.c");
  await expect(preview).toContainText("L117");

  await page.getByTestId("diff-continue").click();
  const drawer = page.getByTestId("suggest-mutant-drawer");
  await expect(drawer.getByTestId("drawer-line")).toHaveText("L117");
  await expect(drawer.getByTestId("mutant-original")).toHaveValue("    if(value > MAX_PORT)");
  await expect(drawer.getByTestId("mutant-mutated")).toHaveValue("    if(value >= MAX_PORT)");

  await drawer.getByTestId("mutant-title").fill(`Diff e2e ${Date.now()}`);
  await drawer.getByTestId("mutant-test-command").fill("make test-ci");
  await drawer.getByTestId("mutant-submit").click();
  await expect(drawer.getByTestId("mutant-success")).toBeVisible();
});

test("a diff that does not match the file is rejected", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/signin");
  await page.getByTestId("mock-user-frank").click();
  await page.getByTestId("mock-sign-in-submit").click();
  await page.waitForURL(/\/dashboard/);

  await page.goto("/projects/curl/curl/submit");
  await page
    .getByTestId("diff-input")
    .fill("--- a/lib/url.c\n+++ b/lib/url.c\n@@ -1 +1 @@\n-not in the file\n+x\n");
  await page.getByTestId("diff-preview").click();
  await expect(page.getByTestId("diff-error")).toContainText("not in lib/url.c");
});
