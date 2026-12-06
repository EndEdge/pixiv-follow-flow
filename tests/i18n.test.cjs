const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const extension = path.join(__dirname, "../extension");
const read = (file) => fs.readFileSync(path.join(extension, file), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const english = JSON.parse(read("_locales/en/messages.json"));
const chinese = JSON.parse(read("_locales/zh_CN/messages.json"));

test("Chrome manifests and content scripts reference existing localized messages", () => {
  assert.equal(manifest.default_locale, "en");
  assert.equal(manifest.content_scripts[0].js[0], "context.js");
  assert.equal(manifest.content_scripts[0].js[1], "i18n.js");
  assert.deepEqual(Object.keys(chinese).sort(), Object.keys(english).sort());
  for (const [key, entry] of Object.entries(english)) {
    assert.ok(entry.message.trim(), key);
    assert.ok(chinese[key].message.trim(), key);
    assert.deepEqual(chinese[key].placeholders, entry.placeholders, key);
    for (const { message, placeholders = {} } of [entry, chinese[key]]) {
      const slots = Array.from(
        message.matchAll(/\$([a-z_]+)\$/gi),
        ([, slot]) => slot.toLowerCase(),
      );
      assert.deepEqual(
        [...new Set(slots)].sort(),
        Object.keys(placeholders).sort(),
        key,
      );
    }
  }
  for (const field of [
    manifest.name,
    manifest.description,
    manifest.action.default_title,
  ]) {
    assert.ok(english[/^__MSG_(.+)__$/.exec(field)?.[1]], field);
  }
  for (const name of fs
    .readdirSync(extension)
    .filter((name) => name.endsWith(".js") && name !== "upstream.js")) {
    for (const [, key] of read(name).matchAll(/\bt\(['"](\w+)['"](?=[,)])/g))
      assert.ok(english[key], name + ": " + key);
  }
});

test("localized messages retain dynamic values after the extension context is reloaded", () => {
  for (const catalog of [english, chinese]) {
    let calls = 0,
      stale = false;
    const context = {
      chrome: {
        i18n: {
          getMessage(key, substitutions) {
            if (stale) throw Error("Extension context invalidated.");
            calls++;
            const entry = catalog[key];
            return entry.message.replace(/\$([a-z_]+)\$/gi, (_, name) => {
              const slot = entry.placeholders[name.toLowerCase()].content;
              return substitutions[Number(slot.slice(1)) - 1];
            });
          },
        },
      },
    };
    vm.runInNewContext(read("i18n.js"), context);
    assert.equal(context.PFFI18n.locale, catalog.formatLocale.message);
    const chinese = catalog.formatLocale.message === "zh-CN";
    assert.equal(
      context.PFFI18n.t("feedPosition", 2, 4, 42),
      chinese ? "第 2 页 · 4 / 42 项" : "Page 2 · 4 of 42",
    );
    const before = calls;
    stale = true;
    assert.equal(
      context.PFFI18n.t("feedPosition", 3, 5, 50),
      chinese ? "第 3 页 · 5 / 50 项" : "Page 3 · 5 of 50",
    );
    assert.equal(calls, before);
  }
});

test("localized app names share one install identity and launch URL", () => {
  const files = ["app.webmanifest", "app.en.webmanifest"];
  const apps = files.map((file) => JSON.parse(read(file)));
  for (const file of files)
    assert.ok(manifest.web_accessible_resources[0].resources.includes(file));
  for (const property of ["id", "start_url", "scope", "display", "icons"]) {
    assert.deepEqual(apps[0][property], apps[1][property]);
  }
  assert.equal(apps[0].name, chinese.appName.message);
  assert.equal(apps[1].name, english.appName.message);
  assert.equal(apps[0].id, "https://www.pixiv.net/bookmark_new_illust.php");
  assert.equal(new URL(apps[0].start_url).searchParams.get("pff-flow"), "1");
  for (const app of apps) {
    assert.equal(app.theme_color, "#0096fa");
    assert.equal(app.background_color, "#0096fa");
    for (const icon of app.icons) {
      const bytes = Buffer.from(icon.src.split(",")[1], "base64");
      const size = Number(icon.sizes.split("x")[0]);
      assert.equal(bytes.subarray(1, 4).toString(), "PNG");
      assert.equal(bytes.readUInt32BE(16), size);
      assert.equal(bytes.readUInt32BE(20), size);
    }
  }
});

test("offscreen messages load without chrome.i18n and retain substitutions", async () => {
  for (const [locale, catalog] of [
    ["en", english],
    ["zh-CN", chinese],
  ]) {
    const requests = [];
    const context = {
      chrome: {
        runtime: {
          async sendMessage(message) {
            assert.equal(message.type, "pffUiLocale");
            return locale;
          },
          getURL(file) {
            requests.push(file);
            return file;
          },
        },
      },
      async fetch() {
        return { ok: true, json: async () => catalog };
      },
    };
    vm.runInNewContext(read("i18n.js"), context);
    await context.PFFI18n.ready;
    assert.equal(context.PFFI18n.locale, locale);
    assert.deepEqual(requests, [
      "_locales/" + (locale === "en" ? "en" : "zh_CN") + "/messages.json",
    ]);
    assert.equal(
      context.PFFI18n.t("feedPosition", 2, 4, 42),
      locale === "en" ? "Page 2 · 4 of 42" : "第 2 页 · 4 / 42 项",
    );
  }
});

test("context invalidation cancels old API calls once and preserves unrelated errors", async () => {
  const runtime = { id: "fixture" };
  const context = { chrome: { runtime }, EventTarget, Event, DOMException };
  vm.runInNewContext(read("context.js"), context);
  const guard = context.PFFContext;
  let notified = 0;
  guard.subscribe(() => notified++);
  assert.equal(await guard.call(() => 7), 7);
  const realError = new Error("Storage quota exceeded");
  await assert.rejects(
    guard.call(() => Promise.reject(realError)),
    (error) => error === realError,
  );
  await assert.rejects(
    guard.call(() => {
      throw new Error("Extension context invalidated.");
    }),
    (error) => error.name === "AbortError",
  );
  assert.equal(notified, 1);
  let called = false;
  await assert.rejects(
    guard.call(() => {
      called = true;
    }),
    (error) => error.name === "AbortError",
  );
  assert.equal(called, false);
  assert.equal(notified, 1);
  const detached = {
    chrome: {},
    EventTarget,
    Event,
    DOMException,
  };
  vm.runInNewContext(read("context.js"), detached);
  assert.equal(detached.PFFContext.active(), false);
});
