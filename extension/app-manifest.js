(() => {
  'use strict';
  const {t, locale} = globalThis.PFFI18n;
  const manifest = document.createElement('link');
  manifest.rel = 'manifest';
  manifest.href = chrome.runtime.getURL(locale === 'zh-CN' ? 'app.webmanifest' : 'app.en.webmanifest');
  manifest.dataset.pffManifest = '';
  const theme = document.createElement('meta');
  theme.name = 'theme-color';
  theme.content = '#0096fa';
  theme.dataset.pffThemeColor = '';
  const standalone = matchMedia('(display-mode: standalone)');
  const menuHint = t('installMenuHint');
  let prompt, panel;

  function showInstallButton() {
    panel = document.createElement('div');
    panel.className = 'pff-app-install';
    panel.lang = locale;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t('installApp');
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    panel.append(button, status);
    document.body.append(panel);
    button.addEventListener('click', async event => {
      if (!event.isTrusted || button.getAttribute('aria-busy') === 'true') return;
      button.setAttribute('aria-busy', 'true');
      status.textContent = '';
      try {
        if (typeof navigator.install === 'function') {
          await navigator.install();
        } else if (prompt) {
          const invite = prompt;
          prompt = undefined;
          await invite.prompt();
          if ((await invite.userChoice).outcome !== 'accepted') return;
        } else {
          status.textContent = menuHint;
          return;
        }
        button.hidden = true;
        status.textContent = t('installedAppHint');
      } catch (error) {
        if (error?.name !== 'AbortError') status.textContent = menuHint;
      } finally {
        button.removeAttribute('aria-busy');
      }
    });
  }

  function sync() {
    const feed = PFF.routes.feed(new URL(location.href));
    if (feed && !standalone.matches && new URLSearchParams(location.search).get('pff-install') === '1') {
      if (!panel?.isConnected && document.body) showInstallButton();
    } else {
      panel?.remove();
      panel = prompt = undefined;
    }
    if (!feed) {
      manifest.remove();
      theme.remove();
      return;
    }
    // Chrome uses the first manifest link in document order. Leave Pixiv's
    // own link intact so SPA navigation can return to its normal manifest.
    const head = document.head;
    if (head && head.querySelector('link[rel~="manifest" i]') !== manifest) head.prepend(manifest);
    if (head && head.querySelector('meta[name="theme-color" i]') !== theme) head.prepend(theme);
  }

  const head = document.head;
  if (head) new MutationObserver(sync).observe(head, {childList:true, subtree:true, attributes:true, attributeFilter:['rel']});
  window.addEventListener('beforeinstallprompt', event => {
    if (!panel?.isConnected || typeof navigator.install === 'function') return;
    event.preventDefault();
    prompt = event;
  });
  standalone.addEventListener('change', sync);
  window.navigation?.addEventListener('currententrychange', sync);
  window.addEventListener('popstate', sync);
  window.addEventListener('pageshow', sync);
  sync();
})();
