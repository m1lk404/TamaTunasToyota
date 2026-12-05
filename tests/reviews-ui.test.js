import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

test("Turnstile load timeout can be retried in-page and widget callbacks recover consistently", { timeout: 60_000 }, async () => {
  const html = `<!doctype html>
    <p id="review-status"></p>
    <p id="review-availability"></p>
    <div id="review-list"></div>
    <details id="review-form-panel">
      <summary>Open review form</summary>
      <form id="review-form">
        <input name="customerName">
        <input name="vehicle">
        <select name="rating"></select>
        <textarea name="testimonial"></textarea>
        <input name="customerPhoto" type="file">
        <input name="vehiclePhoto" type="file">
        <input name="consent" type="checkbox">
        <input name="website">
        <div id="turnstile-slot"></div>
        <div class="review-form__actions">
          <p id="review-form-status"></p>
          <button id="review-submit" type="submit" disabled>Submit <span>↗</span></button>
        </div>
      </form>
    </details>`;
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });

  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    let challengeRequests = 0;
    let resolveInitialChallengeRequest;
    const initialChallengeRequestDone = new Promise((resolve) => {
      resolveInitialChallengeRequest = resolve;
    });
    let mainFrameNavigations = 0;
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) mainFrameNavigations += 1;
    });
    await page.route("**/api/reviews/config", (route) => route.fulfill({
      json: { enabled: true, turnstileSiteKey: "local-ui-test-site-key" },
    }));
    await page.route("**/api/reviews?limit=12", (route) => route.fulfill({
      json: { reviews: [], total: 0 },
    }));
    await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async (route) => {
      challengeRequests += 1;
      if (challengeRequests === 1) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 150));
        try {
          await route.abort();
        } catch {
          // The timed-out script element may already have cancelled this request.
        } finally {
          resolveInitialChallengeRequest();
        }
        return;
      }
      await route.fulfill({
        contentType: "application/javascript",
        body: `window.turnstile = {
          render(slot, options) {
            window.__turnstileOptions = options;
            slot.textContent = "Mock challenge";
            return "mock-widget";
          },
          reset(id) { window.__lastResetWidget = id; },
          remove() {},
        };`,
      });
    });

    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.goto(origin);
    mainFrameNavigations = 0;
    const source = (await readFile(resolve(projectRoot, "reviews.js"), "utf8"))
      .replace("const turnstileScriptTimeoutMs = 30_000;", "const turnstileScriptTimeoutMs = 35;");
    await page.addScriptTag({ content: source, type: "module" });
    await page.waitForFunction(() => document.querySelector("#review-form-panel")?.dataset.enabled === "true");
    await page.locator("#review-form-panel summary").click();
    await page.waitForTimeout(100);
    await page.waitForFunction(() => document.querySelector("#review-turnstile-retry") !== null);
    assert.equal(challengeRequests, 1);
    assert.match(await page.locator("#review-availability").textContent(), /gagal dimuat/i);
    assert.equal(await page.locator("#review-submit").isDisabled(), true);

    await initialChallengeRequestDone;
    await page.locator("#review-turnstile-retry").click();
    await page.waitForFunction(
      () => Boolean(window.__turnstileOptions),
      null,
      { polling: 50, timeout: 10_000 },
    );
    assert.equal(challengeRequests, 2);
    assert.equal(mainFrameNavigations, 0);
    assert.equal(await page.locator("#review-availability").evaluate((element) => element.classList.contains("is-error")), false);

    await page.evaluate(() => window.__turnstileOptions.callback("local-ui-test-only"));
    assert.equal(await page.locator("#review-submit").isDisabled(), false);
    assert.equal(await page.locator("#review-turnstile-retry").count(), 0);

    await page.evaluate(() => window.__turnstileOptions["expired-callback"]());
    assert.equal(await page.locator("#review-submit").isDisabled(), true);
    await page.locator("#review-turnstile-retry").click();
    assert.equal(await page.evaluate(() => window.__lastResetWidget), "mock-widget");
    assert.equal(mainFrameNavigations, 0);

    await page.evaluate(() => window.__turnstileOptions["error-callback"]());
    assert.equal(await page.locator("#review-turnstile-retry").count(), 1);
    await page.evaluate(() => window.__turnstileOptions["timeout-callback"]());
    assert.equal(await page.locator("#review-turnstile-retry").count(), 1);
    assert.equal(await page.locator("#review-submit").isDisabled(), true);
  } finally {
    if (browser) await browser.close();
    await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
  }
});
