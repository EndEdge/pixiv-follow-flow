(() => {
  "use strict";
  const app = (globalThis.PFF ||= {});
  const base = "/bookmark_new_illust.php";
  const feedPath =
    /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?bookmark_new_illust(_r18)?\.php\/?$/i;
  const artistPath =
    /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?users\/(\d+)(?:\/(artworks|illustrations|manga|novels))?\/?$/i;
  function artist(url) {
    const m = artistPath.exec(url.pathname);
    return (
      m && {
        kind: "artist",
        id: m[1],
        tab: m[2] && m[2] !== "artworks" ? m[2] : "all",
        flow:
          url.searchParams.get("pff-flow") === "1" &&
          !url.searchParams.has("pff-native"),
      }
    );
  }
  function active(url) {
    return (
      url.origin === "https://www.pixiv.net" &&
      feedPath.test(url.pathname) &&
      url.searchParams.get("pff-flow") === "1" &&
      !url.searchParams.has("pff-native")
    );
  }
  function href(route = "/following") {
    return base + "?pff-flow=1#" + route;
  }
  function artistFlowHref(path) {
    const a = artist(new URL(path, "https://www.pixiv.net"));
    return a
      ? href("/users/" + a.id + (a.tab === "all" ? "" : "/" + a.tab))
      : path;
  }
  function parse(hash) {
    const url = new URL(
      (hash || "#/following").slice(1),
      "https://flow.invalid",
    );
    const path = url.pathname;
    let m;
    if ((m = /^\/artworks\/(\d+)$/.exec(path)))
      return { kind: "work", id: m[1] };
    if ((m = /^\/novels\/(\d+)$/.exec(path)))
      return { kind: "novel", id: m[1] };
    if ((m = /^\/users\/(\d+)(?:\/(illustrations|manga|novels))?$/.exec(path)))
      return { kind: "artist", id: m[1], tab: m[2] || "all" };
    const page = Number(url.searchParams.get("p"));
    return {
      kind: path === "/ranking" ? "ranking" : "following",
      page: Number.isSafeInteger(page) && page > 0 ? page : 1,
      mode:
        url.searchParams.get("mode") || (path === "/ranking" ? "daily" : "all"),
      content: url.searchParams.get("content") || "all",
      date: url.searchParams.get("date") || "",
      language: url.searchParams.get("language") || "",
    };
  }
  function native(route) {
    if (route.kind === "work") return "/artworks/" + route.id;
    if (route.kind === "novel") return "/novel/show.php?id=" + route.id;
    if (route.kind === "artist")
      return (
        "/users/" +
        route.id +
        (route.tab && route.tab !== "all" ? "/" + route.tab : "")
      );
    const query = new URLSearchParams({ mode: route.mode });
    if (route.date) query.set("date", route.date);
    if (route.language) query.set("work_lang", route.language);
    if (route.kind === "ranking") {
      if (route.page > 1) query.set("p", String(route.page));
      if (route.content !== "novel") query.set("content", route.content);
      return (
        (route.content === "novel" ? "/novel/ranking.php?" : "/ranking.php?") +
        query
      );
    }
    if (route.content === "novel") {
      const path =
        route.mode === "r18"
          ? "/novel/bookmark_new_r18.php"
          : "/novel/bookmark_new.php";
      return path + (route.page > 1 ? "?p=" + route.page : "");
    }
    const following = new URLSearchParams();
    if (route.mode === "r18") following.set("mode", "r18");
    if (route.page > 1) following.set("p", String(route.page));
    return base + (following.size ? "?" + following : "");
  }
  app.routes = {
    base,
    feedPath,
    artist,
    artistFlowHref,
    active,
    feed: active,
    href,
    parse,
    native,
  };
  if (typeof document !== "undefined" && window.top === window) {
    const url = new URL(location.href);
    const oldWork = /^#pff-work=(\d+)$/.exec(url.hash);
    const oldArtist = /^#pff-artist=(\d+)(?:\/(illustrations|manga))?$/.exec(
      url.hash,
    );
    const profile = artist(url);
    const legacy = oldWork
      ? "/artworks/" + oldWork[1]
      : oldArtist
        ? "/users/" + oldArtist[1] + (oldArtist[2] ? "/" + oldArtist[2] : "")
        : "";
    if (profile?.flow)
      location.replace(
        href(
          "/users/" +
            profile.id +
            (profile.tab === "all" ? "" : "/" + profile.tab),
        ),
      );
    else if (
      feedPath.test(url.pathname) &&
      !url.searchParams.has("pff-native") &&
      (legacy ||
        url.searchParams.has("pff-install") ||
        matchMedia("(display-mode: standalone)").matches ||
        active(url))
    ) {
      url.searchParams.set("pff-flow", "1");
      if (legacy) url.hash = legacy;
      else if (
        !url.hash &&
        (url.searchParams.has("p") ||
          url.searchParams.get("mode") === "r18" ||
          /_r18\.php/.test(url.pathname))
      ) {
        const filter = new URLSearchParams();
        if (url.searchParams.has("p"))
          filter.set("p", url.searchParams.get("p"));
        if (
          url.searchParams.get("mode") === "r18" ||
          /_r18\.php/.test(url.pathname)
        )
          filter.set("mode", "r18");
        url.hash = "/following?" + filter;
      }
      history.replaceState(history.state, "", url.href);
    }
  }
})();
