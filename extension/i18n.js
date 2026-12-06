(() => {
  let catalog;
  const templates = new Map();
  function t(key, ...substitutions) {
    if (chrome.i18n) {
      const active = globalThis.PFFContext?.active() !== false;
      let template = templates.get(key);
      if (active && (!template || template.slots < substitutions.length)) {
        try {
          template = {
            slots: substitutions.length,
            text: chrome.i18n.getMessage(
              key,
              substitutions.map((_, index) => "__PFF_I18N_" + index + "__"),
            ),
          };
          templates.set(key, template);
        } catch (error) {
          if (
            !/extension context invalidated/i.test(
              String(error?.message || error),
            )
          )
            throw error;
          globalThis.PFFContext?.invalidate();
        }
      }
      return template
        ? template.text.replace(/__PFF_I18N_(\d+)__/g, (_, index) =>
            String(substitutions[Number(index)] ?? ""),
          )
        : key;
    }
    const entry = catalog?.[key];
    if (!entry) return key;
    return entry.message.replace(/\$([a-z_]+)\$/gi, (_, name) => {
      const slot = entry.placeholders?.[name.toLowerCase()]?.content;
      return slot ? String(substitutions[Number(slot.slice(1)) - 1] ?? "") : "";
    });
  }

  const api = (globalThis.PFFI18n = { t, locale: "", ready: undefined });
  if (chrome.i18n) {
    api.locale = t("formatLocale");
  } else {
    // Offscreen documents expose only chrome.runtime. Load the same bundled
    // messages using the locale selected by Chrome in the service worker.
    api.ready = (async () => {
      const locale = await chrome.runtime.sendMessage({ type: "pffUiLocale" });
      const folder = locale === "zh-CN" ? "zh_CN" : "en";
      const response = await fetch(
        chrome.runtime.getURL("_locales/" + folder + "/messages.json"),
      );
      if (!response.ok) throw Error("Could not load extension messages.");
      catalog = await response.json();
      api.locale = t("formatLocale");
    })();
    // Requests await this promise and surface initialization failures in the UI.
    api.ready.catch(() => {});
  }
})();
