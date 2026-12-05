(() => {
  function t(key, ...substitutions) {
    return chrome.i18n.getMessage(key, substitutions.map(String));
  }

  globalThis.PFFI18n = {t, locale: t('formatLocale')};
})();
