(() => {
  "use strict";
  const app = (globalThis.PFF ||= {});
  const { t } = globalThis.PFFI18n;
  async function openNative(url) {
    url = new URL(url, location.origin);
    url.searchParams.delete("pff-flow");
    url.searchParams.delete("pff-install");
    url.searchParams.delete("pff-native");
    if (url.hash.startsWith("#/")) url.hash = "";
    const result = await PFFContext.call(() =>
      chrome.runtime.sendMessage({
        type: "pffOpenNative",
        url: url.href,
      }),
    );
    if (!result?.ok) throw Error(result?.error || t("openOriginalFailed"));
  }
  function destination(url) {
    if (url.origin !== location.origin) return;
    if (app.routes.active(url)) return url.hash.slice(1) || "/following";
    if (url.hash || (url.search && !url.searchParams.has("pff-flow"))) {
      if (
        url.pathname === "/novel/show.php" &&
        /^\d+$/.test(url.searchParams.get("id") || "")
      )
        return "/novels/" + url.searchParams.get("id");
      return;
    }
    const artist = app.routes.artist(url);
    if (artist)
      return (
        "/users/" + artist.id + (artist.tab === "all" ? "" : "/" + artist.tab)
      );
    const work = /^\/(?:[a-z]{2}\/)?artworks\/(\d+)\/?$/.exec(url.pathname);
    if (work) return "/artworks/" + work[1];
  }
  function bind(view) {
    const options = { signal: view.signal };
    function click(event) {
      if (
        !view.showing ||
        event.defaultPrevented ||
        !event.isTrusted ||
        event.button > 1
      )
        return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]:not([download])");
      if (link) {
        const url = new URL(link.href);
        if (url.origin !== location.origin) return;
        const path =
          !link.hasAttribute("data-pff-native") &&
          link.target !== "_blank" &&
          destination(url);
        if (path) {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          app.application.go(path);
        } else {
          event.preventDefault();
          event.stopPropagation();
          openNative(url).catch((e) => {
            view.toolStatus.textContent = e.message;
          });
        }
        return;
      }
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        target.closest(
          "button,summary,input,textarea,select,[contenteditable],.pff-author-preview,.pff-actions-panel",
        )
      )
        return;
      const selection = getSelection();
      if (
        selection &&
        !selection.isCollapsed &&
        selection.containsNode(target, true)
      )
        return;
      const card = target.closest(".pff-stream > .pff-card");
      if (card)
        app.application.go(
          (card.dataset.kind === "novel" ? "/novels/" : "/artworks/") +
            card.dataset.workId,
        );
    }
    view.shell.addEventListener("click", click, options);
    view.shell.addEventListener("auxclick", click, options);
    app.openFollowDestination = (url) => {
      const path = destination(url);
      if (path) app.application.go(path);
      else
        openNative(url).catch((e) => {
          view.toolStatus.textContent = e.message;
        });
      return true;
    };
    return { openNative, sync() {} };
  }
  app.workNavigation = { bind, openNative, destination };
})();
