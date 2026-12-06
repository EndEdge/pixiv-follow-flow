const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
function run(file, context = {}) {
  const c = vm.createContext({
    URL,
    URLSearchParams,
    Date,
    console,
    ...context,
  });
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../extension", file), "utf8"),
    c,
  );
  return c;
}
test("plain Pixiv URLs stay native; only the explicit flow entry is active", () => {
  const {
    PFF: { routes: r },
  } = run("routes.js");
  for (const path of [
    "/bookmark_new_illust.php",
    "/ranking.php",
    "/novel/bookmark_new.php",
    "/novel/bookmark_new_r18.php",
    "/artworks/123",
    "/users/123",
    "/users/123/novels",
    "/bookmark_new_illust.php?pff-native=1",
    "/bookmark_new_illust.php?pff-flow=1&pff-native=1",
  ])
    assert.equal(
      r.active(new URL("https://www.pixiv.net" + path)),
      false,
      path,
    );
  assert.equal(
    r.active(new URL("https://www.pixiv.net" + r.href("/ranking"))),
    true,
  );
  assert.equal(
    r.active(new URL("https://other.example" + r.href("/ranking"))),
    false,
  );
  for (const [hash, kind] of [
    ["#/following", "following"],
    ["#/ranking?content=novel", "ranking"],
    ["#/artworks/123", "work"],
    ["#/users/123/manga", "artist"],
    ["#/novels/123", "novel"],
  ])
    assert.equal(r.parse(hash).kind, kind);
  assert.equal(
    r.artistFlowHref("/users/123/manga"),
    r.href("/users/123/manga"),
  );
  assert.equal(
    r.artistFlowHref("/users/123/novels"),
    r.href("/users/123/novels"),
  );
  assert.equal(r.parse("#/users/123/novels").tab, "novels");
  assert.equal(
    r.native({ kind: "artist", id: "123", tab: "novels" }),
    "/users/123/novels",
  );
  const novels = r.parse("#/following?content=novel&mode=r18&p=3");
  assert.equal(novels.content, "novel");
  assert.equal(novels.page, 3);
  assert.equal(r.native(novels), "/novel/bookmark_new_r18.php?p=3");
  assert.equal(
    r.native({ ...novels, page: 1, mode: "all" }),
    "/novel/bookmark_new.php",
  );
});
test("following novels use the novel feed, official order, viewer rules and final page", async () => {
  const calls = [];
  const document = {
    documentElement: { lang: "ja" },
    getElementById: () => ({
      textContent: JSON.stringify({
        props: {
          pageProps: {
            serverSerializedPreloadedState: {
              userData: { self: { id: "99", adult: true, xRestrict: 2 } },
              mute: { userIds: [], tags: ["Muted"] },
            },
          },
        },
      }),
    }),
    querySelector: () => null,
  };
  const items = [301, 302, 999].map((id) => ({
    id,
    userId: "10",
    userName: "Fictional Writer",
    title: "Novel " + id,
    description: "A fictional summary",
    textCount: 54,
    xRestrict: 1,
    url: "https://source.pixiv.net/novel-cover.png",
    tags: id === 301 ? ["Muted"] : [],
  }));
  const {
    PFF: { api },
  } = run("api.js", {
    PFFI18n: { t: (k) => k },
    document,
    location: { search: "?pff-flow=1&tag=Group" },
    fetch: async (path, init) => {
      const url = new URL(path, "https://www.pixiv.net");
      calls.push({ url, signal: init.signal });
      const novel = url.pathname.endsWith("/novel");
      const ids = novel
        ? url.searchParams.get("p") === "3"
          ? []
          : ["302", "301"]
        : ["6"];
      return {
        ok: true,
        status: 200,
        json: async () => ({
          error: false,
          body: {
            thumbnails: novel
              ? { novel: items }
              : { illust: [{ id: "6", userId: "10", xRestrict: 1 }] },
            page: { ids, isLastPage: !ids.length || !novel },
          },
        }),
      };
    },
  });
  const signal = new AbortController().signal;
  const page = await api.list(2, "r18", signal, "novel");
  assert.equal(page.works.map((w) => w.id).join(","), "302,301");
  assert.equal(page.works[0].kind, "novel");
  assert.equal(page.works[0].characters, 54);
  assert.equal(page.works[0].summary, "A fictional summary");
  assert.equal(
    page.works[0].preview,
    "https://source.pixiv.net/novel-cover.png",
  );
  assert.equal(page.works[1].masked, true);
  assert.equal(page.works[1].preview, "");
  assert.equal(page.hasNext, true);
  assert.equal(calls[0].url.pathname, "/ajax/follow_latest/novel");
  assert.equal(calls[0].url.searchParams.get("mode"), "r18");
  assert.equal(calls[0].url.searchParams.get("p"), "2");
  assert.equal(calls[0].url.searchParams.get("lang"), "ja");
  assert.equal(calls[0].url.searchParams.get("tag"), "Group");
  assert.equal(calls[0].url.searchParams.has("pff-flow"), false);
  assert.equal(calls[0].signal, signal);
  const end = await api.list(3, "r18", signal, "novel");
  assert.equal(end.hasNext, false);
  assert.equal(end.works.length, 0);
  const images = await api.list(1, "all", signal);
  assert.equal(calls[2].url.pathname, "/ajax/follow_latest/illust");
  assert.equal(calls[2].url.searchParams.get("mode"), "all");
  assert.equal(images.works[0].followingFeed, true);
  assert.equal(
    images.works[0].masked,
    false,
    "All includes R18 works permitted by the account",
  );
});
test("Ugoira uses the preview ZIP and ordered metadata, rejecting invalid or hidden frames", async () => {
  const calls = [];
  let hidden = false;
  const frames = [
    { file: "000001.jpg", delay: 80 },
    { file: "000000.jpg", delay: 120 },
  ];
  const archive =
    "https://i.pximg.net/img-zip-ugoira/img/2026/12/01/00/00/00/103_ugoira600x600.zip";
  const output = [{ blob: "decoded fixture", delay: 80 }];
  const {
    PFF: { api },
  } = run("api.js", {
    performance,
    PFFI18n: { t: (key) => key },
    document: {
      documentElement: { lang: "en" },
      getElementById: () => ({
        textContent: JSON.stringify({
          props: {
            pageProps: {
              serverSerializedPreloadedState: {
                mute: { tags: [], userIds: [] },
              },
            },
          },
        }),
      }),
      querySelector: () => null,
    },
    PFF: {
      upstream: {
        animationFrames: async (...args) => {
          calls.push(args);
          return output;
        },
      },
    },
    fetch: async (url) => ({
      ok: true,
      status: 200,
      json: async () => ({
        error: false,
        body: url.includes("ugoira_meta")
          ? {
              src: archive,
              originalSrc: archive.replace("600x600", "1920x1080"),
              mime_type: "image/jpeg",
              frames,
            }
          : { id: "103", userId: "10", illustType: 2, isMasked: hidden },
      }),
    }),
  });
  const signal = new AbortController().signal;
  assert.equal(await api.animation("103", signal), output);
  assert.equal(calls[0][0], archive);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1])), frames);
  assert.equal(calls[0][2], "image/jpeg");
  assert.equal(calls[0][3], signal);
  assert.equal(await api.animation("103", signal, { original: true }), output);
  assert.equal(
    calls[1][0],
    archive.replace("600x600", "1920x1080"),
    "the opened viewer requests the original archive",
  );
  frames[0].delay = -1;
  await assert.rejects(
    api.animation("103", new AbortController().signal),
    /invalidFrameDuration/,
  );
  frames[0].delay = 80;
  frames[0].file = "../000001.jpg";
  await assert.rejects(
    api.animation("103", new AbortController().signal),
    /animationFramesMissing/,
  );
  hidden = true;
  await assert.rejects(
    api.animation("103", new AbortController().signal),
    /artworkDetailsUnavailable/,
  );
  assert.equal(
    calls.length,
    2,
    "invalid or masked metadata never reaches media transport",
  );
});
test("novelist profiles list novels in order and retain author and visibility rules", async () => {
  const calls = [];
  const entries = [4, 5, 7, 9].map((id) => ({
    id,
    title: "Fictional novel " + id,
    userId: id === 7 ? "11" : "10",
    isMasked: id === 9,
    url: "https://source.pixiv.net/cover.png",
    characterCount: 42,
  }));
  const {
    PFF: { api },
  } = run("api.js", {
    PFFI18n: { t: (k) => k },
    location: { search: "" },
    document: {
      documentElement: { lang: "en" },
      getElementById: () => null,
      querySelector: () => ({
        content: JSON.stringify({
          userData: { id: "99", adult: true, xRestrict: 2 },
        }),
      }),
    },
    fetch: async (path) => {
      const url = new URL(path, "https://www.pixiv.net");
      calls.push(url);
      const body = url.pathname.endsWith("/profile/all")
        ? { novels: { 4: null, 5: null, 7: null }, illusts: null, manga: null }
        : url.pathname.endsWith("/profile/novels")
          ? { works: entries }
          : url.pathname.endsWith("/profile/top")
            ? { novels: entries }
            : url.pathname === "/ajax/mute/items"
              ? { mute_items: [] }
              : { userId: "10", name: "Fictional Writer", isFollowed: true };
      return {
        ok: true,
        status: 200,
        json: async () => ({ error: false, body }),
      };
    },
  });
  const index = await api.artistIndex("10");
  assert.equal(index.novels.join(","), "7,5,4");
  assert.equal(index.all.length, 0);
  const works = await api.artistNovels("10", [5, 4, 7, 9, 5], undefined, {
    id: "10",
    name: "Fictional Writer",
    followed: true,
  });
  assert.equal(works.map((w) => w.id).join(","), "5,4");
  assert.ok(
    works.every(
      (w) =>
        w.kind === "novel" &&
        w.artist === "Fictional Writer" &&
        w.artistFollowed,
    ),
  );
  assert.equal(works[0].characters, 42);
  assert.equal(
    calls
      .find((url) => url.pathname.endsWith("/profile/novels"))
      .searchParams.getAll("ids[]")
      .join(","),
    "5,4,7,9",
  );
  const profile = await api.author("10", undefined, "novel");
  assert.equal(profile.latest.map((w) => w.id).join(","), "5,4");
});

test("ranking options cover all categories and prevent unsupported combinations", () => {
  const {
    PFF: { ranking: r },
  } = run("ranking.js", { PFFI18n: { t: (k) => k } });
  assert.equal(r.types.join(","), "all,illust,ugoira,manga,novel");
  assert.equal(r.options("all", "all").length, 8);
  assert.equal(r.options("ugoira", "all").join(","), "daily,weekly");
  assert.ok(r.options("all", "r18").includes("daily_r18_ai"));
  assert.ok(r.options("novel", "r18").includes("weekly_r18_ai"));
  assert.equal(
    r.normalizeRoute({ content: "ugoira", mode: "monthly" }).mode,
    "daily",
  );
  const {
    PFF: { routes },
  } = run("routes.js");
  for (const route of [
    { kind: "following", mode: "r18", page: 8 },
    {
      kind: "ranking",
      content: "illust",
      mode: "weekly",
      date: "20261204",
      page: 3,
    },
    {
      kind: "ranking",
      content: "novel",
      mode: "daily",
      language: "en",
      page: 2,
    },
  ]) {
    const original = new URL(routes.native(route), "https://www.pixiv.net");
    assert.equal(original.searchParams.get("p"), String(route.page));
    assert.equal(original.searchParams.get("mode"), route.mode);
  }
  assert.equal(r.validDate("20260230"), "");
  assert.equal(r.validDate("20260228"), "20260228");
});

test("old app launches and explicit old links migrate without changing ordinary tabs", () => {
  function boot(url, standalone = false) {
    const location = {
      href: url,
      replace(value) {
        this.href = new URL(value, this.href).href;
      },
    };
    const window = {};
    window.top = window;
    return run("routes.js", {
      document: {},
      window,
      location,
      matchMedia: () => ({ matches: standalone }),
      history: {
        state: null,
        replaceState(_state, _title, value) {
          location.href = new URL(value, location.href).href;
        },
      },
    });
  }
  const native = boot("https://www.pixiv.net/bookmark_new_illust.php");
  assert.equal(new URL(native.location.href).search, "");
  const installed = boot("https://www.pixiv.net/bookmark_new_illust.php", true);
  assert.equal(
    new URL(installed.location.href).searchParams.get("pff-flow"),
    "1",
  );
  const detail = boot(
    "https://www.pixiv.net/bookmark_new_illust.php#pff-work=123",
  );
  assert.equal(new URL(detail.location.href).hash, "#/artworks/123");
  const author = boot("https://www.pixiv.net/users/12/manga?pff-flow=1");
  assert.equal(new URL(author.location.href).hash, "#/users/12/manga");
  const r18 = boot(
    "https://www.pixiv.net/bookmark_new_illust_r18.php?pff-flow=1&p=4",
  );
  const route = r18.PFF.routes.parse(new URL(r18.location.href).hash);
  assert.equal(route.mode, "r18");
  assert.equal(route.page, 4);
});
test("ranking reads legacy and novel envelopes, pins dates and keeps official ranks", async () => {
  const calls = [];
  const api = {
    siteLanguage: () => "en",
    viewerRules: async () => ({}),
    normalize: (item) => ({
      id: String(item.id),
      userId: String(item.userId),
      type: item.illustType,
    }),
    request: async (url) => {
      calls.push(url);
      return url.startsWith("/ajax/")
        ? {
            body: {
              display_a: {
                rank_a: [
                  {
                    id: 2,
                    rank: 5,
                    user_id: 10,
                    title: "Novel",
                    character_count: 22,
                  },
                ],
              },
              date: "2026年12月4日",
              next: 2,
            },
          }
        : {
            date: "20261204",
            next: 2,
            contents: [
              {
                illust_id: 1,
                rank: 3,
                yes_rank: 8,
                user_id: 10,
                illust_type: 1,
                illust_page_count: "3",
              },
            ],
          };
    },
  };
  const {
    PFF: { ranking: r },
  } = run("ranking.js", { PFF: { api }, PFFI18n: { t: (k) => k } });
  const a = await r.list(
    { kind: "ranking", content: "manga", mode: "daily" },
    1,
    null,
  );
  assert.equal(a.works[0].rank, 3);
  assert.equal(a.works[0].previousRank, 8);
  assert.equal(a.date, "20261204");
  assert.equal(a.hasNext, true);
  await r.list({ content: "manga", mode: "daily" }, 2, null, a.date);
  assert.match(calls[1], /date=20261204/);
  const n = await r.list(
    { content: "novel", mode: "daily", language: "ja" },
    1,
    null,
  );
  assert.equal(n.works[0].kind, "novel");
  assert.equal(n.works[0].characters, 22);
  assert.equal(n.date, "20261204");
  assert.match(calls[2], /work_lang=ja/);
  api.request = async () => ({ date: "20261203", contents: [] });
  await assert.rejects(
    r.list({ content: "all", mode: "daily" }, 2, null, "20261204"),
    /rankingDateChanged/,
  );
});
test("all extension JavaScript parses and every UI message is translated", () => {
  const root = path.join(__dirname, "../extension");
  for (const file of fs.readdirSync(root).filter((f) => f.endsWith(".js")))
    new vm.Script(fs.readFileSync(path.join(root, file), "utf8"), {
      filename: file,
    });
  const en = JSON.parse(
    fs.readFileSync(path.join(root, "_locales/en/messages.json"), "utf8"),
  );
  const zh = JSON.parse(
    fs.readFileSync(path.join(root, "_locales/zh_CN/messages.json"), "utf8"),
  );
  for (const file of ["application.js", "ranking.js", "novels.js"])
    for (const m of fs
      .readFileSync(path.join(root, file), "utf8")
      .matchAll(/\bt\(['"]([a-zA-Z_]+)['"](?=[,)])/g)) {
      assert.ok(en[m[1]], file + ":" + m[1]);
      assert.ok(zh[m[1]], file + ":" + m[1]);
    }
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "manifest.json"), "utf8"),
  );
  for (const file of [
    ...manifest.content_scripts[0].js,
    ...manifest.content_scripts[0].css,
  ])
    assert.ok(fs.existsSync(path.join(root, file)), file);
});
test("a new manga page remains downloadable after all earlier pages were saved", () => {
  const ts = require("../vendor/pixiv-downloader/node_modules/typescript");
  const dependencies = {
    "@/lib/i18n.svelte": {},
    "@/lib/downloader": {},
    "@/lib/db": {},
    "@/lib/error": {},
    "@/lib/store/siteFeature.svelte": {},
    "./types": {},
  };
  const exports = {};
  const source = fs.readFileSync(
    path.join(
      __dirname,
      "../vendor/pixiv-downloader/src/sites/pixiv/flowDownload.ts",
    ),
    "utf8",
  );
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      require(name) {
        assert.ok(Object.hasOwn(dependencies, name), name);
        return dependencies[name];
      },
    },
  );
  const records = [
    {
      flowSaved: { formats: ["files"], pages: [0, 1] },
      page: new Uint8Array([3]),
    },
  ];
  const complete = exports.outputHistory(
    records,
    {},
    { format: "files", count: 2 },
  );
  assert.equal(complete.saved, true);
  const updated = exports.outputHistory(
    records,
    {},
    { format: "files", count: 3 },
  );
  assert.equal(
    updated.saved,
    false,
    "old full-work history must not cover newly added pages",
  );
  assert.equal(updated.whole, false);
  assert.equal([...updated.files].join(","), "0,1");
  const newPage = exports.outputHistory(
    records,
    {},
    { format: "page", page: 2, count: 3 },
  );
  assert.equal(newPage.saved, false);
});
test("legacy migration preserves modern settings and rejects malformed old templates", async () => {
  const ts = require("../vendor/pixiv-downloader/node_modules/typescript");
  const source = fs.readFileSync(
    path.join(__dirname, "../vendor/pixiv-downloader/src/extension-migrate.ts"),
    "utf8",
  );
  const javascript = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  for (const modern of [true, false]) {
    const exports = {},
      paths = [],
      feature = {},
      flow = {};
    let reads = 0;
    const dependencies = {
      "./lib/store/downloadSetting.svelte": {
        storedDownloadSettings: modern ? { filenameTemplate: "Keep me" } : {},
        downloadSetting: {
          setDirectoryTemplate: (value) => paths.push(value),
          setFilenameTemplate: (value) => paths.push(value),
        },
      },
      "./lib/store/siteFeature.svelte": { siteFeature: feature },
      "./sites/pixiv/flowSettings.svelte": { flowSettings: flow },
      "./lib/downloader/fileSaveAdapters/fileSystemAccess": {
        FilenameConflictAction: {
          UNIQUIFY: "uniquify",
          OVERWRITE: "overwrite",
          PROMPT: "prompt",
        },
      },
    };
    vm.runInNewContext(javascript, {
      exports,
      Object,
      PFFContext: { call: async (operation) => operation() },
      chrome: {
        storage: {
          local: {
            get: async () => {
              reads++;
              return {
                pffDownloadSettings: {
                  folderTemplate: 42,
                  filenameTemplate: { invalid: true },
                  duplicates: "skip",
                  conflict: "overwrite",
                },
              };
            },
          },
        },
      },
      require(name) {
        assert.ok(Object.hasOwn(dependencies, name), name);
        return dependencies[name];
      },
    });
    await exports.migrateSettings(true);
    assert.equal(reads, modern ? 0 : 1);
    assert.deepEqual(
      paths,
      modern ? [] : ["Pixiv/{artist}", "{id}_{title}_p{page1}"],
    );
    if (!modern) assert.equal(flow.duplicates, "skip");
  }
});
