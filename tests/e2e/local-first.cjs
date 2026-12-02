// Real browser, real localStorage + IndexedDB + service worker. No mocks of storage.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

let n = 0;
const ok = (m) => console.log(`  ✓ ${m}`);

async function newPage(browser, { share = "stub", grant = false } = {}) {
  const ctx = await browser.newContext({ timezoneId: "UTC", permissions: grant ? ["notifications"] : [] });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { throw e; });
  await page.addInitScript((mode) => {
    window.__shared = [];
    if (mode === "stub") {
      navigator.share = async (d) => { window.__shared.push({ text: d.text, files: (d.files ?? []).map((f) => ({ name: f.name, type: f.type, size: f.size })) }); };
      navigator.canShare = () => true;
    } else if (mode === "none") {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    }
  }, share);
  if (grant) {
    // Headless Chromium always reports "denied" and refuses showNotification, so report "granted" and record
    // the calls instead. This proves our scheduling + payload; real delivery is the OS's job.
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "granted", configurable: true });
      window.__notes = JSON.parse(sessionStorage.getItem("__notes") ?? "[]");
      ServiceWorkerRegistration.prototype.showNotification = async function (title, o) {
        window.__notes.push({ title, body: o?.body, url: o?.data?.url });
        sessionStorage.setItem("__notes", JSON.stringify(window.__notes));
      };
    });
  }
  return { ctx, page };
}

const readDb = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("statusloop.v1") ?? "null"));
const patchDb = (page, fn) => page.evaluate((src) => {
  const d = JSON.parse(localStorage.getItem("statusloop.v1"));
  new Function("d", src)(d);
  localStorage.setItem("statusloop.v1", JSON.stringify(d));
}, fn);
const idbKeys = (page) => page.evaluate(() => new Promise((res, rej) => {
  const r = indexedDB.open("statusloop-media", 1);
  r.onerror = () => rej(r.error);
  r.onsuccess = () => { const q = r.result.transaction("media").objectStore("media").getAllKeys(); q.onsuccess = () => res(q.result); };
}));

async function addText(page, caption, days = 2) {
  await page.goto(`${BASE}/new`);
  await page.locator("label.seg", { hasText: "Text" }).click();
  await page.getByLabel("Status text").fill(caption);
  await page.getByLabel(/Repost for how many days/).fill(String(days));
  await page.getByRole("button", { name: "Schedule reminders" }).click();
  await page.waitForURL(`${BASE}/`);
}

(async () => {
  const browser = await chromium.launch();
  try {
    // 1 --------------------------------------------------------------
    console.log("add + persist (text)");
    {
      const { ctx, page } = await newPage(browser);
      await page.goto(`${BASE}/`);
      await page.getByText("Nothing scheduled yet").waitFor();
      ok("empty state, no login screen");
      await addText(page, "Weekend sale!", 2);
      await page.getByText("Active").first().waitFor();
      let db = await readDb(page);
      assert.equal(db.statuses.length, 1);
      assert.equal(db.statuses[0].caption, "Weekend sale!");
      assert.equal(db.statuses[0].state, "active");
      ok("saved to localStorage");
      await page.reload();
      await page.getByText("Weekend sale!").waitFor();
      ok("still there after reload");
      await ctx.close();
    }

    // 2 --------------------------------------------------------------
    console.log("image goes to IndexedDB, thumbnail survives reload");
    {
      const { ctx, page } = await newPage(browser);
      await page.goto(`${BASE}/new`);
      await page.setInputFiles('input[type="file"]', { name: "pic.png", mimeType: "image/png", buffer: PNG });
      await page.getByLabel(/Repost for how many days/).fill("3");
      await page.getByRole("button", { name: "Schedule reminders" }).click();
      await page.waitForURL(`${BASE}/`);
      const db = await readDb(page);
      assert.match(db.statuses[0].media_path, /\/pic\.png$/);
      assert.ok(!JSON.stringify(db).includes("iVBOR"), "bytes must not be in localStorage");
      assert.equal((await idbKeys(page)).length, 1);
      ok("bytes in IndexedDB, metadata in localStorage");
      await page.reload();
      await page.waitForSelector("img.thumb, .thumb img");
      assert.ok(await page.evaluate(() => document.querySelector("img")?.src.startsWith("blob:")));
      ok("thumbnail rendered from stored bytes after reload");
      await ctx.close();
    }

    // 3 --------------------------------------------------------------
    console.log("due -> Repost now -> share -> confirm");
    {
      const { ctx, page } = await newPage(browser);
      await page.goto(`${BASE}/new`);
      await page.setInputFiles('input[type="file"]', { name: "pic.png", mimeType: "image/png", buffer: PNG });
      await page.getByLabel("Caption (optional)").fill("Hello");
      await page.getByLabel(/Repost for how many days/).fill("2");
      await page.getByRole("button", { name: "Schedule reminders" }).click();
      await page.waitForURL(`${BASE}/`);
      await patchDb(page, `d.statuses[0].next_due_at = new Date(Date.now() - 60000).toISOString();`);
      await page.reload();
      await page.getByText("Due now").waitFor();
      await page.getByRole("link", { name: "Repost now" }).click();
      await page.getByRole("button", { name: "Repost now" }).waitFor();
      await page.waitForFunction(() => !document.querySelector('[data-testid="media-loading"]'));
      await page.getByRole("button", { name: "Repost now" }).click();
      await page.getByText("Did you post it?").waitFor();
      const shared = await page.evaluate(() => window.__shared);
      assert.equal(shared.length, 1);
      assert.equal(shared[0].text, "Hello");
      assert.equal(shared[0].files[0].type, "image/png");
      assert.equal(shared[0].files[0].size, PNG.length);
      ok("share sheet got the stored file + caption");
      assert.equal((await readDb(page)).statuses[0].days_completed, 0);
      ok("nothing counted until the person confirms");
      await page.getByRole("button", { name: "Yes, I posted it" }).click();
      await page.getByText("Logged ✓").waitFor();
      let db = await readDb(page);
      assert.equal(db.statuses[0].days_completed, 1);
      assert.equal(db.log.length, 1);
      assert.ok(Date.parse(db.statuses[0].next_due_at) > Date.now());
      ok("logged, day 1 of 2, next reminder in the future");
      // second day completes it
      await patchDb(page, `d.statuses[0].next_due_at = new Date(Date.now() - 1000).toISOString();`);
      await page.goto(`${BASE}/repost/${db.statuses[0].id}`);
      await page.getByRole("button", { name: "Repost now" }).click();
      await page.getByRole("button", { name: "Yes, I posted it" }).click();
      await page.getByText("All done!").waitFor();
      db = await readDb(page);
      assert.equal(db.statuses[0].state, "completed");
      assert.equal(db.statuses[0].next_due_at, null);
      ok("final day completes the status");
      await ctx.close();
    }

    // 4 --------------------------------------------------------------
    console.log("share unsupported -> download + copy fallback");
    {
      const { ctx, page } = await newPage(browser, { share: "none" });
      await addText(page, "Fallback text", 1);
      await patchDb(page, `d.statuses[0].next_due_at = new Date(Date.now() - 1000).toISOString();`);
      const id = (await readDb(page)).statuses[0].id;
      await page.goto(`${BASE}/repost/${id}`);
      await page.getByTestId("fallback").waitFor();
      await page.getByTestId("confirm").waitFor();
      ok("fallback steps + confirm shown");
      await ctx.close();
    }

    // 5 --------------------------------------------------------------
    console.log("pause, resume, delete");
    {
      const { ctx, page } = await newPage(browser);
      await page.goto(`${BASE}/new`);
      await page.setInputFiles('input[type="file"]', { name: "pic.png", mimeType: "image/png", buffer: PNG });
      await page.getByRole("button", { name: "Schedule reminders" }).click();
      await page.waitForURL(`${BASE}/`);
      await page.getByRole("button", { name: "Pause" }).click();
      await page.getByText("Paused").first().waitFor();
      assert.equal((await readDb(page)).statuses[0].state, "paused");
      await page.getByRole("button", { name: "Resume" }).click();
      await page.getByRole("button", { name: "Pause" }).waitFor();
      assert.equal((await readDb(page)).statuses[0].state, "active");
      ok("pause/resume persisted");
      page.once("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "Delete" }).click();
      await page.getByText("Nothing scheduled yet").waitFor();
      assert.equal((await readDb(page)).statuses.length, 0);
      assert.equal((await idbKeys(page)).length, 0);
      ok("delete removes metadata and stored media");
      await ctx.close();
    }

    // 6 --------------------------------------------------------------
    console.log("web reminder fires while the app is open");
    {
      const { ctx, page } = await newPage(browser, { grant: true });
      await page.goto(`${BASE}/`);
      await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
      await page.reload(); // let the SW take control
      await addText(page, "Notify me", 3);
      await patchDb(page, `d.statuses[0].next_due_at = new Date(Date.now() + 2500).toISOString();`);
      await page.reload(); // re-plan from stored data
      await page.getByText("Reminders are on.").waitFor();
      const shown = await page.waitForFunction(() => window.__notes.length ? window.__notes : false, null, { timeout: 15000, polling: 250 }).then((h) => h.jsonValue());
      assert.equal(shown[0].title, "Time to repost your status");
      assert.match(shown[0].url, /^\/repost\//);
      ok("notification fired at the due time with a /repost/:id target");
      await ctx.close();
    }

    // 7 --------------------------------------------------------------
    console.log("corrupt data is kept, not destroyed");
    {
      const { ctx, page } = await newPage(browser);
      await page.goto(`${BASE}/`);
      await page.evaluate(() => localStorage.setItem("statusloop.v1", "{oops"));
      await page.reload();
      await page.getByText(/couldn't be read/).waitFor();
      const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("statusloop.v1.corrupt-")));
      assert.equal(kept.length, 1);
      ok("notice shown, backup copy kept");
      await ctx.close();
    }

    console.log("\nlocal-first browser suite passed");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
