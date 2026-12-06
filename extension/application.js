(() => {
  "use strict";
  if (window.top !== window || !PFF.routes.active(new URL(location.href)))
    return;
  const app = globalThis.PFF;
  const { t, locale } = globalThis.PFFI18n;
  const context = globalThis.PFFContext;
  const reloadMessage = t("extensionReloadRequired");
  const reloadLabel = t("reloadPage");
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (text, run, cls = "") => {
    const n = el("button", cls, text);
    n.type = "button";
    n.addEventListener("click", run);
    return n;
  };
  const link = (text, path, cls = "") => {
    const n = el("a", cls, text);
    n.href = app.routes.href(path);
    return n;
  };
  const storageKey = "pffApplication";
  let preferences = {
    home: "following",
    lastList: "/following",
    following: "/following",
    ranking: "/ranking",
  };
  let current, selfId;
  const pages = new Map();
  const view = new app.timeline.TimelineView({
    key: location.pathname + location.search,
  });
  view.showing = true;
  view.shell.classList.add("pff-timeline", "pff-app");
  const sidebar = el("nav", "pff-sidebar");
  sidebar.setAttribute("aria-label", t("flowNavigation"));
  const main = el("main", "pff-app-main");
  const position = el("div", "pff-feed-position");
  position.hidden = true;
  const positionPage = el("span", "pff-position-page");
  const positionShort = el("span", "pff-position-short");
  const positionIndex = el("span", "pff-position-index");
  position.append(positionPage, positionShort, positionIndex);
  position.setAttribute("role", "note");
  const readerTools = el("div", "pff-reader-tools");
  function scrollToTop() {
    scrollTo({
      top: 0,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  const backToTop = button("", scrollToTop, "pff-back-to-top");
  backToTop.hidden = true;
  backToTop.title = t("backToTop");
  backToTop.setAttribute("aria-label", t("backToTop"));
  backToTop.append(app.actions.icon("up"));
  readerTools.append(backToTop, position);
  const rootLink = link(t("appName"), "/following", "pff-brand");
  rootLink.replaceChildren(
    el("span", "pff-brand-mark", "P"),
    el("span", "pff-brand-name", "Pixiv"),
  );
  rootLink.setAttribute("aria-label", t("appName"));
  rootLink.title = t("appName");
  const followLink = link(
    t("followingNavigation"),
    "/following",
    "pff-nav-link",
  );
  const rankLink = link(t("rankingNavigation"), "/ranking", "pff-nav-link");
  const profileLink = link(t("myProfile"), "/following", "pff-nav-link");
  const icons = {
    home: "M3 10 12 3l9 7v11h-6v-7H9v7H3Z",
    rank: "M8 3h8v6a4 4 0 0 1-8 0Zm0 2H3v3a5 5 0 0 0 5 5m8-8h5v3a5 5 0 0 1-5 5m-4 0v7m-4 1h8",
    user: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 8 0 0 1 16 0",
  };
  for (const [node, name] of [
    [followLink, "home"],
    [rankLink, "rank"],
    [profileLink, "user"],
  ]) {
    const icon = app.actions.icon("settings");
    icon.querySelector("path").setAttribute("d", icons[name]);
    const label = node.textContent;
    node.replaceChildren(icon, el("span", "pff-nav-label", label));
    node.setAttribute("aria-label", label);
    node.title = label;
  }
  const settings = button(
    t("settingsNavigation"),
    () => openSettings(),
    "pff-nav-link",
  );
  settings.replaceChildren(
    app.actions.icon("settings"),
    el("span", "pff-nav-label", t("settingsNavigation")),
  );
  settings.setAttribute("aria-label", t("settingsNavigation"));
  settings.title = t("settingsNavigation");
  const native = el(
    "a",
    "pff-nav-link pff-native-link",
    t("pixivHome") + " ↗",
  );
  native.href = "/";
  native.dataset.pffNative = "";
  native.replaceChildren(
    app.actions.icon("external"),
    el("span", "pff-nav-label", t("pixivHome")),
  );
  native.setAttribute("aria-label", t("pixivHome"));
  native.title = t("pixivHome");
  sidebar.append(
    rootLink,
    followLink,
    rankLink,
    profileLink,
    el("div", "pff-sidebar-space"),
    settings,
    native,
  );
  view.shell.append(sidebar, main, view.toolStatus);
  const nativeRoots = new Set();
  function obscure() {
    for (const node of document.body.children) {
      if (
        !(node instanceof HTMLElement) ||
        node === view.shell ||
        node === readerTools ||
        node.shadowRoot ||
        node.matches(
          'script,style,link,iframe,dialog,[role="dialog"],.pff-app-install,[data-pff-upstream]',
        ) ||
        (!["root", "__next"].includes(node.id) &&
          node.querySelector('dialog,[role="dialog"]'))
      )
        continue;
      node.setAttribute("data-pff-obscured", "");
      nativeRoots.add(node);
    }
  }
  document.body.append(view.shell, readerTools);
  document.documentElement.setAttribute("data-pff-page", "application");
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".pff-context-notice"))
        return;
      if (
        (view.shell.contains(target) ||
          readerTools.contains(target) ||
          target.closest(
            "[data-pff-upstream],.pff-author-preview,.pff-viewer",
          )) &&
        !context.active()
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
  obscure();
  const rootObserver = new MutationObserver(obscure);
  rootObserver.observe(document.body, { childList: true });
  context.subscribe(() => {
    rootObserver.disconnect();
    for (const p of pages.values()) {
      p.request?.abort();
      p.abort.abort();
      for (const dispose of p.disposers) dispose();
    }
    view.abort.abort();
    view.near.disconnect();
    view.resize.disconnect();
    app.authorPreview.dismiss();
    app.nativeFollow.dismiss();
    document.querySelector(".pff-page-popover:popover-open")?.hidePopover();
    for (const dialog of document.querySelectorAll(
      ".pff-app-dialog[open],dialog.pff-viewer[open]",
    ))
      dialog.close();
    sidebar.inert = main.inert = readerTools.inert = true;
    for (const host of document.querySelectorAll("[data-pff-upstream]"))
      host.inert = true;
    const notice = el("div", "pff-context-notice");
    notice.setAttribute("role", "alert");
    notice.append(
      el("span", "", reloadMessage),
      button(reloadLabel, () => location.reload()),
    );
    view.shell.append(notice);
  });
  let entrySerial = 0;
  function savePreferences() {
    return context.call(() =>
      chrome.storage.local.set({ [storageKey]: preferences }),
    );
  }
  function pathOf(route) {
    if (route.kind === "artist")
      return (
        "/users/" + route.id + (route.tab === "all" ? "" : "/" + route.tab)
      );
    if (route.kind === "work") return "/artworks/" + route.id;
    if (route.kind === "novel") return "/novels/" + route.id;
    const p = new URLSearchParams();
    if (route.kind === "ranking") {
      p.set("content", route.content);
      p.set("mode", route.mode);
      if (route.date) p.set("date", route.date);
      if (route.language) p.set("language", route.language);
    } else {
      if (route.content === "novel") p.set("content", "novel");
      if (route.mode === "r18") p.set("mode", "r18");
    }
    if (route.page > 1) p.set("p", String(route.page));
    return "/" + route.kind + (p.size ? "?" + p : "");
  }
  function savePosition() {
    if (!current) return;
    current.scroll = scrollY;
    const cards = [...(current.stream?.children || [])];
    const first = cards.find((n) => n.getBoundingClientRect().bottom > 60);
    if (first) {
      const record = {
        page: Number(first.dataset.page),
        id: first.dataset.workId,
        offset: first.getBoundingClientRect().top,
        date: current.date || "",
      };
      try {
        sessionStorage.setItem(
          "pff-read:" + current.key,
          JSON.stringify(record),
        );
      } catch {}
    }
  }
  function go(path, replace = false) {
    savePosition();
    if (location.hash === "#" + path) {
      scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    const state = {
      ...history.state,
      pffFlowFrom: location.hash,
      pffFlowEntry: ++entrySerial,
      pffFlowRoot:
        current?.route.kind === "ranking" || current?.route.kind === "following"
          ? current.key
          : history.state?.pffFlowRoot,
    };
    history[replace ? "replaceState" : "pushState"](
      state,
      "",
      app.routes.href(path),
    );
    sync();
  }
  function back() {
    if (history.state?.pffFlowFrom) history.back();
    else go(preferences.lastList || "/following", true);
  }
  function surface(route, key) {
    const abort = new AbortController();
    const p = {
      route,
      key,
      abort,
      signal: abort.signal,
      disposers: [],
      node: el("section", "pff-app-page"),
      scroll: 0,
      ...Object.fromEntries(
        ["cards", "workByCard", "widths", "near", "resize"].map((k) => [
          k,
          view[k],
        ]),
      ),
    };
    p.makeCard = (work) =>
      work.kind === "novel"
        ? app.novels.card(work, p)
        : app.timeline.makeCard(p, work);
    p.heading = el("header", "pff-app-heading");
    const title = el(
      "h1",
      "",
      t(
        route.kind === "ranking"
          ? "rankingNavigation"
          : route.kind === "following"
            ? "followingNavigation"
            : route.kind === "artist"
              ? "artistHome"
              : route.kind === "novel"
                ? "novel"
                : "artworkDetails",
      ),
    );
    if (["following", "ranking"].includes(route.kind)) {
      p.heading.classList.add("pff-list-heading");
      title.classList.add("pff-sr-only");
    } else title.addEventListener("click", scrollToTop);
    if (!["ranking", "following"].includes(route.kind)) {
      const b = button("", back);
      b.title = t("back");
      b.setAttribute("aria-label", t("back"));
      b.append(app.actions.icon("previous"));
      p.heading.append(b);
    }
    p.heading.append(title);
    if (route.kind === "following") {
      p.refresh = button("", () => refreshPage(p), "pff-refresh-feed");
      p.refresh.title = t("refreshFeed");
      p.refresh.setAttribute("aria-label", t("refreshFeed"));
      p.refresh.append(app.actions.icon("refresh"));
    }
    p.node.append(p.heading);
    main.append(p.node);
    pages.set(key, p);
    return p;
  }
  function select(label, items, value, change) {
    const wrap = el("label", "pff-filter-label");
    wrap.append(el("span", "pff-sr-only", label));
    const input = el("select");
    input.setAttribute("aria-label", label);
    for (const [key, text] of items) {
      const opt = el("option", "", text);
      opt.value = key;
      input.append(opt);
    }
    input.value = value;
    input.title = input.selectedOptions[0]?.textContent || label;
    input.addEventListener("change", () => change(input.value));
    wrap.append(input);
    return wrap;
  }
  const modeName = (mode) => t("rankMode_" + mode);
  function listTab(label, path, active) {
    const a = link("", path);
    const text = el("span", "pff-tab-label", label);
    a.append(text);
    if (active) {
      a.setAttribute("aria-current", "page");
      text.title = t("backToTop");
      a.addEventListener("click", (event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        if (event.detail === 0 || text.contains(event.target)) scrollToTop();
      });
    }
    return a;
  }
  let pagePickerSerial = 0;
  function pagePicker(p) {
    const wrap = el("div", "pff-start-picker");
    let firstPage = 1,
      lastRendered = 1;
    const trigger = button(
      "",
      (event) => {
        event.preventDefault();
        if (!context.active()) return;
        if (panel.matches(":popover-open")) {
          panel.hidePopover();
          return;
        }
        firstPage = Math.max(1, p.route.page - 20);
        lastRendered = Math.min(lastPage(), p.route.page + 20);
        panel.replaceChildren();
        addPages(firstPage, lastRendered);
        panel.showPopover();
        positionPopup();
        const selected = panel.querySelector('[aria-selected="true"]');
        if (selected) {
          panel.scrollTop =
            selected.offsetTop -
            (panel.clientHeight - selected.offsetHeight) / 2;
          selected.focus({ preventScroll: true });
        }
      },
      "pff-page-trigger",
    );
    trigger.append(
      el("span", "", t("pagePickerPage", p.route.page)),
      app.actions.icon("next"),
    );
    trigger.title = t("startPage");
    trigger.setAttribute("aria-label", t("startPage"));
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    const panel = el("div", "pff-page-popover");
    panel.id = "pff-page-popover-" + ++pagePickerSerial;
    trigger.setAttribute("popovertarget", panel.id);
    panel.setAttribute("popover", "auto");
    panel.setAttribute("role", "listbox");
    panel.setAttribute("aria-label", t("startPage"));
    trigger.setAttribute("aria-controls", panel.id);
    const lastPage = () =>
      p.ended ? Math.max(1, p.page - 1) : Number.MAX_SAFE_INTEGER;
    function positionPopup() {
      if (!panel.matches(":popover-open")) return;
      const anchor = trigger.getBoundingClientRect(),
        popup = panel.getBoundingClientRect();
      panel.style.left =
        Math.max(12, Math.min(anchor.left, innerWidth - popup.width - 12)) +
        "px";
      panel.style.top =
        Math.max(
          12,
          Math.min(anchor.bottom + 8, innerHeight - popup.height - 12),
        ) + "px";
    }
    function addPages(from, to, prepend = false) {
      const fragment = document.createDocumentFragment();
      for (let number = from; number <= to; number++) {
        const option = button("", () => choosePage(number), "pff-page-option");
        const selected = number === p.route.page;
        option.dataset.page = number;
        option.tabIndex = selected ? 0 : -1;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(selected));
        option.append(el("span", "", t("pagePickerPage", number)));
        if (selected) option.append(app.actions.icon("check"));
        fragment.append(option);
      }
      if (prepend) panel.prepend(fragment);
      else panel.append(fragment);
    }
    panel.addEventListener(
      "scroll",
      () => {
        if (panel.scrollTop < 8 && firstPage > 1) {
          const height = panel.scrollHeight,
            from = Math.max(1, firstPage - 20);
          addPages(from, firstPage - 1, true);
          firstPage = from;
          panel.scrollTop += panel.scrollHeight - height;
        }
        if (
          panel.scrollHeight - panel.scrollTop - panel.clientHeight < 8 &&
          lastRendered < lastPage()
        ) {
          const to = Math.min(lastPage(), lastRendered + 20);
          addPages(lastRendered + 1, to);
          lastRendered = to;
        }
      },
      { passive: true },
    );
    panel.addEventListener("keydown", (event) => {
      if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
      const row = event.target.closest("[data-page]");
      if (!row) return;
      event.preventDefault();
      const number =
        Number(row.dataset.page) + (event.key === "ArrowDown" ? 1 : -1);
      if (number < 1 || number > lastPage()) return;
      if (number < firstPage) {
        addPages(number, firstPage - 1, true);
        firstPage = number;
      }
      if (number > lastRendered) {
        addPages(lastRendered + 1, number);
        lastRendered = number;
      }
      row.tabIndex = -1;
      const next = panel.querySelector('[data-page="' + number + '"]');
      next.tabIndex = 0;
      next.focus();
    });
    p.updatePagePicker = () => {
      if (!panel.matches(":popover-open")) return;
      for (const option of panel.children)
        if (Number(option.dataset.page) > lastPage()) option.remove();
      lastRendered = Math.min(lastRendered, lastPage());
      positionPopup();
    };
    function choosePage(number) {
      if (!context.active() || number > lastPage()) return;
      panel.hidePopover();
      const target = pathOf({ ...p.route, page: number });
      try {
        sessionStorage.removeItem("pff-read:" + target);
      } catch {}
      const cached = pages.get(target);
      if (cached) discard(cached);
      if (current === cached) current = null;
      if (location.hash === "#" + target) sync();
      else go(target);
    }
    const dismiss = () => panel.hidePopover();
    panel.addEventListener("toggle", (event) => {
      const open = event.newState === "open";
      trigger.setAttribute("aria-expanded", String(open));
      window.removeEventListener("scroll", dismiss);
      window.removeEventListener("resize", dismiss);
      if (open && panel.isConnected && !p.signal.aborted) {
        window.addEventListener("scroll", dismiss, {
          once: true,
          passive: true,
        });
        window.addEventListener("resize", dismiss, { once: true });
      }
    });
    p.disposers.push(() => {
      window.removeEventListener("scroll", dismiss);
      window.removeEventListener("resize", dismiss);
    });
    wrap.append(trigger, panel);
    return wrap;
  }
  function controls(p) {
    const { route } = p;
    const box = el("div", "pff-list-controls");
    const update = (values) => go(pathOf({ ...route, ...values, page: 1 }));
    const toolbar = el(
      "div",
      "pff-list-toolbar" +
        (route.kind === "following" ? " pff-following-toolbar" : ""),
    );
    if (route.kind === "ranking") {
      const tabs = el("nav", "pff-ranking-tabs");
      tabs.setAttribute("aria-label", t("rankingContent"));
      for (const content of app.ranking.types) {
        const a = listTab(
          t("rankType_" + content),
          pathOf(app.ranking.normalizeRoute({ ...route, content, page: 1 })),
          content === route.content,
        );
        tabs.append(a);
      }
      const modeFilter = select(
        t("rankingMode"),
        app.ranking
          .options(route.content, app.ranking.age(route.mode))
          .map((m) => [m, modeName(m)]),
        route.mode,
        (mode) => update({ mode }),
      );
      modeFilter.classList.add("pff-rank-mode");
      const ageFilter = select(
        t("rankingAge"),
        [
          ["all", t("allAges")],
          ["r18", "R-18"],
          ...(route.content === "all" ? [["r18g", "R-18G"]] : []),
        ],
        app.ranking.age(route.mode),
        (age) => update({ mode: app.ranking.options(route.content, age)[0] }),
      );
      ageFilter.classList.add("pff-rank-age");
      toolbar.append(modeFilter, ageFilter);
      p.dateLabel = button(
        route.date || t("latestRanking"),
        () => openCalendar(p),
        "pff-date-label",
      );
      p.dateText = el("span", "", route.date || t("latestRanking"));
      p.dateLabel.replaceChildren(app.actions.icon("calendar"), p.dateText);
      p.dateLabel.setAttribute("aria-label", t("rankingCalendar"));
      p.dateLabel.title = t("rankingCalendar");
      p.dateLabel.setAttribute("aria-haspopup", "dialog");
      p.prev = button("‹", () => shiftDate(p, -1));
      p.prev.setAttribute("aria-label", t("previousDay"));
      p.next = button("›", () => shiftDate(p, 1));
      p.next.setAttribute("aria-label", t("nextDay"));
      p.prev.title = t("previousDay");
      p.next.title = t("nextDay");
      p.prev.replaceChildren(app.actions.icon("previous"));
      p.next.replaceChildren(app.actions.icon("next"));
      p.prev.disabled = p.next.disabled = true;
      const latest = button(t("latestRanking"), () => {
        app.api.clearImageCache();
        const key = pathOf({ ...route, date: "", page: 1 });
        const old = pages.get(key);
        try {
          sessionStorage.removeItem("pff-read:" + key);
        } catch {}
        if (old) discard(old);
        if (location.hash === "#" + key) {
          current = null;
          sync();
        } else go(key);
      });
      latest.replaceChildren(app.actions.icon("refresh"));
      latest.setAttribute("aria-label", t("latestRanking"));
      latest.title = t("latestRanking");
      const dateControls = el("div", "pff-ranking-date-controls");
      dateControls.append(p.prev, p.dateLabel, p.next, latest);
      p.heading.append(tabs);
      if (route.content === "novel")
        p.languageFilter = select(
          t("novelLanguage"),
          [
            ["", t("allLanguages")],
            ["ja", "日本語"],
            ["en", "English"],
            ["zh-cn", "简体中文"],
            ["zh-tw", "繁體中文"],
            ["ko", "한국어"],
            ["fr", "Français"],
            ["de", "Deutsch"],
            ["es", "Español"],
            ["it", "Italiano"],
            ["pt-br", "Português"],
            ["ru", "Русский"],
            ["th", "ไทย"],
            ["id", "Bahasa Indonesia"],
            ["vi", "Tiếng Việt"],
            ["other", t("otherLanguages")],
          ],
          route.language,
          (language) => update({ language }),
        );
      if (p.languageFilter) {
        p.languageFilter.classList.add("pff-rank-language");
        toolbar.append(p.languageFilter);
      }
      toolbar.append(dateControls);
    } else {
      const tabs = el("nav", "pff-ranking-tabs pff-following-tabs");
      tabs.setAttribute("aria-label", t("rankingContent"));
      for (const [content, label] of [
        ["all", t("illustrationsAndManga")],
        ["novel", t("rankType_novel")],
      ]) {
        const a = listTab(
          label,
          pathOf({ ...route, content, page: 1 }),
          content === route.content,
        );
        tabs.append(a);
      }
      const ageSwitch = el("div", "pff-age-switch");
      ageSwitch.setAttribute("role", "group");
      ageSwitch.setAttribute("aria-label", t("rankingAge"));
      for (const [mode, label] of [
        ["all", t("followingAll")],
        ["r18", "R-18"],
      ]) {
        const option = button(label, () => {
          if (route.mode !== mode) update({ mode });
        });
        option.setAttribute("aria-pressed", String(route.mode === mode));
        ageSwitch.append(option);
      }
      toolbar.append(ageSwitch);
      p.heading.append(tabs);
    }
    toolbar.append(pagePicker(p));
    const utilities = el("div", "pff-toolbar-actions");
    if (p.refresh) utilities.append(p.refresh);
    if (route.content !== "novel") {
      const batch = button(t("batchDownload"), () =>
        view.openPanel("openBatch"),
      );
      batch.title = t("batchDownload");
      batch.setAttribute("aria-label", t("batchDownload"));
      batch.replaceChildren(app.actions.icon("download"));
      utilities.append(batch);
    }
    const original = el("a", "", t("viewOnPixiv") + " ↗");
    original.href = app.routes.native(route);
    original.dataset.pffNative = "";
    original.title = t("viewOnPixiv");
    original.setAttribute("aria-label", t("viewOnPixiv"));
    original.replaceChildren(app.actions.icon("external"));
    utilities.append(original);
    toolbar.append(utilities);
    box.append(toolbar);
    p.node.append(box);
  }
  function rankBadge(work) {
    const badge = el("div", "pff-rank");
    badge.append(el("strong", "", "#" + work.rank));
    let label = t("rankingDebut");
    if (work.previousRank > 0) {
      const delta = work.previousRank - work.rank;
      label =
        delta === 0
          ? t("rankingUnchanged")
          : (delta > 0 ? "↑ " : "↓ ") + Math.abs(delta);
    }
    const delta = el("span", "", label);
    delta.title =
      work.previousRank > 0
        ? t("previousRank", work.previousRank)
        : t("rankingDebutDescription");
    badge.append(delta);
    return badge;
  }
  function listPage(p) {
    controls(p);
    p.stream = el("div", "pff-stream");
    p.footer = el("div", "pff-end");
    p.footer.setAttribute("role", "status");
    p.node.append(p.stream, p.footer);
    p.items = new Map();
    p.page = p.route.page;
    p.ended = false;
    let resume;
    try {
      resume = JSON.parse(
        sessionStorage.getItem("pff-read:" + p.key) || "null",
      );
    } catch {}
    if (Number.isSafeInteger(resume?.page) && resume.page >= p.page) {
      p.page = resume.page;
      p.resume = resume;
      if (p.route.kind === "ranking")
        p.date = app.ranking.validDate(resume.date);
    }
    p.bottom = new IntersectionObserver(
      (entries) => {
        if (
          current === p &&
          entries.some((e) => e.isIntersecting) &&
          !p.failed &&
          !p.paused
        )
          p.load();
      },
      { rootMargin: "600px" },
    );
    p.bottom.observe(p.footer);
    p.disposers.push(() => p.bottom.disconnect());
    p.load = async () => {
      if (p.busy || p.ended || p.signal.aborted || current !== p) return;
      p.busy = true;
      p.failed = false;
      p.paused = false;
      p.footer.textContent = t("loadingWorks");
      const request = (p.request = new AbortController());
      try {
        const result =
          p.route.kind === "ranking"
            ? await app.ranking.list(p.route, p.page, request.signal, p.date)
            : await app.api.list(
                p.page,
                p.route.mode,
                request.signal,
                p.route.content,
              );
        if (request.signal.aborted || p.signal.aborted) return;
        if (p.route.kind === "ranking") {
          if (!result.date && result.hasNext)
            throw Error(t("rankingDateMissing"));
          p.date = result.date;
          p.previous = result.previous;
          p.nextDate = result.next;
          p.dateText.textContent = p.date
            ? p.date.slice(0, 4) +
              "/" +
              p.date.slice(4, 6) +
              "/" +
              p.date.slice(6)
            : t("latestRanking");
          p.prev.disabled = !p.date;
          p.next.disabled = !p.nextDate;
        }
        const additions = [];
        const ids = result.ids?.length
          ? result.ids
          : result.works.map((work) => (work.kind || "work") + ":" + work.id);
        const order = new Map(
          ids.map((id, index) => [
            String(id).includes(":")
              ? String(id)
              : (p.route.content === "novel" ? "novel:" : "work:") + id,
            index + 1,
          ]),
        );
        for (const work of result.works) {
          const id = (work.kind || "work") + ":" + work.id;
          if (work.unavailable || p.items.has(id)) continue;
          const card = p.makeCard(work);
          card.dataset.kind = work.kind || "work";
          card.dataset.page = p.page;
          card.dataset.index = order.get(id);
          card.dataset.total = ids.length;
          if (work.rank) {
            const context = rankBadge(work);
            const byline = card.querySelector(":scope > .pff-byline");
            if (byline) byline.append(context);
            else card.prepend(context);
          }
          p.items.set(id, { work, card });
          additions.push(card);
        }
        p.stream.append(...additions);
        p.page++;
        p.ended = !result.hasNext;
        p.updatePagePicker?.();
        p.paused = result.hasNext && !additions.length;
        p.footer.textContent = p.ended
          ? p.items.size
            ? t("endOfFeed")
            : t(p.route.kind === "following" ? "emptyFeed" : "emptyRanking")
          : "";
        if (p.paused)
          p.footer.append(button(t("continueLoading"), () => p.load()));
        if (p.resume) {
          const card = [...p.stream.children].find(
            (c) => c.dataset.workId === p.resume.id,
          );
          if (card && current === p) {
            scrollTo({
              top: card.getBoundingClientRect().top + scrollY - p.resume.offset,
              behavior: "instant",
            });
            p.scroll = scrollY;
          }
          p.resume = null;
        }
        if (!p.ended && !p.paused && current === p) {
          p.bottom.unobserve(p.footer);
          p.bottom.observe(p.footer);
        }
        updatePosition();
      } catch (error) {
        if (request.signal.aborted || p.signal.aborted) return;
        p.failed = true;
        p.footer.replaceChildren(
          el("p", "", error.message || t("loadFailed")),
          button(t("retry"), () => p.load()),
        );
      } finally {
        p.busy = false;
        // A quick return can happen before the aborted request has settled.
        if (
          request.signal.aborted &&
          current === p &&
          !p.signal.aborted &&
          !p.ended
        )
          queueMicrotask(() => p.load());
      }
    };
  }
  function shiftDate(p, direction) {
    const known = direction < 0 ? p.previous : p.nextDate;
    const date = new Date(
      p.date.slice(0, 4) +
        "-" +
        p.date.slice(4, 6) +
        "-" +
        p.date.slice(6) +
        "T00:00:00Z",
    );
    date.setUTCDate(date.getUTCDate() + direction);
    go(
      pathOf({
        ...p.route,
        date: known || date.toISOString().slice(0, 10).replaceAll("-", ""),
        page: 1,
      }),
    );
  }
  function dialog(title) {
    app.authorPreview.dismiss();
    app.nativeFollow.dismiss();
    document.querySelector(".pff-app-dialog[open]")?.close();
    const d = el("dialog", "pff-app-dialog");
    const heading = el("header");
    const close = button("×", () => d.close());
    close.setAttribute("aria-label", t("closeDialog"));
    close.title = t("closeDialog");
    heading.append(el("h2", "", title), close);
    d.append(heading);
    view.shell.append(d);
    d.addEventListener("click", (e) => {
      if (e.target === d) {
        const r = d.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          d.close();
      }
    });
    d.addEventListener("close", () => d.remove(), { once: true });
    d.showModal();
    return d;
  }
  function openCalendar(p) {
    const d = dialog(t("rankingCalendar"));
    const form = el("form");
    const label = el("label", "", t("rankingDate"));
    const input = el("input");
    input.type = "date";
    input.required = true;
    const date = p.date || p.route.date;
    if (date)
      input.value =
        date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6);
    // Use JST for the publication-day boundary. The server still validates availability.
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    input.max = today;
    label.append(input);
    const submit = el("button", "", t("apply"));
    submit.type = "submit";
    form.append(label, submit);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      d.close();
      go(
        pathOf({ ...p.route, date: input.value.replaceAll("-", ""), page: 1 }),
      );
    });
    d.append(form);
  }
  function openSettings() {
    const d = dialog(t("settingsNavigation"));
    d.append(
      select(
        t("startupPage"),
        [
          ["following", t("followingNavigation")],
          ["ranking", t("rankingNavigation")],
          ["last", t("lastList")],
        ],
        preferences.home,
        (home) => {
          preferences.home = home;
          savePreferences().catch((e) => {
            view.toolStatus.textContent = e.message;
          });
        },
      ),
      button(t("downloadSettings"), () => {
        d.close();
        view.openPanel("openSettings");
      }),
    );
  }
  async function detailPage(p) {
    const container = el(
      "div",
      p.route.kind === "artist" ? "pff-artist-view" : "pff-thread-view",
    );
    p.node.append(container);
    if (p.route.kind === "artist") {
      app.artistPage.mount(container, {
        id: p.route.id,
        tab: p.route.tab,
        signal: p.signal,
        makeCard: p.makeCard,
      });
      return;
    }
    const loading = el("p", "pff-thread-status", t("loadingWorks"));
    container.append(loading);
    try {
      if (p.route.kind === "novel") {
        await app.novels.reader(container, p.route.id, p);
        return;
      }
      const work = await app.api.work(p.route.id, p.signal);
      if (p.signal.aborted) return;
      const card = p.makeCard(work);
      const extra = el("div");
      container.replaceChildren(card, extra);
      app.thread.mount(extra, work, p.signal, {
        openWork: (id) => go("/artworks/" + (id?.id || id)),
      });
    } catch (e) {
      if (p.signal.aborted) return;
      loading.textContent = e.message;
      container.replaceChildren(
        loading,
        button(t("retry"), () => {
          discard(p);
          sync();
        }),
      );
    }
  }
  function discard(p) {
    p.request?.abort();
    p.abort.abort();
    for (const fn of p.disposers) fn();
    p.node.remove();
    pages.delete(p.key);
  }
  function refreshPage(p) {
    if (current !== p) return;
    try {
      sessionStorage.removeItem("pff-read:" + p.key);
    } catch {}
    app.api.clearImageCache();
    discard(p);
    current = null;
    sync();
    current.refresh?.focus({ preventScroll: true });
  }
  function sync() {
    if (!context.active()) return;
    document.querySelector(".pff-page-popover:popover-open")?.hidePopover();
    if (!app.routes.active(new URL(location.href))) {
      location.reload();
      return;
    }
    let route = app.routes.parse(location.hash);
    if (route.kind === "ranking") route = app.ranking.normalizeRoute(route);
    else if (route.kind === "following") {
      route.mode = route.mode === "r18" ? "r18" : "all";
      route.content = route.content === "novel" ? "novel" : "all";
    }
    const key = pathOf(route);
    if (location.hash !== "#" + key)
      history.replaceState(history.state, "", app.routes.href(key));
    if (current && current.key !== key) {
      document.querySelector(".pff-app-dialog[open]")?.close();
      for (const menu of current.node.querySelectorAll(
        ".pff-actions-menu[open]",
      ))
        menu.open = false;
      current.node.hidden = true;
      current.request?.abort();
      app.authorPreview.dismiss();
      app.nativeFollow.dismiss();
      document.querySelector("dialog.pff-viewer[open]")?.close();
    }
    let p = pages.get(key),
      fresh = !p;
    if (!p) {
      p = surface(route, key);
      if (["following", "ranking"].includes(route.kind)) listPage(p);
      else detailPage(p);
    }
    current = p;
    p.node.hidden = false;
    if (["following", "ranking"].includes(route.kind)) {
      preferences.lastList = key;
      preferences[route.kind] = key;
      savePreferences().catch(() => {});
    }
    followLink.href = app.routes.href(preferences.following || "/following");
    rankLink.href = app.routes.href(preferences.ranking || "/ranking");
    const selected = ["ranking", "following"].includes(route.kind)
      ? route.kind
      : route.kind === "artist" && route.id === selfId
        ? "artist"
        : (history.state?.pffFlowRoot || preferences.lastList).startsWith(
              "/ranking",
            )
          ? "ranking"
          : "following";
    for (const [node, kind] of [
      [followLink, "following"],
      [rankLink, "ranking"],
      [profileLink, "artist"],
    ]) {
      if (selected === kind) node.setAttribute("aria-current", "page");
      else node.removeAttribute("aria-current");
    }
    if (!fresh || !p.resume)
      scrollTo({ top: p.scroll || 0, behavior: "instant" });
    if (p.load && !p.busy && !p.ended && !p.paused) p.load();
    document.title =
      t(
        route.kind === "ranking"
          ? "rankingNavigation"
          : route.kind === "following"
            ? "followingNavigation"
            : route.kind === "artist"
              ? "artistHome"
              : route.kind === "novel"
                ? "novel"
                : "artworkDetails",
      ) +
      " · " +
      t("appName");
    while (pages.size > 8) {
      const old = [...pages.values()].find((x) => x !== current);
      discard(old);
    }
    updatePosition();
  }
  let positionFrame;
  function updatePosition() {
    if (positionFrame) return;
    positionFrame = requestAnimationFrame(() => {
      positionFrame = 0;
      backToTop.hidden = scrollY < 320;
      const stream = current?.stream;
      const card =
        stream &&
        ([...stream.children].find(
          (c) => c.getBoundingClientRect().bottom > 60,
        ) ||
          stream.lastElementChild);
      if (!card) {
        position.hidden = true;
        return;
      }
      positionPage.textContent = t("feedPage", card.dataset.page);
      positionShort.textContent = card.dataset.page;
      positionIndex.textContent = card.dataset.index + "/" + card.dataset.total;
      const progress = t(
        "feedPosition",
        card.dataset.page,
        card.dataset.index,
        card.dataset.total,
      );
      position.title = progress;
      position.setAttribute("aria-label", progress);
      position.hidden = false;
    });
  }
  app.application = {
    go,
    back,
    openSettings,
    get route() {
      return current?.route;
    },
    get current() {
      return current;
    },
    async *batchList(pageRange, checkValidity) {
      const p = current;
      if (!p || !p.stream || p.route.content === "novel")
        throw Error(t("batchListOnly"));
      const route = { ...p.route };
      const abort = new AbortController();
      const seen = new Set();
      let date = p.date || route.date;
      let page = pageRange?.[0] || route.page;
      const last = pageRange?.[1] || Infinity;
      let repeated = false;
      try {
        while (page <= last) {
          const data =
            route.kind === "ranking"
              ? await app.ranking.list(route, page, abort.signal, date)
              : await app.api.list(page, route.mode, abort.signal);
          date = data.date || date;
          const before = seen.size;
          if (route.kind === "ranking" && !date && data.hasNext)
            throw Error(t("rankingDateMissing"));
          const batch = {
            page,
            total: seen.size,
            avaliable: [],
            invalid: [],
            unavaliable: [],
          };
          for (const work of data.works) {
            if (seen.has(work.id)) continue;
            seen.add(work.id);
            if (work.masked || work.unavailable)
              batch.unavaliable.push(work.id);
            else if (
              await checkValidity({
                ...work,
                illustType: work.type,
                pageCount: work.count,
                userName: work.artist,
              })
            )
              batch.avaliable.push(work.id);
            else batch.invalid.push(work.id);
          }
          batch.total = seen.size;
          yield batch;
          if (!data.hasNext || (repeated && seen.size === before)) break;
          repeated = seen.size === before;
          page++;
        }
      } finally {
        abort.abort();
      }
    },
  };
  app.openFollowDestination = (url) => {
    const path = app.workNavigation.destination(url);
    if (path) go(path);
    else
      app.workNavigation.openNative(url).catch((e) => {
        view.toolStatus.textContent = e.message;
      });
    return true;
  };
  rootLink.addEventListener("click", (e) => {
    e.preventDefault();
    go(
      preferences.home === "ranking"
        ? preferences.ranking
        : preferences.home === "last"
          ? preferences.lastList
          : preferences.following,
    );
  });
  window.addEventListener("popstate", sync);
  window.addEventListener("hashchange", sync);
  window.addEventListener(
    "scroll",
    () => {
      if (current) current.scroll = scrollY;
      updatePosition();
    },
    { passive: true },
  );
  window.addEventListener("pagehide", savePosition);
  window.addEventListener("resize", updatePosition);
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (!context.active()) return;
    if (sender.id === chrome.runtime.id && msg?.type === "pffOpenSettings") {
      openSettings();
      respond({ ok: true });
    }
  });
  (async () => {
    const stored = (
      await context.call(() => chrome.storage.local.get(storageKey))
    )[storageKey];
    if (stored && typeof stored === "object")
      preferences = { ...preferences, ...stored };
    for (const k of ["lastList", "ranking", "following"])
      if (
        typeof preferences[k] !== "string" ||
        !/^\/(following|ranking)(\?|$)/.test(preferences[k])
      )
        preferences[k] = k === "ranking" ? "/ranking" : "/following";
    const self = app.api.pageState(document).self;
    if (/^\d+$/.test(String(self?.id))) {
      selfId = String(self.id);
      profileLink.href = app.routes.href("/users/" + self.id);
    } else profileLink.hidden = true;
    if (!location.hash)
      history.replaceState(
        history.state,
        "",
        app.routes.href(
          preferences.home === "ranking"
            ? preferences.ranking
            : preferences.home === "last"
              ? preferences.lastList
              : preferences.following,
        ),
      );
    history.scrollRestoration = "manual";
    sync();
  })().catch((e) => {
    main.append(el("p", "pff-end", e.message));
  });
})();
