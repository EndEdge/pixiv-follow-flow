(() => {
  "use strict";
  const app = (globalThis.PFF ||= {});
  const { t } = globalThis.PFFI18n;
  const states = new Map(),
    changes = new EventTarget();
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (label, run) => {
    const n = el("button", "", label);
    n.type = "button";
    n.addEventListener("click", run);
    return n;
  };
  function storedSettings(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "{}");
      return value && typeof value === "object" && !Array.isArray(value)
        ? value
        : {};
    } catch {
      return {};
    }
  }
  function safeImage(value) {
    try {
      const u = new URL(value);
      return u.protocol === "https:" &&
        ["i.pximg.net", "source.pixiv.net"].includes(u.hostname) &&
        !u.username &&
        !u.password
        ? u.href
        : "";
    } catch {
      return "";
    }
  }
  async function read(id, signal) {
    const [data, rules] = await Promise.all([
      app.api.request("/ajax/novel/" + id, { signal }),
      app.api.viewerRules(signal),
    ]);
    const work = app.api.normalizeNovel(data, rules);
    if (work.masked || work.unavailable || String(data.id) !== id)
      throw Error(t("artworkNotVisible"));
    return { data, work };
  }
  function state(id, work) {
    if (!states.has(id))
      states.set(id, {
        liked: work.liked,
        bookmarked: work.bookmarked,
        bookmarkId: null,
        busy: false,
      });
    return states.get(id);
  }
  function token() {
    const meta = document.querySelector(
      'meta[name="global-data"],meta#meta-global-data',
    );
    try {
      const value = JSON.parse(meta?.content || "null")?.token;
      if (value) return value;
    } catch {}
    try {
      let value = JSON.parse(
        document.getElementById("__NEXT_DATA__")?.textContent || "null",
      )?.props?.pageProps?.serverSerializedPreloadedState;
      if (typeof value === "string") value = JSON.parse(value);
      if (value?.api?.token) return value.api.token;
    } catch {}
    throw Error(t("signInRequired"));
  }
  function social(root, work, p) {
    const s = state(work.id, work);
    const like = button("", () => act("like"));
    const bookmark = button("", () => act("bookmark"));
    const share = app.actions.share(
      work,
      p.signal,
      "https://www.pixiv.net/novel/show.php?id=" + work.id,
    );
    like.className = "pff-action-icon pff-action-like";
    bookmark.className = "pff-action-icon pff-action-bookmark";
    like.append(app.actions.glyph("like"));
    bookmark.append(app.actions.glyph("bookmark"));
    like.title = t("like");
    bookmark.title = t("bookmark");
    for (const b of [like, bookmark]) b.setAttribute("aria-label", b.title);
    const status = el("p", "pff-novel-status");
    status.setAttribute("role", "status");
    root.classList.add("pff-actions");
    const row = el("div", "pff-novel-action-row");
    row.append(like, bookmark, share.menu);
    root.append(row, status, share.recovery, share.announcement);
    function render() {
      like.disabled = Boolean(s.busy) || s.liked === true;
      bookmark.disabled = Boolean(s.busy);
      like.setAttribute("aria-busy", String(s.busy === "like"));
      bookmark.setAttribute("aria-busy", String(s.busy === "bookmark"));
      like.setAttribute("aria-pressed", String(s.liked === true));
      bookmark.setAttribute("aria-pressed", String(s.bookmarked === true));
    }
    changes.addEventListener(work.id, render, { signal: p.signal });
    render();
    async function act(kind) {
      if (s.busy) return;
      s.busy = kind;
      changes.dispatchEvent(new Event(work.id));
      status.textContent = "";
      try {
        const { data } = await read(work.id, p.signal);
        s.liked = data.likeData;
        s.bookmarked = Boolean(data.bookmarkData);
        s.bookmarkId = data.bookmarkData?.id;
        if (kind === "like" && s.liked) return;
        const headers = {
          "x-csrf-token": token(),
          "Content-Type": "application/json",
        };
        if (kind === "like") {
          await app.api.request("/ajax/novels/like", {
            method: "POST",
            headers,
            body: JSON.stringify({ novel_id: work.id }),
          });
          s.liked = true;
        } else if (s.bookmarked) {
          if (!/^\d+$/.test(String(s.bookmarkId)))
            throw Error(t("contentUnavailable"));
          await app.api.request("/ajax/novels/bookmarks/delete", {
            method: "POST",
            headers: {
              ...headers,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({ bookmark_id: String(s.bookmarkId) }),
          });
          s.bookmarked = false;
        } else {
          const cardSettings = storedSettings("pff-card-preferences");
          const siteSettings = storedSettings("pdl-site-state");
          const privateBookmark =
            cardSettings.bookmarkVisibility === "private" ||
            (siteSettings.privateBookmarkIfR18 && work.xRestrict > 0);
          await app.api.request("/ajax/novels/bookmarks/add", {
            method: "POST",
            headers,
            body: JSON.stringify({
              novel_id: work.id,
              restrict: privateBookmark ? 1 : 0,
              comment: "",
              tags: siteSettings.bookmarkWithTags ? work.tags : [],
            }),
          });
          s.bookmarked = true;
        }
      } catch (e) {
        if (!p.signal.aborted) status.textContent = e.message;
      } finally {
        s.busy = false;
        changes.dispatchEvent(new Event(work.id));
      }
    }
  }
  function card(work, p) {
    const card = el("article", "pff-card pff-novel-card");
    card.dataset.workId = work.id;
    card.dataset.kind = "novel";
    if (work.masked) {
      const native = el("a", "pff-mask", t("maskedByPixiv"));
      native.href = "/novel/show.php?id=" + work.id;
      native.dataset.pffNative = "";
      card.append(native);
      return card;
    }
    const header = el("header", "pff-byline");
    const author = el("a", "pff-author");
    const avatar = el("span", "pff-avatar", [...(work.artist || "?")][0]);
    const avatarUrl = safeImage(work.avatar);
    if (avatarUrl) {
      const image = el("img");
      image.src = avatarUrl;
      image.alt = "";
      image.loading = "lazy";
      image.addEventListener("error", () => image.remove(), { once: true });
      avatar.append(image);
    }
    author.append(avatar, el("span", "pff-author-name", work.artist));
    author.href = app.routes.artistFlowHref(
      "/users/" + work.userId + "/novels",
    );
    const feedback = el("span", "pff-novel-status");
    app.authorPreview.bind(author, work, p.signal, feedback);
    header.append(author);
    if (work.date) {
      const value = new Date(work.date);
      if (Number.isFinite(+value)) {
        const time = el(
          "time",
          "pff-date",
          value.toLocaleDateString(globalThis.PFFI18n.locale, {
            year:
              value.getFullYear() === new Date().getFullYear()
                ? undefined
                : "numeric",
            month: "short",
            day: "numeric",
          }),
        );
        time.dateTime = value.toISOString();
        time.title = value.toLocaleString(globalThis.PFFI18n.locale);
        header.append(time);
      }
    }
    card.append(header);
    const caption = app.caption.mount(
      work,
      p.signal,
      () => {},
      async () => {
        const { data } = await read(work.id, p.signal);
        const original = {
          title: data.title,
          description: data.description || work.summary,
        };
        const translated = {};
        for (const [key, field] of [
          ["title", "title"],
          ["description", "caption"],
        ]) {
          const entry = data.translation?.[field];
          if (entry?.type === "manual" && entry.text)
            original[key] = entry.text;
          if (
            app.api.pageState(document).self?.viewingAutoTranslationEnabled !==
              false &&
            entry?.type === "auto" &&
            entry.text
          )
            translated[key] = entry.text;
        }
        return {
          original,
          translated: Object.keys(translated).length ? translated : undefined,
          tags: work.tags.map((name) => ({ name })),
          stats: {},
        };
      },
    );
    caption.element
      .querySelector(".pff-title a")
      .classList.add("pff-novel-title");
    caption.element.prepend(feedback);
    const content = el("div", "pff-novel-content");
    content.append(caption.element);
    card.append(content);
    const cover = safeImage(work.preview);
    if (cover) {
      const image = el("img", "pff-novel-cover");
      image.src = cover;
      image.alt = "";
      image.loading = "lazy";
      content.append(image);
    }
    p.cards.set(card, (near) => {
      if (near) caption.load();
    });
    p.near.observe(card);
    p.widths.set(caption.element, caption.measure);
    p.resize.observe(caption.element);
    p.disposers.push(() => {
      p.near.unobserve(card);
      p.resize.unobserve(caption.element);
    });
    const meta = el(
      "p",
      "pff-novel-meta",
      t("novelCharacters", work.characters),
    );
    const body = el("div", "pff-card-body");
    const actions = el("div", "pff-novel-actions");
    social(actions, work, p);
    body.append(meta, actions);
    card.append(body);
    return card;
  }
  function text(container, value, data, p) {
    let page = 0;
    const newpage = () => {
      page++;
      const anchor = el("span", "pff-novel-page");
      anchor.id = "pff-novel-page-" + page;
      container.append(anchor);
    };
    newpage();
    const patterns =
      /(\[newpage\]|\[chapter:[^\]]*\]|\[ruby:[^\]]*\]|\[\[rb:[\s\S]*?\]\]|\[jump:\d+\]|\[jumpuri:[^\]]*\]|\[pixivimage:\d+(?:-\d+)?\]|\[uploadedimage:[^\]]+\])/g;
    let offset = 0;
    for (const m of String(value || "").matchAll(patterns)) {
      container.append(String(value).slice(offset, m.index));
      offset = m.index + m[0].length;
      const raw = m[0];
      if (raw === "[newpage]") {
        container.append(el("hr"));
        newpage();
      } else if (raw.startsWith("[chapter:"))
        container.append(el("h2", "", raw.slice(9, -1)));
      else if (raw.startsWith("[ruby:") || raw.startsWith("[[rb:")) {
        const content = raw.startsWith("[[rb:")
          ? raw.slice(5, -2)
          : raw.slice(6, -1);
        const [base, ...reading] = content.split(">");
        const ruby = el("ruby", "", base.trim());
        ruby.append(el("rt", "", reading.join(">").trim()));
        container.append(ruby);
      } else if (raw.startsWith("[jump:")) {
        const b = button(t("novelJump", raw.slice(6, -1)), () =>
          container
            .querySelector("#pff-novel-page-" + raw.slice(6, -1))
            ?.scrollIntoView(),
        );
        container.append(b);
      } else if (raw.startsWith("[jumpuri:")) {
        const [label, ...dest] = raw.slice(9, -1).split(">");
        try {
          const url = new URL(dest.join(">").trim());
          if (
            !["http:", "https:"].includes(url.protocol) ||
            url.username ||
            url.password
          )
            throw Error();
          const a = el("a", "", label.trim());
          a.href = url.href;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          container.append(a);
        } catch {
          container.append(raw);
        }
      } else if (raw.startsWith("[pixivimage:")) {
        const [id, index] = raw.slice(12, -1).split("-");
        const figure = el("figure");
        const b = button(t("loadIllustration"), async () => {
          b.disabled = true;
          try {
            const work = await app.api.work(id, p.signal);
            const pages =
              work.type === 2 ? [work] : await app.api.pages(id, p.signal);
            const item = pages[Math.max(0, Number(index || 1) - 1)];
            if (!item) throw Error(t("contentUnavailable"));
            const image = el("img");
            image.src = item.preview;
            image.alt = "";
            const a = el("a");
            a.href = app.routes.href("/artworks/" + id);
            a.append(image);
            figure.replaceChildren(a);
          } catch (e) {
            b.textContent = e.message;
            b.disabled = false;
          }
        });
        figure.append(b);
        container.append(figure);
      } else {
        const id = raw.slice(15, -1);
        const imageData = data.textEmbeddedImages?.[id];
        const src = safeImage(
          imageData?.urls?.original ||
            imageData?.urls?.regular ||
            imageData?.url,
        );
        if (src) {
          const image = el("img");
          image.src = src;
          image.alt = "";
          image.loading = "lazy";
          container.append(image);
        } else container.append(raw);
      }
    }
    container.append(String(value || "").slice(offset));
  }
  async function reader(container, id, p) {
    const { data, work } = await read(id, p.signal);
    if (p.signal.aborted) return;
    const intro = card(work, p);
    const body = el("div", "pff-novel-text");
    text(body, data.content, data, p);
    const native = el("a", "pff-thread-linkbtn", t("viewOnPixiv") + " ↗");
    native.href = "/novel/show.php?id=" + id;
    native.dataset.pffNative = "";
    container.replaceChildren(intro, body, native);
  }
  app.novels = { card, reader, text };
})();
