(() => {
  let catalog;
  function t(key, ...substitutions) {
    if (chrome.i18n) return chrome.i18n.getMessage(key, substitutions.map(String));
    const entry = catalog?.[key];
    if (!entry) return key;
    return entry.message.replace(/\$([a-z_]+)\$/gi, (_, name) => {
      const slot = entry.placeholders?.[name.toLowerCase()]?.content;
      return slot ? String(substitutions[Number(slot.slice(1)) - 1] ?? '') : '';
    });
  }

  const api = globalThis.PFFI18n = {t, locale: '', ready: undefined};
  if (chrome.i18n) {
    api.locale = t('formatLocale');
  } else {
    // Offscreen documents expose only chrome.runtime. Load the same bundled
    // messages using the locale selected by Chrome in the service worker.
    api.ready = (async () => {
      const locale = await chrome.runtime.sendMessage({type:'pffUiLocale'});
      const folder = locale === 'zh-CN' ? 'zh_CN' : 'en';
      const response = await fetch(chrome.runtime.getURL('_locales/' + folder + '/messages.json'));
      if (!response.ok) throw Error('Could not load extension messages.');
      catalog = await response.json();
      api.locale = t('formatLocale');
    })();
    // Requests await this promise and surface initialization failures in the UI.
    api.ready.catch(() => {});
  }
})();
