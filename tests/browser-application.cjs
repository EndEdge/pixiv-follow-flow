// Short functional check of the installed extension against fictional local responses.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  https = require("node:https"),
  assert = require("node:assert/strict");
const { X509Certificate, createHash } = require("node:crypto");
const { chromium } = require(
  process.env.PFF_PLAYWRIGHT_MODULE || "playwright-core",
);
const root = path.resolve(__dirname, "..");
const extensionDir = path.resolve(
  process.env.PFF_EXTENSION_DIR || path.join(root, "extension"),
);
const fixtures = process.env.PFF_CERT_DIR;
if (!fixtures)
  throw Error(
    "Set PFF_CERT_DIR to the directory containing the local test smoke-cert.pem and smoke-key.pem.",
  );
const cert = fs.readFileSync(path.join(fixtures, "smoke-cert.pem"));
const pin = createHash("sha256")
  .update(
    new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" }),
  )
  .digest("base64");
const base = fs.mkdtempSync(path.join(os.tmpdir(), "pff-application-"));
const downloads = path.join(base, "downloads");
fs.mkdirSync(downloads);
fs.mkdirSync(path.join(base, "profile", "Default"), { recursive: true });
fs.writeFileSync(
  path.join(base, "profile", "Default", "Preferences"),
  JSON.stringify({
    download: { default_directory: downloads, prompt_for_download: false },
    extensions: { ui: { developer_mode: true } },
  }),
);
const calls = [],
  liked = new Set(),
  bookmarked = new Set();
let imageGate;
let followed = true;
let longFollowingFeed = false;
let fixtureTheme = "dark";
let animationFailures = 1;
let animationPreviewFailures = 0;
let artworkRevision = 0,
  commentFailures = 1;
let adultExample = false;
let rankGate,
  rankFailures = 0,
  rankEmpty = false,
  novelBookmarkRequest;
const originalBytes = fs.readFileSync(
  path.join(root, "tests/fixtures/original.png"),
);
const animationBytes = fs.readFileSync(
  path.join(root, "tests/fixtures/animation.zip"),
);
const longAuthor = "潮汐与纸灯的插画工作室 · 一个用于检查截断的长作者名";
const longTags = [
  "虚构世界的旅行记录",
  "Long_sample_tag_for_line_wrapping",
  "叙事插画",
  "纸灯与海岸",
  "原创角色",
  "多图作品",
  "用于检查标签换行的长名称",
];
const longDescription = Array.from(
  { length: 14 },
  (_, i) => `第 ${i + 1} 行：仅用于界面检查的虚构作品说明。`,
).join("<br>");
const original = (id) =>
  "https://i.pximg.net/img-original/img/2026/12/01/00/00/00/" + id + ".png";
const preview = (id) => "https://i.pximg.net/preview/" + id + ".svg";
function work(id) {
  const animated = [103, 203, 401, 501].includes(Number(id));
  return {
    id: String(id),
    userId: "10",
    userName:
      Number(id) === 201 || Number(id) === 301 ? longAuthor : "Sample Artist",
    title:
      Number(id) === 201 || Number(id) === 301
        ? "虚构海岸的旅行手记：长标题与正文排布示例"
        : "Fictional work " + id,
    description:
      Number(id) === 201 || Number(id) === 301
        ? longDescription
        : Number(id) === 102
          ? Array.from(
              { length: 11 },
              (_, index) => "Line " + (index + 1),
            ).join("<br>")
          : "Sample description",
    illustType: animated ? 2 : 1,
    pageCount: animated ? 1 : 2,
    width: 600,
    height: 500,
    createDate: "2026-12-01T00:00:00Z",
    tags: {
      tags: (Number(id) === 201 || Number(id) === 301
        ? longTags
        : ["Demo"]
      ).map((tag) => ({ tag, translation: { en: "A translated tag" } })),
    },
    illustTitle:
      Number(id) === 201 ? "虚构海岸的旅行手记" : "Fictional work " + id,
    illustComment: "Sample description",
    likeCount: 7,
    bookmarkCount: 8,
    viewCount: 9,
    likeData: liked.has(String(id)),
    bookmarkData: bookmarked.has(String(id)) ? { id: "5001" } : null,
    isMasked: Number(id) === 777,
    xRestrict: adultExample && Number(id) === 102 ? 1 : 0,
    url: preview(id),
    urls: {
      small: preview(id),
      regular: preview(id),
      original: original(animated ? id + "_ugoira0" : id),
    },
  };
}
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="500"><rect width="600" height="500" fill="#9db8a6"/><circle cx="300" cy="230" r="100" fill="#ebd4a0"/></svg>';
const html =
  '<!doctype html><html lang="en" data-theme="dark"><head><meta charset="UTF-8"><meta name="global-data" content=\'' +
  JSON.stringify({
    token: "fictional-token",
    userData: {
      id: "99",
      adult: true,
      xRestrict: 2,
      isSensitiveViewable: true,
      hideAiWorks: false,
    },
  }) +
  '\'></head><body><div id="root"><header>Native header</header><main><h1>Native Pixiv layout</h1></main><div role="dialog" hidden>Inactive native dialog</div></div></body></html>';
const server = https.createServer(
  { cert, key: fs.readFileSync(path.join(fixtures, "smoke-key.pem")) },
  async (req, res) => {
    const u = new URL(req.url, "https://www.pixiv.net"),
      p = u.pathname;
    calls.push(u.pathname + u.search);
    const json = (data) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    };
    const body = (data) => json({ error: false, body: data });
    if (p.startsWith("/common/images/")) {
      res.setHeader("Content-Type", "image/png");
      res.end(originalBytes);
      return;
    }
    if (p.startsWith("/img-zip-ugoira/")) {
      if (p.includes("1920x1080") && animationPreviewFailures) {
        animationPreviewFailures--;
        res.statusCode = 503;
        res.end();
      } else if (p.includes("/401_") && animationFailures) {
        animationFailures--;
        res.statusCode = 503;
        res.end();
      } else {
        res.setHeader("Content-Type", "application/zip");
        res.end(animationBytes);
      }
      return;
    }
    if (p.startsWith("/preview/") || p.startsWith("/img-original/")) {
      if (p.startsWith("/img-original/") && imageGate) {
        await imageGate.promise;
        imageGate = null;
      }
      if (p.startsWith("/img-original/")) {
        res.setHeader("Content-Type", "image/png");
        res.end(originalBytes);
      } else {
        res.setHeader("Content-Type", "image/svg+xml");
        res.end(svg);
      }
      return;
    }
    if (p === "/ranking.php" && u.searchParams.get("format") === "json") {
      if (rankGate) {
        const gate = rankGate;
        await gate.promise;
        if (rankGate === gate) rankGate = null;
      }
      if (rankFailures) {
        rankFailures--;
        res.statusCode = 503;
        json({ error: true, message: "Fictional service unavailable" });
        return;
      }
      const date = u.searchParams.get("date") || "20261204";
      const day = Number(date.slice(6));
      const page = Number(u.searchParams.get("p"));
      const animated = u.searchParams.get("content") === "ugoira";
      const ids = rankEmpty
        ? []
        : animated
          ? page === 1
            ? [401]
            : []
          : page === 1
            ? [201, 202]
            : [202, 203];
      json({
        date,
        prev_date: "202612" + String(day - 1).padStart(2, "0"),
        next_date:
          date === "20261204"
            ? false
            : "202612" + String(day + 1).padStart(2, "0"),
        next: !rankEmpty && !animated && page === 1 ? 2 : false,
        contents: ids.map((id, i) => ({
          illust_id: id,
          user_id: 10,
          user_name: id === 201 ? longAuthor : "Sample Artist",
          profile_img: preview(1),
          title: "Ranked " + id,
          rank: page === 1 ? i + 1 : i + 2,
          yes_rank: id === 201 ? 0 : 4 + i,
          url: preview(id),
          illust_type: animated || id === 203 ? 2 : 1,
          illust_page_count: animated || id === 203 ? 1 : 2,
          illust_width: 600,
          illust_height: 500,
          tags: id === 201 ? longTags : ["Demo"],
          createDate: "2026-12-01T00:00:00Z",
        })),
      });
      return;
    }
    if (p === "/ajax/ranking/novel") {
      body({
        date: "2026年12月4日",
        next: false,
        display_a: {
          rank_a: [
            {
              id: 301,
              rank: 1,
              user_id: 10,
              user_name: "Sample Writer",
              title: "Fictional Novel",
              url: preview(1),
              create_date: "2026-12-03T00:00:00Z",
              character_count: 42,
              tag_a: ["Demo"],
              comment: "A fictional summary",
              x_restrict: 0,
            },
          ],
        },
      });
      return;
    }
    if (p === "/ajax/follow_latest/illust") {
      const page = Number(u.searchParams.get("p"));
      const lastPage = longFollowingFeed ? 21 : 1;
      const ids =
        page <= lastPage
          ? [page * 100 + 1, page * 100 + 2, page * 100 + 3]
          : [];
      body({
        page: {
          ids: ids.map(String),
          isLastPage: page >= lastPage,
        },
        thumbnails: {
          illust: ids.map((id) => work(id)),
        },
      });
      return;
    }
    if (p === "/ajax/follow_latest/novel") {
      const page = Number(u.searchParams.get("p"));
      const ids = page === 1 ? [301, 302] : page === 2 ? [302, 303] : [];
      body({
        page: { ids: ids.map(String), isLastPage: page >= 2 },
        thumbnails: {
          novel: ids
            .slice()
            .reverse()
            .map((id) => ({
              ...work(id),
              coverUrl: preview(id),
              textCount: 42,
              xRestrict: u.searchParams.get("mode") === "r18" ? 1 : 0,
              isMasked: u.searchParams.get("mode") === "r18" && id === 303,
            })),
        },
      });
      return;
    }
    if (p === "/ajax/mute/items") {
      body({ mute_items: [] });
      return;
    }
    if (/^\/ajax\/illust\/\d+\/pages$/.test(p)) {
      const id = p.split("/")[3];
      const revision =
        id === "101" && artworkRevision ? "_r" + artworkRevision : "";
      body(
        [0, 1].map((i) => ({
          urls: {
            regular: preview(id + "_" + i + revision),
            original: original(id + "_" + i + revision),
          },
          width: 600,
          height: 500,
        })),
      );
      return;
    }
    if (/^\/ajax\/illust\/\d+\/ugoira_meta$/.test(p)) {
      const id = p.split("/")[3];
      body({
        src:
          "https://i.pximg.net/img-zip-ugoira/img/2026/12/01/00/00/00/" +
          id +
          "_ugoira600x600.zip",
        originalSrc:
          "https://i.pximg.net/img-zip-ugoira/img/2026/12/01/00/00/00/" +
          id +
          "_ugoira1920x1080.zip",
        mime_type: "image/png",
        frames: [
          { file: "000000.png", delay: 160 },
          { file: "000001.png", delay: 160 },
        ],
      });
      return;
    }
    if (/^\/ajax\/illust\/\d+$/.test(p)) {
      body(work(p.split("/")[3]));
      return;
    }
    if (/^\/ajax\/novel\/\d+$/.test(p)) {
      const id = p.split("/")[3];
      body({
        ...work(id),
        coverUrl: preview(1),
        content:
          "[chapter:First chapter]\nHello fictional reader.\n[ruby:漢字 > かんじ][newpage]Second page\n[jump:1]\n[pixivimage:777]",
        characterCount: 42,
      });
      return;
    }
    if (p === "/ajax/illusts/like") {
      let text = "";
      for await (const c of req) text += c;
      liked.add(String(JSON.parse(text).illust_id));
      body({});
      return;
    }
    if (p === "/ajax/illusts/bookmarks/add") {
      let text = "";
      for await (const c of req) text += c;
      bookmarked.add(String(JSON.parse(text).illust_id));
      body({ id: "5001" });
      return;
    }
    if (p === "/ajax/novels/like") {
      let value = "";
      for await (const c of req) value += c;
      liked.add(String(JSON.parse(value).novel_id));
      body({});
      return;
    }
    if (p === "/ajax/novels/bookmarks/add") {
      let value = "";
      for await (const c of req) value += c;
      novelBookmarkRequest = JSON.parse(value);
      bookmarked.add(String(novelBookmarkRequest.novel_id));
      body({});
      return;
    }
    if (p === "/ajax/novels/bookmarks/delete") {
      bookmarked.delete("301");
      body({});
      return;
    }
    if (/^\/ajax\/user\/\d+$/.test(p)) {
      body({
        userId: p.split("/")[3],
        name: "Sample Artist",
        imageBig: preview(1),
        comment: "Fictional profile",
        isFollowed: followed,
      });
      return;
    }
    if (p.endsWith("/profile/all")) {
      body({
        illusts: { 101: null, 102: null, 501: null },
        manga: {},
        novels: { 301: null, 302: null, 303: null },
      });
      return;
    }
    if (p.endsWith("/profile/illusts")) {
      body({
        works: Object.fromEntries([101, 102, 501].map((id) => [id, work(id)])),
      });
      return;
    }
    if (p.endsWith("/profile/novels")) {
      body({
        works: Object.fromEntries(
          [301, 302, 303].map((id) => [
            id,
            { ...work(id), characterCount: 42, coverUrl: preview(id) },
          ]),
        ),
      });
      return;
    }
    if (p.endsWith("/profile/top")) {
      body({
        illusts: { 101: work(101) },
        novels: {
          301: { ...work(301), textCount: 42, coverUrl: preview(301) },
        },
      });
      return;
    }
    if (p.includes("/comments/")) {
      if (p.endsWith("/roots") && u.searchParams.get("illust_id") === "201") {
        if (commentFailures) {
          commentFailures--;
          res.statusCode = 503;
          json({ error: true });
          return;
        }
        const second = Number(u.searchParams.get("offset")) > 0;
        body({
          comments: (second ? [502, 503] : [501, 502]).map((id) => ({
            id,
            userId: "10",
            userName: "Fictional reader",
            img: preview(1),
            comment: id === 501 ? "Sample (happy)" : "Sample comment",
            stampId: id === 502 ? 1 : undefined,
            hasReplies: id === 501,
            commentDate: "2026-12-02T01:00:00Z",
          })),
          hasNext: !second,
        });
      } else if (p.endsWith("/replies")) {
        body({
          comments: [
            {
              id: 601,
              userId: "10",
              userName: "Fictional reply",
              comment: "Reply (love2)",
            },
          ],
          hasNext: false,
        });
      } else body({ comments: [], hasNext: false });
      return;
    }
    if (p.includes("/recommend/")) {
      body({ illusts: [work(501)], nextIds: [] });
      return;
    }

    if (p === "/fixture/follow") {
      followed = u.searchParams.get("value") === "1";
      res.writeHead(204);
      res.end();
      return;
    }
    if (p === "/users/10") {
      const profile =
        '<div><h1>Sample Artist</h1><button class="gtm-profile-follow-button-follow" data-click-label="follow" data-gtm-user-id="10" data-variant="' +
        (followed ? "Default" : "Primary") +
        '">Follow</button></div>';
      const script = `<script>document.querySelector('button[data-gtm-user-id]').onclick=async function(){const next=this.dataset.variant==='Primary';this.disabled=true;await fetch('/fixture/follow?value='+(next?1:0));this.dataset.variant=next?'Default':'Primary';this.disabled=false;if(next){const portal=document.createElement('div');portal.innerHTML='<div class="sc-3cf2e2d6-0" style="position:fixed;bottom:0;height:100px;width:100%;background:white;color:black"><p>Native recommendation</p><a href="/users/20">Suggested artist</a><button data-click-label="follow" data-gtm-user-id="20" data-variant="Primary">Follow</button></div>';document.body.append(portal);}};</script>`;
      res.setHeader("Content-Type", "text/html");
      res.end(html.replace("<h1>Native Pixiv layout</h1>", profile) + script);
      return;
    }
    if (p === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (p.startsWith("/ajax/")) {
      body({});
      return;
    }
    res.setHeader("Content-Type", "text/html");
    res.end(
      fixtureTheme === "light"
        ? html.replace('data-theme="dark"', 'data-theme="light"')
        : html,
    );
  },
);
(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  let context;
  try {
    context = await chromium.launchPersistentContext(
      path.join(base, "profile"),
      {
        channel: "chrome",
        headless: true,
        ignoreDefaultArgs: ["--disable-extensions"],
        viewport: { width: 1310, height: 860 },
        deviceScaleFactor: 1,
        locale: "en-US",
        args: [
          "--enable-unsafe-extension-debugging",
          "--no-proxy-server",
          "--ignore-certificate-errors-spki-list=" + pin,
          "--host-resolver-rules=MAP www.pixiv.net 127.0.0.1:" +
            port +
            ", MAP i.pximg.net 127.0.0.1:" +
            port +
            ", MAP s.pximg.net 127.0.0.1:" +
            port,
        ],
      },
    );
    context.setDefaultTimeout(8000);
    const cdp = await context.browser().newBrowserCDPSession();
    await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });
    const { id } = await cdp.send("Extensions.loadUnpacked", {
      path: extensionDir,
    });
    const worker =
      context.serviceWorkers()[0] ||
      (await context.waitForEvent("serviceworker"));
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: "https://www.pixiv.net",
    });
    const page = context.pages()[0];
    await page.addInitScript(() => {
      localStorage.setItem(
        "pdl-download-setting",
        JSON.stringify({
          directoryTemplate: "Demo/{artist}",
          filenameTemplate: "{id}_p{page1}",
          useFileSystemAccessApi: false,
          filenameConflictAction: "uniquify",
        }),
      );
      localStorage.setItem(
        "pff-card-preferences",
        JSON.stringify({ bookmarkVisibility: "private" }),
      );
      localStorage.setItem(
        "pdl-site-state",
        JSON.stringify({ compressMultiIllusts: false, compressManga: false }),
      );
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("https://www.pixiv.net/bookmark_new_illust.php");
    await page.locator("#root h1").waitFor();
    assert.equal(await page.locator(".pff-app").count(), 0);
    assert.equal(await page.locator("meta[data-pff-theme-color]").count(), 0);
    assert.equal(
      await page.locator("html").getAttribute("data-pff-page"),
      null,
    );
    await page.goto("https://www.pixiv.net/ranking.php");
    assert.equal(await page.locator(".pff-app").count(), 0);
    await page.goto("https://www.pixiv.net/users/10");
    assert.equal(await page.locator(".pff-app").count(), 0);
    await page.goto("https://www.pixiv.net/users/10/novels");
    assert.equal(await page.locator(".pff-app").count(), 0);
    await page.goto("https://www.pixiv.net/novel/bookmark_new.php");
    assert.equal(await page.locator(".pff-app").count(), 0);
    await page.goto("https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1");
    await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();
    assert.equal(await page.locator("#root").isVisible(), false);
    await page
      .locator(
        '.pff-app-page:not([hidden]) [data-work-id="101"] .pff-page-save',
      )
      .first()
      .waitFor();
    const imageReads = calls.filter((url) =>
      url.startsWith("/ajax/illust/101/pages"),
    ).length;
    artworkRevision = 1;
    await page.getByRole("button", { name: /Refresh feed|刷新动态/ }).click();
    await page.waitForFunction(() =>
      document
        .querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="101"] .pff-photo',
        )
        ?.src.includes("_r1"),
    );
    assert.ok(
      calls.filter((url) => url.startsWith("/ajax/illust/101/pages")).length >
        imageReads,
      "refresh invalidates old image metadata",
    );
    console.log(
      "PASS in-app feed refresh, revised images and hidden native root containing dialogs",
    );
    const manifestSession = await context.newCDPSession(page);
    const parsedManifest = await manifestSession.send("Page.getAppManifest");
    assert.equal(
      parsedManifest.errors.filter((error) => error.critical).length,
      0,
    );
    const installedManifest = JSON.parse(parsedManifest.data);
    assert.equal(
      installedManifest.id,
      "https://www.pixiv.net/bookmark_new_illust.php",
    );
    assert.equal(
      new URL(installedManifest.start_url).searchParams.get("pff-flow"),
      "1",
    );
    assert.equal(installedManifest.display, "standalone");
    assert.equal(installedManifest.theme_color, "#0096fa");
    assert.equal(
      await page
        .locator('meta[name="theme-color"]')
        .first()
        .getAttribute("content"),
      "#0096fa",
    );
    assert.equal(
      await page
        .locator(".pff-brand-mark")
        .evaluate((node) => getComputedStyle(node).backgroundColor),
      "rgb(0, 150, 250)",
    );
    assert.equal(await page.locator(".pff-brand-name").textContent(), "Pixiv");

    async function checkContextReload(targetPage = page) {
      const reloadErrors = [];
      for (const tab of [targetPage]) {
        tab.on("pageerror", (error) => reloadErrors.push(error.message));
        tab.on("console", (message) => {
          if (
            message.type() === "error" &&
            /Extension context invalidated/i.test(message.text())
          )
            reloadErrors.push(message.text());
        });
      }
      await worker
        .evaluate(() => chrome.runtime.reload())
        .catch((error) => {
          if (
            !/Target closed|Execution context was destroyed/i.test(
              error.message,
            )
          )
            throw error;
        });
      await targetPage.locator(".pff-brand").click();
      await targetPage
        .locator(".pff-context-notice")
        .waitFor()
        .catch(async (error) => {
          console.log(
            "Reload targets",
            (await cdp.send("Target.getTargets")).targetInfos.map((target) => ({
              type: target.type,
              url: target.url,
            })),
          );
          throw error;
        });
      assert.equal(
        await targetPage
          .locator(".pff-app-main")
          .evaluate((node) => node.inert),
        true,
      );
      // The temporary DevTools registration remains disabled after runtime.reload.
      // Re-register it to test recovery independently of that installation state.
      await cdp.send("Extensions.uninstall", { id });
      const reloaded = await cdp.send("Extensions.loadUnpacked", {
        path: extensionDir,
      });
      assert.equal(reloaded.id, id);
      await targetPage.locator(".pff-context-notice button").click();
      await targetPage
        .locator(".pff-app-page:not([hidden]) .pff-card")
        .first()
        .waitFor()
        .catch(async (error) => {
          const state = await cdp
            .send("Extensions.getExtensions")
            .catch((error) => ({ error: error.message }));
          console.log("Reload registration", state);
          console.log(
            "Refresh state",
            targetPage.url(),
            (await targetPage.locator("body").innerText()).slice(0, 500),
          );
          console.log(
            "Reload targets",
            (await cdp.send("Target.getTargets")).targetInfos.map((target) => ({
              type: target.type,
              url: target.url,
            })),
          );
          throw error;
        });
      assert.equal(await targetPage.locator(".pff-context-notice").count(), 0);
      assert.deepEqual(reloadErrors, []);
      console.log(
        "PASS actual extension reload: old context stops quietly and refresh recovers the application",
      );
    }
    if (process.env.PFF_RELOAD_ONLY) {
      await checkContextReload();
      return;
    }

    if (process.env.PFF_SCREENSHOT)
      await page.screenshot({ path: process.env.PFF_SCREENSHOT });
    const box = await page.locator(".pff-app").boundingBox();
    assert.ok(Math.abs(box.x + box.width / 2 - 655) < 2);
    await page.locator('.pff-sidebar a[href*="\#/ranking"]').click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-rank")
      .first()
      .waitFor();
    assert.match(page.url(), /#\/ranking/);
    async function inspectSurface(label) {
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      // Force Chrome's screenshot compositor to repaint reused surfaces after native zoom.
      await page.setViewportSize({ width: 1311, height: 860 });
      await page.setViewportSize({ width: 1310, height: 860 });
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      const result = await page
        .locator(".pff-app-page:not([hidden])")
        .evaluate((surface) => {
          const rect = (n) => {
            const r = n.getBoundingClientRect();
            return {
              x: r.x,
              y: r.y,
              width: r.width,
              height: r.height,
              right: r.right,
              bottom: r.bottom,
            };
          };
          const card = surface.querySelector(".pff-card");
          const author = card?.querySelector(".pff-byline");
          const caption = card?.querySelector(".pff-caption");
          const rank = card?.querySelector(".pff-rank");
          const avatar = card?.querySelector(".pff-avatar");
          const toolbar = surface.querySelector(".pff-list-toolbar");
          const controls = [
            ...surface.querySelectorAll(
              toolbar ? ".pff-list-toolbar > *" : ".pff-filter-row > *",
            ),
          ].map(rect);
          const sidebar = document.querySelector(".pff-sidebar");
          const nav = sidebar.querySelector(".pff-nav-link");
          return {
            innerWidth,
            docWidth: document.documentElement.scrollWidth,
            main: rect(surface),
            rank: rank && rect(rank),
            author: author && rect(author),
            caption: caption && rect(caption),
            identity:
              card?.querySelector(".pff-author") &&
              rect(card.querySelector(".pff-author")),
            date:
              card?.querySelector(".pff-date") &&
              rect(card.querySelector(".pff-date")),
            avatar: avatar && rect(avatar),
            controls,
            toolbar: toolbar && rect(toolbar),
            tabs: toolbar && rect(surface.querySelector(".pff-ranking-tabs")),
            heading: rect(surface.querySelector(".pff-app-heading")),
            following: Boolean(surface.querySelector(".pff-following-tabs")),
            sidebar: rect(sidebar),
            brand: rect(sidebar.querySelector(".pff-brand-mark")),
            navIcon: rect(nav.querySelector(".pff-icon")),
            navFont: getComputedStyle(nav).fontSize,
          };
        });
      assert.ok(
        result.docWidth <= result.innerWidth + 1,
        label + ": no horizontal page overflow",
      );
      assert.ok(
        Math.abs(
          result.main.x + result.main.width / 2 - result.innerWidth / 2,
        ) < 2,
        label + ": centered timeline",
      );
      assert.ok(
        Math.abs(result.sidebar.right - result.main.x) < 2,
        label + ": sidebar ends at the content column",
      );
      assert.ok(
        Math.abs(
          result.brand.x +
            result.brand.width / 2 -
            result.navIcon.x -
            result.navIcon.width / 2,
        ) < 1,
        label + ": brand and navigation icons align",
      );
      assert.equal(result.navFont, "20px");
      if (result.rank) {
        assert.ok(
          result.rank.width > 25 && result.rank.width < 150,
          label + ": compact rank context",
        );
        assert.ok(
          Math.abs(result.rank.right - result.author.right) < 2 &&
            Math.abs(result.rank.y - result.author.y) < 2,
          label + ": rank independently aligned at the top right",
        );
      }
      if (result.rank)
        assert.ok(
          result.rank.x >= (result.date || result.identity).right - 1,
          label + ": ranking never overlaps the author or date",
        );
      if (result.author) {
        assert.ok(result.author.height <= 24, label + ": compact author row");
        assert.ok(
          result.caption.y - result.author.bottom <= 8,
          label + ": caption immediately after author",
        );
        assert.ok(
          Math.abs(result.avatar.y - result.author.y) < 2,
          label + ": avatar aligns with author",
        );
      }
      if (result.controls.length)
        assert.ok(
          Math.max(...result.controls.map((r) => r.y)) -
            Math.min(...result.controls.map((r) => r.y)) <
            6,
          label + ": aligned filter row",
        );
      if (result.toolbar) {
        assert.ok(
          result.toolbar.height <= 48,
          label + ": following controls occupy one compact row",
        );
        if (result.tabs) {
          assert.ok(
            Math.abs(result.tabs.y) <= 1 && result.heading.height <= 53,
            label + ": category tabs replace the title row at the very top",
          );
        }
        if (result.tabs) {
          assert.ok(
            Math.abs(result.toolbar.y - result.tabs.bottom) <= 1,
            label + ": toolbar immediately follows tabs",
          );
        }
        for (let i = 0; i < result.controls.length; i++) {
          const control = result.controls[i];
          assert.ok(
            control.x >= result.toolbar.x &&
              control.right <= result.toolbar.right,
            label + ": controls fit the content column",
          );
          assert.ok(
            Math.abs(
              control.y +
                control.height / 2 -
                (result.toolbar.y + result.toolbar.height / 2),
            ) <= 1,
            label + ": controls share a vertical center",
          );
          if (i)
            assert.ok(
              control.x >= result.controls[i - 1].right + 5,
              label + ": controls have clear horizontal spacing",
            );
        }
      }
      if (process.env.PFF_SCREENSHOT) {
        const shot = await manifestSession.send("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: 1310, height: 860, scale: 1 },
        });
        fs.writeFileSync(
          process.env.PFF_SCREENSHOT.replace(".png", "-" + label + ".png"),
          Buffer.from(shot.data, "base64"),
        );
      }
      const selected = page.locator('.pff-sidebar a[aria-current="page"]');
      assert.equal(
        await selected.count(),
        1,
        label + ": one selected navigation item",
      );
      await page.mouse.move(1290, 10);
      const selectionStyle = await selected.evaluate((n) => ({
        background: getComputedStyle(n).backgroundColor,
        stroke: getComputedStyle(n.querySelector("svg")).strokeWidth,
        fill: getComputedStyle(n.querySelector("svg")).fill,
      }));
      assert.ok(
        selectionStyle.background !== "rgba(0, 0, 0, 0)" &&
          selectionStyle.background !== "transparent",
        label + ": persistent selection without hover",
      );
      assert.ok(
        Number.parseFloat(selectionStyle.stroke) >= 2,
        label + ": selected icon remains bold",
      );
      assert.notEqual(
        selectionStyle.fill,
        "none",
        label + ": selected icon is filled",
      );
      console.log("PASS visual", label);
    }
    async function zoom(value) {
      await worker.evaluate(
        async ({ url, value }) => {
          const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
          await chrome.tabs.setZoom(tab.id, value);
        },
        { url: page.url(), value },
      );
      await page.locator(".pff-app").waitFor();
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
    }
    async function checkAnimation(id, label, targetPage = page) {
      const selector =
        '.pff-app-page:not([hidden]) [data-work-id="' + id + '"] .pff-media';
      const media = targetPage.locator(selector);
      await media.scrollIntoViewIfNeeded();
      await targetPage.waitForFunction(
        (selector) =>
          document.querySelector(selector)?.dataset.animationState ===
          "playing",
        selector,
      );
      assert.equal(
        await media.locator(".pff-animation-toggle").count(),
        1,
        label + ": one player per card",
      );
      const first = await media
        .locator(".pff-animation-frame")
        .getAttribute("data-frame");
      await targetPage.waitForFunction(
        ({ selector, first }) => {
          const frame = document.querySelector(
            selector + " .pff-animation-frame",
          );
          return frame && frame.dataset.frame !== first;
        },
        { selector, first },
      );
      console.log("PASS autoplay", label);
      return media;
    }
    async function checkAnimationPreview(id, label, testZoom = false) {
      const media = page.locator(
        '.pff-app-page:not([hidden]) [data-work-id="' + id + '"] .pff-media',
      );
      await media.locator(".pff-zoom").click();
      const canvas = page.locator(".pff-viewer[open] canvas.pff-zoomphoto");
      const retained = await canvas.elementHandle();
      await page.waitForFunction(
        () =>
          document.querySelector(".pff-viewer[open] canvas")?.dataset
            .animationState === "playing",
      );
      const frame = await canvas.getAttribute("data-frame");
      await page.waitForFunction((first) => {
        const canvas = document.querySelector(".pff-viewer[open] canvas");
        if (!canvas || canvas.dataset.frame === first) return false;
        const expected =
          canvas.dataset.frame === "0" ? [235, 212, 160] : [157, 184, 166];
        const pixel = canvas.getContext("2d").getImageData(300, 230, 1, 1).data;
        return (
          expected.every((value, i) => pixel[i] === value) && pixel[3] === 255
        );
      }, frame);
      await page.waitForFunction(
        (id) =>
          document.querySelector(
            '.pff-app-page:not([hidden]) [data-work-id="' +
              id +
              '"] .pff-media',
          )?.dataset.animationState === "paused",
        id,
      );
      assert.ok(
        calls.some((call) => call.includes("/" + id + "_ugoira1920x1080.zip")),
        label + ": original quality archive",
      );
      if (testZoom) {
        await zoom(1.75);
        await page.locator(".pff-viewer[open] canvas.pff-can-zoom").waitFor();
        await canvas.click();
        await page.locator(".pff-viewer[open].pff-original").waitFor();
        const before = await canvas.getAttribute("data-frame");
        await page.waitForFunction(
          (first) =>
            document.querySelector(".pff-viewer[open] canvas")?.dataset
              .frame !== first,
          before,
        );
        const original = await canvas.boundingBox();
        assert.ok(
          Math.abs(original.width - 600) < 1 &&
            Math.abs(original.height - 500) < 1,
          "animation zoom uses natural dimensions",
        );
        await canvas.click();
        assert.equal(await page.locator(".pff-viewer.pff-original").count(), 0);
        await zoom(1);
        const toggle = page.locator(".pff-viewer[open] .pff-animation-toggle");
        await toggle.click();
        assert.equal(
          await canvas.getAttribute("data-animation-state"),
          "paused",
        );
        await toggle.click();
        await page.waitForFunction(
          () =>
            document.querySelector(".pff-viewer[open] canvas")?.dataset
              .animationState === "playing",
        );
      }
      await page.mouse.click(2, 2);
      await page.locator(".pff-viewer").waitFor({ state: "detached" });
      assert.equal(
        await retained.evaluate((canvas) => canvas.width),
        0,
        "closing releases the canvas backing store",
      );
      await retained.dispose();
      await checkAnimation(id, label + ": list resumes after closing");
      console.log("PASS original animation preview", label);
    }
    async function checkHiddenAnimations() {
      await page.waitForFunction(() =>
        [
          ...document.querySelectorAll(
            ".pff-app-page[hidden] .pff-media[data-animation-state]",
          ),
        ].every((media) =>
          ["paused", "error"].includes(media.dataset.animationState),
        ),
      );
    }
    async function checkBackToTop(label) {
      const control = page.locator(".pff-back-to-top");
      assert.equal(await control.count(), 1);
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      await control.waitFor({ state: "hidden" });
      const before = page.url();
      await page.evaluate(() =>
        scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: "instant",
        }),
      );
      await control.waitFor({ state: "visible" });
      const layout = await control.evaluate((n) => {
        const r = n.getBoundingClientRect();
        const position = document.querySelector(".pff-feed-position");
        const tools = n.closest(".pff-reader-tools").getBoundingClientRect();
        const column = document
          .querySelector(".pff-app")
          .getBoundingClientRect();
        return {
          right: r.right,
          bottom: r.bottom,
          width: innerWidth,
          height: innerHeight,
          toolsLeft: tools.left,
          toolsRight: tools.right,
          toolsBottom: tools.bottom,
          columnRight: column.right,
          headingTop: document
            .querySelector(".pff-app-page:not([hidden]) .pff-app-heading")
            .getBoundingClientRect().top,
          progressTop: position.hidden
            ? null
            : position.getBoundingClientRect().top,
          progressLeft: position.getBoundingClientRect().left,
          progressRight: position.getBoundingClientRect().right,
          progressOverflow: position.scrollWidth - position.clientWidth,
          progressLineCenters: [...position.children]
            .filter((child) => child.getBoundingClientRect().width > 0)
            .map((child) => {
              const r = child.getBoundingClientRect();
              return r.top + r.height / 2;
            }),
        };
      });
      assert.ok(
        layout.right <= layout.width - 12 &&
          layout.bottom <= layout.height - 12,
        label + ": button stays inside viewport",
      );
      assert.ok(
        Math.abs(layout.toolsLeft - layout.columnRight - 12) <= 1,
        label +
          ": floating tools remain outside the content column at every zoom",
      );
      assert.ok(
        Math.abs(layout.headingTop) <= 1,
        label + ": page heading remains available while scrolling",
      );
      assert.ok(
        Math.abs(layout.height - layout.toolsBottom - 24) <= 1,
        label + ": floating tools keep comfortable bottom spacing",
      );
      if (layout.progressTop != null) {
        assert.ok(
          layout.progressLeft >= layout.columnRight + 11 &&
            layout.progressRight <= layout.width - 12,
          label + ": page indicator stays entirely in the outer gutter",
        );
        assert.ok(
          layout.progressOverflow <= 1,
          label + ": indicator text fits without clipping",
        );
        assert.ok(
          Math.max(...layout.progressLineCenters) -
            Math.min(...layout.progressLineCenters) <=
            1,
          label + ": reading progress stays on one line",
        );
        assert.ok(
          layout.bottom + 7 <= layout.progressTop,
          label + ": button does not overlap page progress",
        );
      }
      if (process.env.PFF_SCREENSHOT)
        await page.screenshot({
          path: process.env.PFF_SCREENSHOT.replace(
            ".png",
            "-" + label + "-back-to-top.png",
          ),
        });
      await control.click();
      await page.waitForFunction(() => scrollY < 1);
      await control.waitFor({ state: "hidden" });
      assert.equal(
        page.url(),
        before,
        label + ": returns to this page's top without navigating",
      );
      const heading = page.locator(
        ".pff-app-page:not([hidden]) .pff-app-heading",
      );
      await page.evaluate(() => scrollTo({ top: 500, behavior: "instant" }));
      await control.waitFor({ state: "visible" });
      const scrolled = await page.evaluate(() => scrollY);
      const activeTab = heading.locator(".pff-ranking-tabs a[aria-current]");
      const tabbed = await activeTab.count();
      const blankTarget = tabbed ? activeTab : heading;
      const rect = await blankTarget.boundingBox();
      await blankTarget.click({
        position: { x: tabbed ? 8 : rect.width / 2, y: 8 },
      });
      const afterBlank = await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(scrollY)),
            ),
          ),
      );
      assert.equal(
        afterBlank,
        scrolled,
        label + ": blank heading area does not scroll",
      );
      await (
        tabbed ? activeTab.locator(".pff-tab-label") : heading.locator("h1")
      ).click();
      await page.waitForFunction(() => scrollY < 1);
      assert.equal(
        page.url(),
        before,
        label + ": title keeps the current route",
      );
      console.log("PASS back to top", label);
    }

    await page.locator('.pff-sidebar a[href*="#/following"]').last().click();
    const followingTabs = page.locator(
      ".pff-app-page:not([hidden]) .pff-following-tabs",
    );
    assert.equal(await followingTabs.locator("a").count(), 2);
    const followingAge = () =>
      page.getByRole("group", { name: /Age rating|年龄筛选/ });
    assert.equal(await followingAge().getByRole("button").count(), 2);
    assert.equal(
      await followingAge()
        .getByRole("button", { name: /^(All|全部)$/ })
        .getAttribute("aria-pressed"),
      "true",
    );
    await zoom(1.5);
    await inspectSurface("following-illustrations-150");
    const pageTrigger = () =>
      page.locator(".pff-app-page:not([hidden]) .pff-page-trigger");
    const pagePopup = () => page.locator(".pff-page-popover:popover-open");
    await pageTrigger().click();
    await pagePopup().waitFor();
    const popupBox = await pagePopup().boundingBox();
    const popupViewport = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }));
    assert.ok(
      popupBox.x >= 12 &&
        popupBox.x + popupBox.width <= popupViewport.width - 11 &&
        popupBox.y >= 12 &&
        popupBox.y + popupBox.height <= popupViewport.height - 11,
      "page picker remains within the viewport at 150%",
    );
    assert.equal(
      await pagePopup().locator("input").count(),
      0,
      "start page is picked without typing",
    );
    assert.equal(await pagePopup().getByRole("option").count(), 1);
    assert.equal(
      await pagePopup()
        .locator('[aria-selected="true"]')
        .getAttribute("data-page"),
      "1",
    );
    if (process.env.PFF_SCREENSHOT)
      await page.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(
          ".png",
          "-page-picker-150.png",
        ),
      });
    await pageTrigger().click();
    await pagePopup().waitFor({ state: "detached" });
    await pageTrigger().focus();
    await page.keyboard.press("Enter");
    await pagePopup().getByRole("option").first().waitFor();
    await page.keyboard.press("Escape");
    await pagePopup().waitFor({ state: "detached" });
    await pageTrigger().click();
    await pagePopup().waitFor();
    await followingTabs
      .locator("a[aria-current]")
      .click({ position: { x: 8, y: 8 } });
    await pagePopup().waitFor({ state: "detached" });
    const beforeRange = page.url();
    longFollowingFeed = true;
    await page.goto(
      "https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1#/following?p=21",
    );
    await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();
    await pageTrigger().click();
    await pagePopup().locator('[data-page="21"]').waitFor();
    const menu = await pagePopup().evaluate((node) => ({
      scrollable: node.scrollHeight > node.clientHeight,
      rows: [...node.children].map((option) => ({
        x: option.getBoundingClientRect().x,
        width: option.getBoundingClientRect().width,
      })),
    }));
    assert.equal(
      menu.scrollable,
      true,
      "page numbers use a scrolling dropdown",
    );
    assert.ok(
      menu.rows.every(
        (row) => row.width > 100 && Math.abs(row.x - menu.rows[0].x) < 1,
      ),
      "all pages appear in one column",
    );
    if (process.env.PFF_SCREENSHOT)
      await page.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(
          ".png",
          "-page-dropdown-150.png",
        ),
      });
    await page.keyboard.press("ArrowUp");
    assert.equal(
      await pagePopup()
        .locator('[data-page="20"]')
        .evaluate((node) => node === document.activeElement),
      true,
    );
    await page.keyboard.press("Enter");
    await page.waitForURL(/p=20$/);
    longFollowingFeed = false;
    await page.goto(beforeRange);
    await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();
    await zoom(1);
    await page
      .getByRole("button", { name: /^Batch download$|^批量下载$/ })
      .click();
    await page
      .getByRole("button", { name: /Close batch download|关闭批量下载/ })
      .click();
    await followingTabs.locator('a[href*="content=novel"]').click();
    const novelCards = page.locator(
      ".pff-app-page:not([hidden]) .pff-stream>.pff-novel-card",
    );
    await novelCards.first().waitFor();
    assert.match(page.url(), /#\/following\?content=novel/);
    assert.equal(
      await followingTabs
        .locator('a[aria-current="page"]')
        .getAttribute("href"),
      "/bookmark_new_illust.php?pff-flow=1#/following?content=novel",
    );
    assert.equal(
      await page
        .getByRole("button", { name: /^Batch download$|^批量下载$/ })
        .count(),
      0,
    );
    await page
      .locator(".pff-app-page:not([hidden]) .pff-end")
      .scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () =>
        document.querySelectorAll(
          ".pff-app-page:not([hidden]) .pff-stream>.pff-novel-card",
        ).length === 3,
    );
    assert.deepEqual(
      await novelCards.evaluateAll((nodes) =>
        nodes.map((n) => n.dataset.workId),
      ),
      ["301", "302", "303"],
    );
    assert.deepEqual(
      await novelCards
        .last()
        .evaluate((card) => [
          card.dataset.page,
          card.dataset.index,
          card.dataset.total,
        ]),
      ["2", "2", "2"],
      "dedup preserves the original page position",
    );
    await zoom(1.5);
    await inspectSurface("following-novels-150");
    await zoom(1);
    await novelCards.first().locator(".pff-author").hover();
    const writerPreview = page.locator(".pff-author-preview:popover-open");
    await writerPreview
      .locator('a[href*="/novel/show.php?id="]')
      .first()
      .waitFor();
    assert.ok(
      (
        await writerPreview.locator(".pff-profile-link").getAttribute("href")
      ).includes("#/users/10/novels"),
    );
    await novelCards.first().locator(".pff-author").click();
    await page
      .locator(
        ".pff-app-page:not([hidden]) .pff-artist-stream > .pff-novel-card",
      )
      .first()
      .waitFor();
    assert.match(page.url(), /#\/users\/10\/novels$/);
    await zoom(1.5);
    await inspectSurface("novel-author-150");
    await zoom(1);
    await page
      .locator(
        '.pff-app-page:not([hidden]) .pff-artist-tabs a[href*="/illustrations"]',
      )
      .click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-artist-stream .pff-media")
      .first()
      .waitFor();
    await checkAnimation(
      501,
      "author illustrations after switching from novels",
    );
    await checkAnimationPreview(501, "author illustrations");
    await page
      .locator(
        '.pff-app-page:not([hidden]) .pff-artist-tabs a[href*="/novels"]',
      )
      .click();
    await page
      .locator(
        ".pff-app-page:not([hidden]) .pff-artist-stream .pff-novel-title",
      )
      .first()
      .click();
    await checkHiddenAnimations();
    await page.locator(".pff-app-page:not([hidden]) .pff-novel-text").waitFor();
    assert.match(page.url(), /#\/novels\/303$/);
    await page
      .locator(".pff-app-page:not([hidden]) .pff-app-heading button")
      .click();
    await page
      .locator(
        ".pff-app-page:not([hidden]) .pff-artist-stream > .pff-novel-card",
      )
      .first()
      .waitFor();
    await page.locator('.pff-sidebar a[href*="#/following"]').last().click();
    await novelCards.first().waitFor();
    console.log(
      "PASS novel author preview, novel list, category switching and reader return",
    );
    const novelListUrl = page.url();
    await novelCards
      .first()
      .locator('.pff-caption-expand[aria-expanded="false"]')
      .click();
    assert.equal(
      page.url(),
      novelListUrl,
      "expanding a novel summary stays in the list",
    );
    await novelCards
      .first()
      .locator('.pff-caption-expand[aria-expanded="true"]')
      .click();
    await novelCards.first().locator(".pff-novel-cover").click();
    await page.locator(".pff-app-page:not([hidden]) .pff-novel-text").waitFor();
    assert.match(page.url(), /#\/novels\/301/);
    assert.ok(
      (
        await page
          .locator('.pff-sidebar a[aria-current="page"]')
          .getAttribute("href")
      ).includes("#/following"),
    );
    await page.goBack();
    await novelCards.first().waitFor();
    assert.equal(await novelCards.count(), 3);
    await followingAge().getByRole("button", { name: "R-18" }).click();
    await novelCards.first().waitFor();
    assert.ok(
      calls.some(
        (x) =>
          x.includes("/ajax/follow_latest/novel?") && x.includes("mode=r18"),
      ),
    );
    assert.match(page.url(), /content=novel&mode=r18/);
    const [nativeNovels] = await Promise.all([
      context.waitForEvent("page"),
      page
        .locator(
          ".pff-app-page:not([hidden]) .pff-list-toolbar a[data-pff-native]",
        )
        .click(),
    ]);
    await nativeNovels.waitForLoadState();
    assert.match(nativeNovels.url(), /\/novel\/bookmark_new_r18\.php$/);
    assert.equal(await nativeNovels.locator(".pff-app").count(), 0);
    await nativeNovels.close();
    await page.reload();
    await novelCards.first().waitFor();
    assert.match(page.url(), /#\/following\?content=novel&mode=r18/);
    await page.goto("https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1");
    await novelCards.first().waitFor();
    assert.match(page.url(), /#\/following\?content=novel&mode=r18/);
    await pageTrigger().click();
    await pagePopup().locator('[data-page="2"]').click();
    await novelCards.first().waitFor();
    assert.match(page.url(), /content=novel&mode=r18&p=2/);
    assert.equal(await novelCards.first().getAttribute("data-work-id"), "302");
    await page.evaluate(() =>
      sessionStorage.setItem(
        "pff-read:" + location.hash.slice(1),
        JSON.stringify({ page: 9, id: "999", offset: 0 }),
      ),
    );
    const restarted = page.waitForResponse(
      (response) =>
        response.url().includes("/ajax/follow_latest/novel?") &&
        new URL(response.url()).searchParams.get("p") === "2",
    );
    await pageTrigger().click();
    await pagePopup().locator('[data-page="2"]').click();
    await restarted;
    await novelCards.first().waitFor();
    assert.equal(
      await novelCards.first().getAttribute("data-work-id"),
      "302",
      "explicit start page bypasses cached reading position",
    );
    const hiddenNovel = page.locator(
      '.pff-app-page:not([hidden]) [data-work-id="303"] a.pff-mask',
    );
    await hiddenNovel.waitFor();
    assert.equal(await hiddenNovel.getAttribute("data-pff-native"), "");
    assert.ok(
      (await hiddenNovel.boundingBox()).width > 400,
      "hidden artwork notices span the content column",
    );
    const [nativeHiddenNovel] = await Promise.all([
      context.waitForEvent("page"),
      hiddenNovel.click(),
    ]);
    await nativeHiddenNovel.waitForLoadState();
    assert.match(nativeHiddenNovel.url(), /novel\/show\.php\?id=303$/);
    assert.equal(await nativeHiddenNovel.locator(".pff-app").count(), 0);
    await nativeHiddenNovel.close();
    await followingTabs.locator('a:not([href*="content=novel"])').click();
    await page
      .locator('.pff-app-page:not([hidden]) [data-work-id="101"]')
      .waitFor();
    assert.match(page.url(), /#\/following\?mode=r18$/);
    await checkAnimation(103, "following R18 filter");
    assert.equal(
      await followingTabs
        .locator('a[aria-current="page"]')
        .getAttribute("href"),
      "/bookmark_new_illust.php?pff-flow=1#/following?mode=r18",
    );
    await followingAge()
      .getByRole("button", { name: /^(All|全部)$/ })
      .click();
    await page
      .locator('.pff-app-page:not([hidden]) [data-work-id="101"]')
      .waitFor();
    const exactCaption = page.locator(
      '.pff-app-page:not([hidden]) [data-work-id="102"] .pff-caption',
    );
    await exactCaption.scrollIntoViewIfNeeded();
    await page.waitForFunction(() =>
      document
        .querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="102"] .pff-caption-full',
        )
        ?.textContent.includes("Line 11"),
    );
    assert.equal(
      await exactCaption.locator(".pff-caption-expand").isVisible(),
      false,
      "a one-line title plus eleven body lines stays expanded",
    );
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    const inlineMedia = page.locator(
      '.pff-app-page:not([hidden]) [data-work-id="103"] .pff-media',
    );
    assert.equal(
      await inlineMedia.getAttribute("data-animation-state"),
      "paused",
      "offscreen animation stays paused",
    );
    await inlineMedia.scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="103"] .pff-media',
        )?.dataset.animationState === "playing",
    );
    assert.equal(await inlineMedia.locator(".pff-animation-toggle").count(), 1);
    for (const [frame, color] of [
      [0, [235, 212, 160]],
      [1, [157, 184, 166]],
    ]) {
      await page.waitForFunction(
        ({ frame, color }) => {
          const image = document.querySelector(
            '.pff-app-page:not([hidden]) [data-work-id="103"] .pff-animation-frame',
          );
          if (!image || image.dataset.frame !== String(frame)) return false;
          const canvas = document.createElement("canvas");
          canvas.width = 600;
          canvas.height = 500;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(image, 0, 0);
          const pixel = ctx.getImageData(300, 230, 1, 1).data;
          return color.every((value, i) => pixel[i] === value);
        },
        { frame, color },
      );
    }
    await checkAnimationPreview(103, "following", true);
    animationPreviewFailures = 1;
    await inlineMedia.locator(".pff-zoom").click();
    await page
      .locator(".pff-viewer[open] .pff-preview-retry")
      .waitFor({ state: "visible" });
    await page.locator(".pff-viewer[open] .pff-preview-retry").click();
    await page.waitForFunction(
      () =>
        document.querySelector(".pff-viewer[open] canvas")?.dataset
          .animationState === "playing",
    );
    await page.keyboard.press("Escape");
    await page.locator(".pff-viewer").waitFor({ state: "detached" });
    await checkAnimation(103, "list resumes after preview retry");
    await inlineMedia.locator(".pff-animation-toggle").click();
    assert.equal(
      await inlineMedia.getAttribute("data-animation-state"),
      "paused",
    );
    await page.locator('.pff-sidebar a[href*="#/ranking"]').click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-rank")
      .first()
      .waitFor();
    await checkHiddenAnimations();
    await page.locator('.pff-sidebar a[href*="#/following"]').last().click();
    await inlineMedia.scrollIntoViewIfNeeded();
    assert.equal(
      await inlineMedia.getAttribute("data-animation-state"),
      "paused",
      "manual pause survives navigation",
    );
    await inlineMedia.locator(".pff-animation-toggle").click();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="103"] .pff-media',
        )?.dataset.animationState === "playing",
    );
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForFunction(
      () =>
        document.querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="103"] .pff-media',
        )?.dataset.animationState === "paused",
    );
    await inlineMedia.scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="103"] .pff-media',
        )?.dataset.animationState === "playing",
    );
    console.log(
      "PASS inline Ugoira autoplay, ZIP metadata frame order, offscreen pause/resume and persistent manual pause",
    );
    await checkBackToTop("following");
    await page.locator('.pff-sidebar a[href*="#/ranking"]').click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-rank")
      .first()
      .waitFor();
    console.log(
      "PASS following illustration/novel tabs, pagination/dedup, reader/back, R18, native novel link, refresh and remembered startup",
    );

    const rankedGeometry = await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .evaluate((card) => {
        const rect = (selector) => {
          const r = card.querySelector(selector).getBoundingClientRect();
          return {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            bottom: r.bottom,
          };
        };
        return {
          rank: rect(".pff-rank"),
          byline: rect(".pff-byline"),
          caption: rect(".pff-caption"),
          avatar: rect(".pff-avatar"),
        };
      });
    console.log("Ranking geometry", JSON.stringify(rankedGeometry));
    if (process.env.PFF_SCREENSHOT)
      await page.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(".png", "-ranking.png"),
      });
    assert.ok(
      rankedGeometry.byline.height <= 24,
      "author row must not stretch to match the rank context",
    );
    assert.ok(
      rankedGeometry.rank.width > 25 && rankedGeometry.rank.width < 150,
      "rank context has its own compact area",
    );
    assert.ok(
      Math.abs(rankedGeometry.rank.y - rankedGeometry.byline.y) < 2,
      "rank context stays in the top-right metadata row",
    );
    assert.ok(
      rankedGeometry.caption.y - rankedGeometry.byline.bottom < 8,
      "caption follows the author without an empty grid row",
    );

    assert.equal(
      await page
        .getByRole("combobox", { name: /Ranking type|榜单类型/ })
        .locator("option")
        .count(),
      8,
    );
    assert.match(
      await page
        .getByRole("combobox", { name: /Age rating|年龄筛选/ })
        .locator('option[value="all"]')
        .innerText(),
      /^(All ages|全年龄)$/,
    );
    for (const [content, label] of [
      ["illust", "illustrations"],
      ["manga", "manga"],
    ]) {
      await page
        .locator(
          '.pff-app-page:not([hidden]) .pff-ranking-tabs a[href*="content=' +
            content +
            '"]',
        )
        .click();
      await page
        .locator(
          '.pff-app-page:not([hidden]) .pff-caption-expand[aria-expanded="false"]',
        )
        .first()
        .waitFor();
      assert.ok(calls.some((call) => call.includes("content=" + content)));
      await inspectSurface(label + "-100");
    }
    await page
      .locator(
        '.pff-app-page:not([hidden]) .pff-ranking-tabs a[href*="content=ugoira"]',
      )
      .click();
    assert.equal(
      await page
        .getByRole("combobox", { name: /Ranking type|榜单类型/ })
        .locator("option")
        .count(),
      2,
    );
    const retryMedia = page.locator(
      '.pff-app-page:not([hidden]) [data-work-id="401"] .pff-media',
    );
    await retryMedia.scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="401"] .pff-media',
        )?.dataset.animationState === "error",
    );
    await retryMedia.locator(".pff-animation-toggle").click();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="401"] .pff-media',
        )?.dataset.animationState === "playing",
    );
    assert.equal(
      await retryMedia.locator(".pff-animation-error").isVisible(),
      false,
    );
    await checkAnimationPreview(401, "ranking Ugoira");
    console.log(
      "PASS ranking Ugoira autoplay and retry after a failed ZIP request",
    );
    await page
      .locator(
        '.pff-app-page:not([hidden]) .pff-ranking-tabs a[href*="content=all"]',
      )
      .click();
    await page
      .locator(
        '.pff-app-page:not([hidden]) .pff-caption-expand[aria-expanded="false"]',
      )
      .first()
      .waitFor();
    await inspectSurface("ranking-100");
    await zoom(1.5);
    await inspectSurface("ranking-150");
    await zoom(1.75);
    const floating = page.locator(".pff-feed-position");
    await floating.waitFor({ state: "visible" });
    const progress = await floating.evaluate((n) => {
      const r = n.getBoundingClientRect();
      return {
        position: getComputedStyle(n.closest(".pff-reader-tools")).position,
        x: r.x,
        right: r.right,
        bottom: r.bottom,
        width: innerWidth,
        height: innerHeight,
        text: n.textContent,
      };
    });
    assert.equal(progress.position, "fixed");
    assert.ok(
      progress.x >= 0 && progress.right <= progress.width - 12,
      "progress floats inside a narrow window instead of hiding",
    );
    assert.ok(
      progress.bottom <= progress.height - 12,
      "progress floats above the bottom edge",
    );
    assert.match(progress.text, /1/);
    await checkBackToTop("ranking-175");
    if (process.env.PFF_SCREENSHOT)
      await page.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(
          ".png",
          "-floating-progress.png",
        ),
      });

    await zoom(1);
    const modeSelect = () =>
      page.getByRole("combobox", { name: /Ranking type|榜单类型/ });
    rankGate = Promise.withResolvers();
    const resumeRank = rankGate.resolve;
    await modeSelect().selectOption("weekly");
    await page.locator('.pff-sidebar a[href*="#/following"]').last().click();
    await page.locator('.pff-sidebar a[href*="#/ranking"]').click();
    resumeRank();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();
    for (const mode of [
      "monthly",
      "rookie",
      "original",
      "daily_ai",
      "male",
      "female",
      "daily",
    ]) {
      await modeSelect().selectOption(mode);
      await page
        .locator(".pff-app-page:not([hidden]) .pff-card")
        .first()
        .waitFor();
      assert.ok(calls.some((call) => call.includes("mode=" + mode)));
    }
    await page
      .getByRole("combobox", { name: /Age rating|年龄筛选/ })
      .selectOption("r18g");
    await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();
    assert.match(page.url(), /mode=r18g/);
    await page
      .getByRole("combobox", { name: /Age rating|年龄筛选/ })
      .selectOption("r18");
    assert.match(page.url(), /daily_r18/);
    await page
      .getByRole("combobox", { name: /Age rating|年龄筛选/ })
      .selectOption("all");
    await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();

    async function chooseDate(date) {
      await page.getByRole("button", { name: /^Calendar$|排行榜日历/ }).click();
      if (date === "2026-12-01") {
        await zoom(1.5);
        await inspectSurface("calendar-150");
        await zoom(1);
      }
      await page.locator("dialog[open] input[type=date]").fill(date);
      await page.getByRole("button", { name: /^Apply$|^应用$/ }).click();
    }
    rankFailures = 1;
    await chooseDate("2026-12-01");
    await page.locator(".pff-app-page:not([hidden]) .pff-end button").click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();
    rankEmpty = true;
    await chooseDate("2026-12-02");
    await page
      .locator(".pff-app-page:not([hidden]) .pff-end")
      .getByText(/No works|没有可用作品/)
      .waitFor();
    assert.equal(
      await page.locator(".pff-app-page:not([hidden]) .pff-card").count(),
      0,
    );
    rankEmpty = false;
    await page.getByRole("button", { name: /^Calendar$|排行榜日历/ }).click();
    await page.locator("dialog[open] input[type=date]").fill("2026-12-03");
    await page.getByRole("button", { name: /^Apply$|^应用$/ }).click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-rank")
      .first()
      .waitFor();
    assert.match(page.url(), /date=20261203/);
    await page.getByRole("button", { name: /Next day|后一天/ }).click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-rank")
      .first()
      .waitFor();
    assert.match(page.url(), /date=20261204/);
    const latestImageReads = calls.filter((url) =>
      url.startsWith("/ajax/illust/201/pages"),
    ).length;
    await page
      .getByRole("button", { name: /^Latest$|^最新榜单$/ })
      .last()
      .click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-rank")
      .first()
      .waitFor();
    assert.ok(!page.url().includes("date="));
    await page
      .locator(
        '.pff-app-page:not([hidden]) [data-work-id="201"] .pff-page-save',
      )
      .first()
      .waitFor();
    assert.ok(
      calls.filter((url) => url.startsWith("/ajax/illust/201/pages")).length >
        latestImageReads,
      "ranking refresh also invalidates edited image metadata",
    );
    await page
      .locator(".pff-app-page:not([hidden]) .pff-end")
      .scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () =>
        document.querySelectorAll(
          ".pff-app-page:not([hidden]) .pff-stream>.pff-card",
        ).length === 3,
    );
    assert.ok(
      calls.some(
        (x) =>
          x.includes("format=json") &&
          x.includes("p=2") &&
          x.includes("date=20261204"),
      ),
    );
    assert.equal(
      await page
        .locator('.pff-app-page:not([hidden]) [data-work-id="202"]')
        .count(),
      1,
    );
    await checkAnimation(203, "mixed ranking, next page after dedup");
    assert.deepEqual(
      await page
        .locator('.pff-app-page:not([hidden]) [data-work-id="203"]')
        .evaluate((card) => [
          card.dataset.page,
          card.dataset.index,
          card.dataset.total,
        ]),
      ["2", "2", "2"],
    );
    await page
      .locator(".pff-app-page:not([hidden]) .pff-title a")
      .first()
      .click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-thread-view>.pff-card")
      .waitFor();
    assert.match(page.url(), /#\/artworks\/201/);
    const comments = page.locator(
      ".pff-app-page:not([hidden]) .pff-thread-comments",
    );
    await comments.scrollIntoViewIfNeeded();
    const moreComments = comments.locator(":scope > button");
    await moreComments.waitFor({ state: "visible" });
    await moreComments.click();
    const roots = comments.locator(
      ":scope > .pff-thread-list > .pff-thread-comment",
    );
    await roots.nth(1).waitFor();
    await roots
      .first()
      .getByRole("button", { name: /Show replies|查看回复/ })
      .click();
    await comments.locator(".pff-thread-replies .pff-thread-comment").waitFor();
    await comments
      .locator(".pff-thread-emoji")
      .first()
      .evaluate((image) => image.decode());
    await comments
      .locator(".pff-thread-stamp")
      .evaluate((image) => image.decode());
    await moreComments.click();
    await roots.nth(2).waitFor();
    assert.equal(
      await roots.count(),
      3,
      "comments deduplicate repeated entries across pages",
    );
    console.log(
      "PASS comment retry, emoji, stickers, replies and paginated dedup",
    );
    assert.ok(
      (
        await page
          .locator('.pff-sidebar a[aria-current="page"]')
          .getAttribute("href")
      ).includes("#/ranking"),
      "artwork keeps its source section selected",
    );
    await zoom(1.5);
    await inspectSurface("artwork-150");
    await checkBackToTop("artwork-150");
    await zoom(1);
    for (const selector of [
      ".pff-thread-author-works",
      ".pff-thread-related",
    ]) {
      const block = page.locator(".pff-app-page:not([hidden]) " + selector);
      await block.scrollIntoViewIfNeeded();
      await block.locator('a.pff-thread-tile[href="/artworks/501"]').click();
      await checkAnimation(501, "artwork opened through " + selector);
      await page.goBack();
      await page
        .locator('.pff-app-page:not([hidden]) [data-work-id="201"]')
        .waitFor();
      await checkHiddenAnimations();
    }
    await page.goBack();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-rank")
      .first()
      .waitFor();
    await page
      .locator(
        '.pff-app-page:not([hidden]) .pff-ranking-tabs a[href*="content=novel"]',
      )
      .click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-novel-title")
      .waitFor();
    await page
      .locator(
        '.pff-app-page:not([hidden]) .pff-caption-expand[aria-expanded="false"]',
      )
      .first()
      .waitFor();
    await zoom(1.5);
    await inspectSurface("novels-150");
    const novelLayout = await page
      .locator(".pff-app-page:not([hidden]) .pff-novel-card")
      .evaluate((card) => {
        const caption = card
            .querySelector(".pff-caption")
            .getBoundingClientRect(),
          cover = card
            .querySelector(".pff-novel-cover")
            .getBoundingClientRect(),
          meta = card.querySelector(".pff-novel-meta").getBoundingClientRect();
        return {
          captionRight: caption.right,
          coverLeft: cover.left,
          captionBottom: caption.bottom,
          coverBottom: cover.bottom,
          metaTop: meta.top,
        };
      });
    assert.ok(
      novelLayout.captionRight <= novelLayout.coverLeft,
      "novel cover does not overlap caption",
    );
    assert.ok(
      novelLayout.metaTop >=
        Math.max(novelLayout.captionBottom, novelLayout.coverBottom) - 1,
      "novel metadata follows the summary and cover",
    );
    await zoom(1);
    await page
      .getByRole("combobox", { name: /Work language|作品语言/ })
      .selectOption("ja");
    await page
      .locator(".pff-app-page:not([hidden]) .pff-novel-title")
      .waitFor();
    assert.ok(
      calls.some(
        (x) => x.includes("/ajax/ranking/novel?") && x.includes("work_lang=ja"),
      ),
    );
    await page.locator(".pff-app-page:not([hidden]) .pff-novel-title").click();
    await page.locator(".pff-app-page:not([hidden]) .pff-novel-text").waitFor();
    assert.match(
      await page
        .locator(".pff-app-page:not([hidden]) .pff-novel-text")
        .innerText(),
      /First chapter/,
    );
    assert.equal(
      await page
        .locator(".pff-app-page:not([hidden]) .pff-novel-text ruby")
        .count(),
      1,
    );
    await zoom(1.5);
    await inspectSurface("novel-reader-150");
    await zoom(1);
    const embedded = page.locator(
      ".pff-app-page:not([hidden]) .pff-novel-text figure button",
    );
    await embedded.click();
    await page.waitForFunction(
      () =>
        !document.querySelector(
          ".pff-app-page:not([hidden]) .pff-novel-text figure button",
        ).disabled,
    );
    assert.ok(calls.some((url) => url.startsWith("/ajax/illust/777?")));
    assert.equal(
      calls.some((url) => url.startsWith("/ajax/illust/777/pages")),
      false,
      "hidden embedded artwork cannot load image URLs",
    );
    await page.getByRole("button", { name: /Page 1|跳到第 1 页/ }).click();
    const jumpTop = await page
      .locator(".pff-app-page:not([hidden]) .pff-novel-page")
      .first()
      .evaluate((node) => node.getBoundingClientRect().top);
    assert.ok(jumpTop >= 53, "novel page jumps clear the sticky heading");
    const novelActions = page.locator(
      ".pff-app-page:not([hidden]) .pff-novel-actions",
    );
    await novelActions
      .getByRole("button", { name: /^Bookmark$|^收藏$/ })
      .click();
    await page.waitForFunction(
      () =>
        document
          .querySelector(
            '.pff-app-page:not([hidden]) .pff-novel-actions button[aria-label="收藏"]',
          )
          .getAttribute("aria-pressed") === "true",
    );
    assert.equal(novelBookmarkRequest.restrict, 1);
    await novelActions
      .getByRole("button", { name: /^Bookmark$|^收藏$/ })
      .click();
    await page.waitForFunction(
      () =>
        document
          .querySelector(".pff-app-page:not([hidden]) .pff-action-bookmark")
          ?.getAttribute("aria-pressed") === "false",
    );
    const settingsBackup = await page.evaluate(() => {
      const keys = ["pff-card-preferences", "pdl-site-state"];
      const values = keys.map((key) => localStorage.getItem(key));
      keys.forEach((key) => localStorage.setItem(key, "{broken"));
      return values;
    });
    await novelActions
      .getByRole("button", { name: /^Bookmark$|^收藏$/ })
      .click();
    await page.waitForFunction(
      () =>
        document
          .querySelector(".pff-app-page:not([hidden]) .pff-action-bookmark")
          ?.getAttribute("aria-pressed") === "true",
    );
    assert.equal(
      novelBookmarkRequest.restrict,
      0,
      "invalid optional preferences fall back safely",
    );
    await page.evaluate(
      (values) =>
        ["pff-card-preferences", "pdl-site-state"].forEach((key, index) =>
          values[index] === null
            ? localStorage.removeItem(key)
            : localStorage.setItem(key, values[index]),
        ),
      settingsBackup,
    );
    await novelActions.getByRole("button", { name: /^Like$|^点赞$/ }).click();
    await page.waitForFunction(
      () =>
        document
          .querySelector(
            ".pff-app-page:not([hidden]) .pff-novel-actions button",
          )
          .getAttribute("aria-pressed") === "true",
    );
    await novelActions.locator(".pff-share-menu > summary").click();
    await novelActions
      .getByRole("button", { name: /Copy link|复制链接/ })
      .click();
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      "https://www.pixiv.net/novel/show.php?id=301",
    );
    const novelColors = await novelActions.evaluate((n) => ({
      like: getComputedStyle(n.querySelector(".pff-action-like")).color,
      bookmark: getComputedStyle(n.querySelector(".pff-action-bookmark")).color,
      fill: getComputedStyle(n.querySelector(".pff-action-bookmark svg")).fill,
    }));
    assert.notEqual(
      novelColors.like,
      novelColors.bookmark,
      "Pixiv like and bookmark retain distinct state colors",
    );
    assert.equal(
      novelColors.fill,
      novelColors.bookmark,
      "saved novels show a filled bookmark heart",
    );
    await novelActions.locator(".pff-share-menu > summary").click();

    await page.goBack();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-novel-title")
      .waitFor();
    assert.equal(
      await page.locator(".pff-actions-menu[open]").count(),
      0,
      "returning closes menus from the previous view",
    );
    assert.equal(
      await page
        .locator(".pff-app-page:not([hidden]) .pff-action-bookmark")
        .first()
        .getAttribute("aria-pressed"),
      "true",
      "novel bookmark state returns to the list",
    );
    assert.equal(
      await page
        .locator(".pff-app-page:not([hidden]) .pff-action-like")
        .first()
        .getAttribute("aria-pressed"),
      "true",
      "novel like state returns to the list",
    );
    await page
      .getByRole("button", { name: /^(Settings|设置)$/, exact: true })
      .click();
    await zoom(1.5);
    await inspectSurface("settings-150");
    const modal = await page.locator("dialog[open]").boundingBox();
    const width = await page.evaluate(() => innerWidth);
    assert.ok(
      modal.x >= 0 && modal.x + modal.width <= width,
      "settings dialog fits the viewport",
    );
    await zoom(1);
    await page
      .getByRole("combobox", { name: /Start page|启动页/ })
      .selectOption("ranking");
    await page.locator("dialog[open] button").filter({ hasText: "×" }).click();
    await page.getByRole("button", { name: /^(Settings|设置)$/ }).click();
    await page
      .getByRole("button", { name: /Download settings|下载设置/, exact: true })
      .click();
    await page.locator(".modal-backdrop").waitFor();
    await zoom(1.5);
    const settingsSurface = page.locator(".pff-modal-surface");
    await page
      .locator(".modal-transition")
      .evaluate((node) =>
        Promise.all(
          node.getAnimations().map((animation) => animation.finished),
        ),
      );
    const surfaceStyle = await settingsSurface.evaluate((node) => {
      const r = node.getBoundingClientRect(),
        style = getComputedStyle(node);
      return {
        background: style.backgroundColor,
        image: style.backgroundImage,
        primary: style.getPropertyValue("--color-primary-500").trim(),
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: innerWidth,
        height: innerHeight,
      };
    });
    assert.equal(surfaceStyle.background, "rgb(0, 0, 0)");
    assert.equal(surfaceStyle.image, "none");
    assert.equal(surfaceStyle.primary, "0 150 250");
    assert.ok(
      surfaceStyle.left >= 0 &&
        surfaceStyle.right <= surfaceStyle.width &&
        surfaceStyle.top >= 0 &&
        surfaceStyle.bottom <= surfaceStyle.height,
      "download settings fit the viewport at 150%",
    );
    await inspectSurface("download-settings-150");
    await settingsSurface
      .getByText(/^(Feedback & credits|反馈与致谢)$/, { exact: true })
      .first()
      .click();
    const projectUrl = "https://github.com/EndEdge/pixiv-follow-flow";
    assert.equal(
      await settingsSurface
        .getByRole("link", { name: /^(Project repository|项目仓库)$/ })
        .getAttribute("href"),
      projectUrl,
    );
    assert.equal(
      await settingsSurface
        .getByRole("link", { name: /Report an issue or suggest|反馈问题或提出建议/ })
        .getAttribute("href"),
      projectUrl + "/issues",
    );
    assert.equal(
      await settingsSurface
        .getByRole("link", { name: "Pixiv Following Feed", exact: true })
        .getAttribute("href"),
      projectUrl,
    );
    assert.equal(
      await settingsSurface
        .getByRole("link", { name: "Pixiv-Downloader", exact: true })
        .getAttribute("href"),
      "https://github.com/drunkg00se/Pixiv-Downloader",
    );
    assert.equal(
      await settingsSurface
        .getByRole("link", { name: /Third-party licenses|第三方许可与致谢/ })
        .getAttribute("href"),
      projectUrl + "/blob/main/extension/THIRD-PARTY-NOTICES.txt",
    );
    assert.equal(await settingsSurface.locator("img").count(), 0);
    assert.doesNotMatch(
      await settingsSurface.innerText(),
      /赞赏|赞助|打赏|扫码|Donate|buy me|give me a/i,
    );
    assert.equal(
      await settingsSurface.locator('a[href*="Pixiv-Downloader/issues"]').count(),
      0,
    );
    await inspectSurface("feedback-credits-150");
    console.log("PASS project feedback links, upstream attribution, and no copied sponsorship");
    await zoom(1);
    await page
      .locator(".modal-backdrop")
      .getByRole("button", { name: "✕", exact: true })
      .click();
    await page.locator(".modal-backdrop").waitFor({ state: "detached" });
    await page.goto("https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1");
    await page
      .locator(".pff-app-page:not([hidden]) .pff-novel-title")
      .waitFor();
    assert.match(page.url(), /#\/ranking/);
    await page.reload();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-novel-title")
      .waitFor();
    await page.locator('.pff-sidebar a[href*="\#/following"]').last().click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();

    const card = page.locator(
      '.pff-app-page:not([hidden]) [data-work-id="101"]',
    );
    await card.locator('[data-stat="bookmark"]').click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('.pff-app-page:not([hidden]) [data-stat="bookmark"]')
          .getAttribute("aria-pressed") === "true",
    );
    await card.locator(".pff-title a").click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-thread-view>.pff-card")
      .waitFor();
    assert.equal(
      await page
        .locator('.pff-app-page:not([hidden]) [data-stat="bookmark"]')
        .getAttribute("aria-pressed"),
      "true",
    );
    await page
      .locator(".pff-app-page:not([hidden]) .pff-author-name")
      .first()
      .click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-artist-name")
      .waitFor();
    assert.match(page.url(), /#\/users\/10/);
    await checkAnimation(501, "author all works from artwork byline");
    assert.ok(
      (
        await page
          .locator('.pff-sidebar a[aria-current="page"]')
          .getAttribute("href")
      ).includes("#/following"),
      "artist keeps its source section selected",
    );
    await zoom(1.5);
    await inspectSurface("artist-150");
    await zoom(1);
    const follow = page.locator(
      ".pff-app-page:not([hidden]) .pff-follow-button",
    );
    await follow.click();
    await page.waitForFunction(
      () =>
        document
          .querySelector(".pff-app-page:not([hidden]) .pff-follow-button")
          .getAttribute("aria-pressed") === "false",
    );
    await follow.click();
    await page.waitForFunction(
      () =>
        document
          .querySelector(".pff-app-page:not([hidden]) .pff-follow-button")
          .getAttribute("aria-pressed") === "true",
    );
    await page
      .locator("iframe.pff-native-recommendations:not([aria-hidden])")
      .waitFor()
      .catch(async (e) => {
        console.log(
          "FOLLOW",
          await follow.getAttribute("aria-pressed"),
          await page.locator("iframe.pff-native-recommendations").count(),
          errors,
        );
        for (const f of page.frames())
          if (f !== page.mainFrame())
            console.log("FRAME", f.url(), await f.locator("body").innerText());
        throw e;
      });
    assert.equal(
      await page
        .frameLocator("iframe.pff-native-recommendations")
        .getByText("Native recommendation")
        .isVisible(),
      true,
    );

    await page.goBack();
    await page.goBack();
    await card.waitFor();
    await card.locator(".pff-zoom").first().click();
    await page.locator("dialog.pff-viewer[open] img").waitFor();
    assert.match(
      await page.locator("dialog.pff-viewer[open] img").getAttribute("src"),
      /img-original/,
    );
    await page.waitForFunction(
      () =>
        document
          .querySelector(".pff-viewer[open]")
          ?.getAttribute("aria-busy") === "false",
    );
    if (process.env.PFF_SCREENSHOT)
      await page.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(
          ".png",
          "-original-preview.png",
        ),
      });
    await page.locator(".pff-viewer[open] .pff-preview-next").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() =>
      document.querySelector(".pff-viewer[open] img")?.src.includes("101_1"),
    );
    await page.locator(".pff-viewer[open] .pff-preview-previous").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() =>
      document.querySelector(".pff-viewer[open] img")?.src.includes("101_0"),
    );
    await zoom(1.75);
    await page.waitForFunction(
      () =>
        document
          .querySelector(".pff-viewer[open]")
          ?.getAttribute("aria-busy") === "false",
    );
    await page.locator(".pff-viewer[open] img").focus();
    await page.keyboard.press("Enter");
    await page.locator(".pff-viewer[open].pff-original").waitFor();
    const zoomedNext = await page
      .locator(".pff-viewer[open] .pff-preview-next")
      .boundingBox();
    const previewSize = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }));
    assert.ok(
      zoomedNext.x >= 0 &&
        zoomedNext.x + zoomedNext.width <= previewSize.width &&
        zoomedNext.y >= 0 &&
        zoomedNext.y + zoomedNext.height <= previewSize.height,
      "preview navigation stays usable at original size",
    );
    await page.locator(".pff-viewer[open] .pff-preview-next").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() =>
      document.querySelector(".pff-viewer[open] img")?.src.includes("101_1"),
    );
    assert.equal(
      await page.locator(".pff-viewer[open].pff-original").count(),
      0,
      "changing pages resets to fit",
    );
    await page.locator(".pff-viewer[open] .pff-preview-previous").click();
    await page.waitForFunction(() =>
      document.querySelector(".pff-viewer[open] img")?.src.includes("101_0"),
    );
    await page.keyboard.press("Escape");
    await zoom(1);
    await card.locator(".pff-zoom").first().click();
    await page.locator(".pff-viewer[open]").waitFor();
    await page.mouse.click(5, 5);
    await page.locator(".pff-viewer[open]").waitFor({ state: "hidden" });
    await worker.evaluate(() => {
      globalThis.completedFixture = [];
      chrome.downloads.onChanged.addListener(async (change) => {
        if (change.state?.current === "complete") {
          const [item] = await chrome.downloads.search({ id: change.id });
          completedFixture.push({ filename: item.filename, state: item.state });
        }
      });
    });
    const mangaRail = card.locator(".pff-rail");
    await mangaRail.scrollIntoViewIfNeeded();
    await mangaRail.evaluate((node) =>
      node.scrollTo({ left: 0, behavior: "instant" }),
    );
    const railBox = await mangaRail.boundingBox();
    const dragX = railBox.x + railBox.width * 0.7,
      dragY = railBox.y + railBox.height * 0.4;
    await page.mouse.move(dragX, dragY);
    await page.mouse.down();
    await page.mouse.move(dragX - 100, dragY, { steps: 5 });
    const releasedAt = await mangaRail.evaluate((node) => node.scrollLeft);
    await page.mouse.up();
    await page.waitForFunction(
      (left) =>
        document.querySelector(
          '.pff-app-page:not([hidden]) [data-work-id="101"] .pff-rail',
        ).scrollLeft >
        left + 2,
      releasedAt,
    );
    assert.equal(
      await page.locator(".pff-viewer[open]").count(),
      0,
      "a manga drag never opens the image preview",
    );
    await page.mouse.wheel(0, 1);
    await mangaRail.evaluate((node) =>
      node.scrollTo({ left: 0, behavior: "instant" }),
    );
    console.log(
      "PASS twelve-line folding boundary, native hidden-novel destination and mouse-release manga glide",
    );
    imageGate = Promise.withResolvers();
    const releaseImage = imageGate.resolve;
    await card.hover();
    await card.locator(".pff-page-save").first().click();
    await card.locator(".pff-next").click();
    await card.locator(".pff-page-save").nth(1).click();
    assert.equal(
      await card.locator('.pff-page-save[aria-busy="true"]').count(),
      2,
    );
    await card.locator(".pff-title a").click();
    const activeCopies = page.locator(
      '.pff-app-page:not([hidden]) [data-work-id="101"] .pff-page-save[aria-busy="true"]',
    );
    await activeCopies.nth(1).waitFor();
    assert.equal(
      await activeCopies.count(),
      2,
      "new views reflect the active independent page downloads",
    );
    await page.locator('.pff-sidebar a[href*="#/ranking"]').click();
    releaseImage();
    const end = Date.now() + 7000;
    let saved = [];
    while (Date.now() < end) {
      saved = await worker.evaluate(() => globalThis.completedFixture);
      if (saved.length === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (saved.length !== 2) {
      console.log(
        "DOWNLOADS",
        await worker.evaluate(() => chrome.downloads.search({})),
      );
      console.log(
        "MEDIA CALLS",
        calls.filter((x) => x.includes("original")),
      );
      await page.locator('.pff-sidebar a[href*="#/following"]').last().click();
      console.log("UI", await card.innerText());
      console.log(
        "EXTENSION ERRORS",
        await cdp.send("Extensions.getErrors", { id }).catch(() => null),
      );
    }
    assert.equal(
      saved.length,
      2,
      "both independent page downloads continue after navigating",
    );
    for (let i = 0; i < 2; i++) {
      const item = saved.find((x) =>
        x.filename.includes("101_p00" + (i + 1) + ".png"),
      );
      assert.ok(item, JSON.stringify(saved));
      assert.deepEqual(fs.readFileSync(item.filename), originalBytes);
    }
    await page.locator('.pff-sidebar a[href*="#/following"]').last().click();
    await card.waitFor();
    await page.waitForFunction(
      () =>
        document.querySelectorAll(
          '.pff-app-page:not([hidden]) .pff-page-save[data-history="saved"]',
        ).length > 0,
    );
    if (process.env.PFF_SCREENSHOT)
      await page.screenshot({ path: process.env.PFF_SCREENSHOT });

    await page
      .getByRole("button", { name: /^Batch download$|^批量下载$/ })
      .click();
    const batchPanel = page.locator(".pff-download-panel");
    await batchPanel.waitFor();
    assert.equal(
      await batchPanel.evaluate(
        (node) => getComputedStyle(node).backgroundColor,
      ),
      "rgb(0, 0, 0)",
    );
    await page.keyboard.press("Escape");
    await batchPanel.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: /^Batch download$|^批量下载$/ })
      .click();
    await batchPanel.waitFor();
    await batchPanel
      .getByText(/Custom pages|自定义页数/, { exact: true })
      .click();
    await batchPanel.locator('input[type="number"]').nth(0).fill("1");
    await batchPanel.locator('input[type="number"]').nth(1).fill("1");
    await batchPanel.locator('label:has(input[value="ugoira"])').click();
    await worker.evaluate(() => {
      globalThis.completedFixture = [];
    });
    await batchPanel
      .getByRole("button", { name: /Current.*list|当前关注列表/ })
      .click();
    await batchPanel
      .getByText(
        /Completed: 2\. Failed: 0\. Excluded: 1\.|已完成 2，失败 0，已跳过 1/,
      )
      .waitFor();
    const bulkFiles = await worker.evaluate(() => globalThis.completedFixture);
    assert.equal(
      bulkFiles.length,
      4,
      "the configured page range and artwork filters control real batch downloads",
    );
    for (const item of bulkFiles)
      assert.deepEqual(fs.readFileSync(item.filename), originalBytes);
    if (process.env.PFF_SCREENSHOT)
      await page.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(".png", "-batch-download.png"),
      });
    await page.mouse.click(2, 2);
    await batchPanel.waitFor({ state: "detached" });
    console.log(
      "PASS batch panel contrast, Escape/outside close, filters, page range, localized results and four real downloads",
    );

    await page.locator('.pff-sidebar a[href*="#/users/99"]').click();
    await page
      .locator(".pff-app-page:not([hidden]) .pff-artist-name")
      .waitFor();
    assert.ok(
      (
        await page
          .locator('.pff-sidebar a[aria-current="page"]')
          .getAttribute("href")
      ).includes("#/users/99"),
      "own profile stays selected",
    );
    await page.goBack();
    await card.waitFor();
    assert.ok(
      (
        await page
          .locator('.pff-sidebar a[aria-current="page"]')
          .getAttribute("href")
      ).includes("#/following"),
      "Back restores the selected section",
    );
    const nativePage = context.waitForEvent("page");
    await page
      .locator(
        ".pff-app-page:not([hidden]) .pff-list-toolbar a[data-pff-native]",
      )
      .last()
      .click();
    const originalPage = await nativePage;
    await originalPage.waitForLoadState();
    assert.equal(await originalPage.locator(".pff-app").count(), 0);
    assert.ok(!originalPage.url().includes("pff-flow"));
    await originalPage.close();
    const reopened = await context.newPage();
    reopened.on("pageerror", (error) => errors.push(error.message));
    await page.close();
    await reopened.goto(
      "https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1",
    );
    await reopened
      .locator(".pff-app-page:not([hidden]) .pff-novel-title")
      .waitFor();
    assert.match(reopened.url(), /#\/ranking/);
    for (const [route, id] of [
      ["/users/10", 501],
      ["/ranking?content=ugoira&mode=daily", 401],
    ]) {
      await reopened.goto(
        "https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1#" + route,
      );
      await checkAnimation(id, "direct flow entry " + route, reopened);
      await reopened.reload();
      await checkAnimation(id, "refresh " + route, reopened);
    }
    await reopened.goto(
      "https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1#/ranking?content=all&mode=daily",
    );
    await reopened
      .locator(
        '.pff-app-page:not([hidden]) .pff-caption-expand[aria-expanded="false"]',
      )
      .first()
      .waitFor();
    if (process.env.PFF_SCREENSHOT) {
      await reopened.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(".png", "-final-ranking.png"),
      });
      await worker.evaluate(async (url) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
        await chrome.tabs.setZoom(tab.id, 1);
      }, reopened.url());
      // Capture the same CSS viewport as 150% without Chrome's zoom compositor artifacts.
      await reopened.setViewportSize({ width: 830, height: 580 });
      await reopened.goto(
        "https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1#/following?content=novel",
      );
      await reopened
        .locator(
          '.pff-app-page:not([hidden]) .pff-caption-expand[aria-expanded="false"]',
        )
        .first()
        .waitFor();
      await reopened.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(
          ".png",
          "-final-following-novels.png",
        ),
      });
      await reopened.evaluate(
        () => (document.documentElement.dataset.theme = "light"),
      );
      await reopened.waitForFunction(() => {
        const rgb = getComputedStyle(
          document.querySelector(".pff-stream > .pff-card"),
        ).backgroundColor.match(/\d+/g);
        return rgb.slice(0, 3).every((value) => Number(value) >= 245);
      });
      const light = await reopened.locator(".pff-app").evaluate((n) => ({
        surface: getComputedStyle(n).getPropertyValue("--pff-surface").trim(),
        accent: getComputedStyle(n).getPropertyValue("--pff-accent").trim(),
      }));
      assert.equal(light.surface, "#fff");
      assert.equal(light.accent, "#0096fa");
      fixtureTheme = "light";
      await reopened.reload();
      await reopened
        .locator(
          '.pff-app-page:not([hidden]) .pff-caption-expand[aria-expanded="false"]',
        )
        .first()
        .waitFor();
      await reopened.screenshot({
        path: process.env.PFF_SCREENSHOT.replace(".png", "-light-novels.png"),
      });
    }
    const retainedSettings = await reopened.evaluate(() => {
      const settings = localStorage.getItem("pdl-download-setting");
      for (const key of [
        "pff-card-preferences",
        "pdl-client-state",
        "pdlSetting",
        "pdl-downloader_option",
      ])
        localStorage.setItem(key, "{broken");
      return settings;
    });
    await reopened.reload();
    await reopened
      .locator(".pff-app-page:not([hidden]) .pff-card")
      .first()
      .waitFor();
    await reopened.getByRole("button", { name: /^(Settings|设置)$/ }).click();
    await reopened
      .getByRole("button", { name: /Download settings|下载设置/, exact: true })
      .click();
    await reopened.locator(".pff-modal-surface").waitFor();
    assert.deepEqual(
      JSON.parse(
        await reopened.evaluate(() =>
          localStorage.getItem("pdl-download-setting"),
        ),
      ),
      JSON.parse(retainedSettings),
      "recovering damaged old settings preserves valid download naming and paths",
    );
    await reopened.keyboard.press("Escape");
    console.log(
      "PASS recovery from damaged current and legacy settings without losing valid download paths",
    );
    // Use real Chrome FileSystemDirectoryHandles from this temporary profile's
    // origin-private filesystem. The native user-directory picker is not involved.
    adultExample = true;
    await reopened.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const normal = await root.getDirectoryHandle("review-normal", {
        create: true,
      });
      const adult = await root.getDirectoryHandle("review-adult", {
        create: true,
      });
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("PdlHistory");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result,
            tx = db.transaction("filehandle", "readwrite");
          tx.objectStore("filehandle").put(normal, "directory-handle");
          tx.objectStore("filehandle").put(adult, "pixiv-r18");
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
      localStorage.setItem(
        "pdl-download-setting",
        JSON.stringify({
          directoryTemplate: "Normal",
          filenameTemplate: "{id}_p{page1}",
          useFileSystemAccessApi: true,
          filenameConflictAction: "uniquify",
        }),
      );
      localStorage.setItem(
        "pff-card-preferences",
        JSON.stringify({
          duplicates: "allow",
          useR18Directory: true,
          r18DirectoryTemplate: "Adult",
        }),
      );
    });
    await reopened.goto(
      "https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1#/following",
    );
    await reopened.reload();
    for (const id of [101, 102]) {
      const button = reopened
        .locator(
          '.pff-app-page:not([hidden]) [data-work-id="' +
            id +
            '"] .pff-page-save',
        )
        .first();
      await button.click();
      await reopened.waitForFunction(
        (id) =>
          document
            .querySelector(
              '.pff-app-page:not([hidden]) [data-work-id="' +
                id +
                '"] .pff-page-save',
            )
            ?.getAttribute("aria-busy") !== "true",
        id,
      );
    }
    await reopened.waitForFunction(async () => {
      try {
        const root = await navigator.storage.getDirectory();
        for (const [folder, sub, id] of [
          ["review-normal", "Normal", 101],
          ["review-adult", "Adult", 102],
        ]) {
          const target = await (
            await root.getDirectoryHandle(folder)
          ).getDirectoryHandle(sub);
          if (
            !(await (await target.getFileHandle(id + "_p001.png")).getFile())
              .size
          )
            return false;
        }
        return true;
      } catch {
        return false;
      }
    });
    const directFiles = await reopened
      .evaluate(async () => {
        const root = await navigator.storage.getDirectory(),
          files = [];
        for (const [folder, sub, id, wrong] of [
          ["review-normal", "Normal", 101, "Adult"],
          ["review-adult", "Adult", 102, "Normal"],
        ]) {
          const base = await root.getDirectoryHandle(folder),
            target = await base.getDirectoryHandle(sub);
          const file = await (
            await target.getFileHandle(id + "_p001.png")
          ).getFile();
          const bytes = await file.arrayBuffer(),
            digest = await crypto.subtle.digest("SHA-256", bytes);
          let mixed = false;
          try {
            await base.getDirectoryHandle(wrong);
            mixed = true;
          } catch {}
          files.push({
            size: bytes.byteLength,
            hash: Array.from(new Uint8Array(digest), (byte) =>
              byte.toString(16).padStart(2, "0"),
            ).join(""),
            mixed,
          });
        }
        return files;
      })
      .catch(async (error) => {
        console.log(
          "FSA diagnostics",
          await reopened.evaluate(async () => {
            const root = await navigator.storage.getDirectory();
            const directories = {};
            for await (const [name, handle] of root.entries()) {
              if (handle.kind === "directory") {
                const children = [];
                for await (const [child, entry] of handle.entries()) {
                  const files = [];
                  if (entry.kind === "directory")
                    for await (const [file] of entry.entries())
                      files.push(file);
                  children.push({ child, files });
                }
                directories[name] = children;
              }
            }
            return {
              directories,
              errors: [...document.querySelectorAll(".pff-actions-recovery")]
                .map((node) => node.textContent)
                .filter(Boolean),
            };
          }),
        );
        throw error;
      });
    for (const file of directFiles) {
      assert.equal(file.size, originalBytes.length);
      assert.equal(
        file.hash,
        createHash("sha256").update(originalBytes).digest("hex"),
      );
      assert.equal(file.mixed, false);
    }
    console.log(
      "PASS real File System Access writes, custom naming, and isolated standard/R18 folders",
    );
    await checkContextReload(reopened);
    assert.deepEqual(errors, []);
    console.log(
      "PASS native layouts, centered shell, all category controls, rank dedup and date pinning, details/back, novel reading, language, startup preference, refresh; author navigation, shared bookmarks, original preview, parallel native downloads across navigation; no page errors.",
    );
  } finally {
    await context?.close();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
