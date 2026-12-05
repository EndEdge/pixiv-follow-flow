(() => {
  'use strict';
  const {t} = globalThis.PFFI18n;
  const app = globalThis.PFF ||= {};
  let current, stopHeaderWatch;

  // A native profile owns both the public follow button and Pixiv's recommendation
  // portal. Keep that document alive, including its original React event handlers.
  function nativeButton(doc, id, root = doc.querySelector('.__top_side_menu_body, main, [role="main"]')) {
    const heading = root?.querySelector('h1');
    for (let node = heading?.parentElement; node; node = node.parentElement) {
      const candidates = node.querySelectorAll('button[data-click-label="follow"],button.gtm-profile-follow-button-follow');
      for (const button of candidates) {
        const owner = button.dataset.gtmUserId;
        const entity = button.closest('[data-ga4-entity-id]')?.dataset.ga4EntityId;
        if (owner && owner !== id || entity && entity !== 'user/' + id) continue;
        if (!owner && !entity && !button.classList.contains('gtm-profile-follow-button-follow')) continue;
        if (button.closest('aside,li,article,[role="dialog"]')) continue;
        if (!owner) throw Error(t('signInBeforeFollow'));
        if (button.disabled || button.getAttribute('aria-busy') === 'true') continue;
        if (button.dataset.variant === 'Default') return {button, followed:true};
        if (button.dataset.variant === 'Primary') return {button, followed:false};
      }
      if (node === root) break;
    }
  }

  function waitFor(read, signal, doc, message, timeout = 20000) {
    return new Promise((resolve, reject) => {
      let timer, interval, observer;
      function finish(fn, value) {
        clearTimeout(timer);
        clearInterval(interval);
        observer?.disconnect();
        signal.removeEventListener('abort', abort);
        fn(value);
      }
      function abort() { finish(reject, Error(t('followOperationEnded'))); }
      function check() {
        try {
          const value = read();
          if (value) finish(resolve, value);
        } catch (error) { finish(reject, error); }
      }
      if (signal.aborted) { abort(); return; }
      signal.addEventListener('abort', abort, {once:true});
      if (doc) {
        observer = new MutationObserver(check);
        observer.observe(doc.documentElement, {subtree:true, childList:true, attributes:true,
          attributeFilter:['disabled','data-variant','data-gtm-user-id','aria-busy']});
      } else interval = setInterval(check, 100);
      timer = setTimeout(() => finish(reject, Error(message)), timeout);
      check();
    });
  }

  function recommendationSheet(doc) {
    // Desktop Pixiv mounts the sheet directly under a body portal without role=dialog.
    const sheet = doc.querySelector('body > div > .sc-3cf2e2d6-0');
    if (sheet) return sheet;
    for (const candidate of doc.querySelectorAll('body > div > div, body > [role="dialog"]')) {
      const style = doc.defaultView.getComputedStyle(candidate);
      if (style.position === 'fixed' && style.bottom === '0px' &&
          candidate.querySelector('a[href*="/users/"]') && candidate.querySelector('button[data-click-label="follow"]')) return candidate;
    }
  }

  function markArtistLinks(sheet) {
    for (const link of sheet.querySelectorAll('a[href]:not([download])')) {
      if (link.origin !== location.origin || link.search || link.hash) continue;
      const url = new URL(link.href);
      if (app.routes.artist(url)) link.setAttribute('href', app.routes.artistFlowHref(url.pathname));
    }
  }

  function watchHeaderSheet() {
    stopHeaderWatch?.();
    // On a flow author page the native portal belongs to the top-level site.
    // Only decorate its plain author links. Pixiv owns the sheet and its controls.
    let sheet;
    const observer = new MutationObserver(refresh);
    const expiry = setTimeout(stop, 60000);
    function stop() {
      clearTimeout(expiry);
      observer.disconnect();
      stopHeaderWatch = undefined;
    }
    function refresh(records = []) {
      if (sheet && !sheet.isConnected) { stop(); return; }
      if (sheet && !records.some(record => sheet.contains(record.target))) return;
      sheet ||= recommendationSheet(document);
      if (sheet) {
        clearTimeout(expiry);
        markArtistLinks(sheet);
      }
    }
    stopHeaderWatch = stop;
    observer.observe(document.body, {childList:true, subtree:true, attributes:true, attributeFilter:['href']});
    refresh();
  }

  function close(session) {
    if (current !== session) return;
    current = undefined;
    const hadFocus = session.frame && document.activeElement === session.frame;
    session.events.abort();
    session.frame?.remove();
    if (hadFocus && session.origin?.isConnected) session.origin.focus({preventScroll:true});
  }

  function watchSheet(session, doc) {
    const {frame, events, origin} = session;
    let sheet, animation = 0;
    const resize = new ResizeObserver(fit);
    function fit() {
      if (!sheet?.isConnected) return;
      // The original document keeps the viewport size of the timeline. Only its
      // bottom sheet can paint or receive input over the surrounding page.
      const height = Math.ceil(sheet.getBoundingClientRect().height);
      if (height > 0) frame.style.clipPath = 'inset(max(0px, calc(100% - ' + height + 'px)) 0 0)';
    }
    function refresh() {
      animation = 0;
      if (sheet?.isConnected) { markArtistLinks(sheet); return; }
      const next = recommendationSheet(doc);
      if (!next) { if (sheet) close(session); return; }
      sheet = next;
      markArtistLinks(sheet);
      let portal = sheet;
      while (portal.parentElement && portal.parentElement !== doc.body) portal = portal.parentElement;
      for (const child of doc.body.children) {
        if (child !== portal && child instanceof doc.defaultView.HTMLElement) child.style.setProperty('visibility','hidden','important');
      }
      for (const node of [doc.documentElement, doc.body]) node.style.setProperty('background','transparent','important');
      resize.disconnect();
      resize.observe(sheet);
      fit();
      frame.style.visibility = 'visible';
      frame.tabIndex = 0;
      frame.removeAttribute('aria-hidden');
      // The frame is appended after the entire feed. A keyboard user should
      // reach its native controls next, unless they already moved elsewhere.
      if (session.focusSheet && document.activeElement === origin) {
        if (!sheet.hasAttribute('tabindex')) sheet.tabIndex = -1;
        sheet.focus({preventScroll:true});
      }
      sheet.addEventListener('click', event => {
        const button = event.target.closest?.('button[data-click-label="follow"][data-gtm-user-id]');
        if (event.isTrusted && button && !button.disabled && ['Primary','Default'].includes(button.dataset.variant)) {
          session.recommended.set(button.dataset.gtmUserId, button.dataset.variant === 'Primary');
        }
        const link = event.target.closest?.('a[href]');
        if (!event.isTrusted || !link || link.origin !== location.origin || link.target && link.target !== '_self' ||
            event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const url = new URL(link.href);
        event.preventDefault();
        event.stopPropagation();
        const opened = app.openFollowDestination?.(url, origin);
        close(session);
        if (!opened) location.assign(url.href);
      }, {signal:events.signal, capture:true});
    }
    function schedule() {
      if (sheet && session.recommended.size) {
        for (const button of sheet.querySelectorAll('button[data-click-label="follow"][data-gtm-user-id]:enabled')) {
          const id = button.dataset.gtmUserId;
          if (!session.recommended.has(id)) continue;
          const followed = session.recommended.get(id);
          if (button.dataset.variant !== (followed ? 'Default' : 'Primary')) continue;
          session.recommended.delete(id);
          app.authorPreview.commitRelationship(id, followed);
        }
      }
      if (!animation) animation = requestAnimationFrame(refresh);
    }
    const changes = new MutationObserver(schedule);
    changes.observe(doc.body, {childList:true, subtree:true, attributes:true, attributeFilter:['data-variant','disabled','href']});
    events.signal.addEventListener('abort', () => {
      changes.disconnect();
      resize.disconnect();
      cancelAnimationFrame(animation);
    }, {once:true});
    refresh();
  }

  async function execute(session) {
    const {id, desired, frame, events, header} = session;
    const signal = events.signal;
    const doc = header ? document : await waitFor(() => {
      const doc = frame.contentDocument;
      if (!doc?.body || doc.URL === 'about:blank') return;
      const route = app.routes.artist(new URL(doc.URL));
      if (route?.id !== id || doc.location.origin !== location.origin) throw Error(t('followControlNotOpened'));
      return doc;
    }, signal, null, t('followControlTimeout'));
    const read = () => nativeButton(doc, id, header ? doc.querySelector('[data-pff-profile-header]') : undefined);
    const state = await waitFor(read, signal, doc, t('artistFollowControlUnavailable'));
    const ready = read();
    if (ready?.followed === desired) { close(session); return {followed:desired}; }
    if (signal.aborted || ready?.button !== state.button || !state.button.isConnected) throw Error(t('followStatusChanged'));
    // Pixiv chooses the operation from its current button state. A stale
    // timeline label must never cause the inverse operation.
    if (desired) {
      if (frame) watchSheet(session, doc);
      else watchHeaderSheet();
    }
    state.button.click();
    const unconfirmed = desired ? t('followNotConfirmed') : t('unfollowNotConfirmed');
    let busy = false;
    try {
      await waitFor(() => {
        const next = read();
        if (next?.followed === desired) return true;
        if (busy && next) throw Error(unconfirmed);
        if (state.button.disabled) busy = true;
      }, signal, doc, unconfirmed, 15000);
    } catch (error) {
      if (signal.aborted || await app.api.artistRelationship(id, signal) !== desired) throw error;
    }
    if (!frame || !desired) { close(session); return {followed:desired}; }
    // Empty recommendation responses have no DOM. Retain at most this one
    // document to allow slow results, then release it if no sheet arrived.
    const idle = setTimeout(() => { if (frame.getAttribute('aria-hidden') === 'true') close(session); }, 60000);
    signal.addEventListener('abort', () => clearTimeout(idle), {once:true});
    return {followed:true};
  }

  function setFollowing(id, desired, origin, focusSheet = false) {
    id = String(id);
    if (!/^\d+$/.test(id) || typeof desired !== 'boolean' || !origin?.isConnected) throw Error(t('artistNotFound'));
    if (current?.pending) {
      if (current.id === id && current.desired === desired) return current.pending;
      throw Error(t('followAlreadyUpdating'));
    }
    if (current) close(current);
    const header = app.routes.artist(new URL(location.href))?.id === id
      ? document.querySelector('[data-pff-profile-header]') || undefined : undefined;
    const session = current = {id, desired, header, origin, focusSheet, url:location.href, events:new AbortController(), recommended:new Map()};
    if (!header) {
      session.frame = createFrame(id);
      document.body.append(session.frame);
    }
    session.pending = execute(session).catch(error => { close(session); throw error; }).finally(() => { session.pending = null; });
    return session.pending;
  }
  function createFrame(id) {
    const frame = document.createElement('iframe');
    frame.className = 'pff-native-recommendations';
    frame.title = t('suggestedArtists');
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;padding:0;background:transparent;visibility:hidden;clip-path:inset(100% 0 0);z-index:2147483646;color-scheme:normal;';
    frame.src = new URL('/users/' + id, location.origin).href;
    return frame;
  }
  function dismiss() {
    stopHeaderWatch?.();
    if (current) close(current);
  }
  window.addEventListener('pagehide', dismiss);
  window.navigation?.addEventListener('currententrychange', () => {
    stopHeaderWatch?.();
    if (current && location.href !== current.url) dismiss();
  });
  app.nativeFollow = {setFollowing, watchHeaderSheet, dismiss};
})();
