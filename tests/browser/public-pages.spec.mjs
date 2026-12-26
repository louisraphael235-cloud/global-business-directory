import { test, expect } from "@playwright/test";

const publicPages = [
  {
    path: "/index.html",
    title: "GBD public directory",
    selectors: ["#searchForm", "#keyword", "#searchResults"]
  },
  {
    path: "/account.html",
    title: "GBD account entry",
    selectors: ["#accountForm", "#email", "#password", "#loginTab", "#registerTab"]
  }
];

for (const pageSpec of publicPages) {
  test(`${pageSpec.title} loads with its essential controls`, async ({ page }) => {
    const runtimeErrors = [];
    page.on("pageerror", error => runtimeErrors.push(error.message));

    const response = await page.goto(pageSpec.path, { waitUntil: "domcontentloaded" });
    expect(response, "page should return an HTTP response").not.toBeNull();
    expect(response.status(), "page should load successfully").toBe(200);

    for (const selector of pageSpec.selectors) {
      await expect(page.locator(selector).first(), `missing essential control: ${selector}`).toBeAttached();
    }

    await page.waitForTimeout(700);
    expect(runtimeErrors, "page should not throw uncaught JavaScript errors").toEqual([]);
  });
}

const protectedPages = [
  "/businesses.html",
  "/member.html",
  "/messages.html",
  "/settings.html",
  "/notifications.html",
  "/home.html",
  "/community.html",
  "/members.html"
];

for (const path of protectedPages) {
  test(`logged-out visitor is redirected away from ${path}`, async ({ page }) => {
    const runtimeErrors = [];
    page.on("pageerror", error => runtimeErrors.push(error.message));

    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await page.waitForURL(url => {
      const target = url.searchParams.get("returnTo");
      return url.pathname.endsWith("/account.html") && target === path;
    });

    for (const selector of ["#accountForm", "#email", "#password", "#loginTab", "#registerTab"]) {
      await expect(page.locator(selector).first(), `missing account gate control: ${selector}`).toBeAttached();
    }

    await page.waitForTimeout(300);
    expect(runtimeErrors, `access gate for ${path} should not throw uncaught JavaScript errors`).toEqual([]);
  });
}

test("public directory has no major horizontal overflow on a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto("/index.html", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth
  }));

  expect(
    Math.max(dimensions.document, dimensions.body) - dimensions.viewport,
    `horizontal overflow detected: ${JSON.stringify(dimensions)}`
  ).toBeLessThanOrEqual(8);
});
