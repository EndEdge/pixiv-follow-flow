(() => {
  'use strict';
  const {t, locale} = globalThis.PFFI18n;
  const app = globalThis.PFF ||= {};
  const socialChanges = new EventTarget();
  const socialStates = new Map();
  const downloadChanges = new EventTarget();
  // Multiple views can display the same artwork. An undefined key is a whole-work save.
  const activeDownloads = new Map();
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const paths = {
    like: 'M4 13.8c1.6 3.3 4.5 5.3 8 5.3s6.4-2 8-5.3',
    bookmark: 'M12 20.7 4.1 13A5.7 5.7 0 0 1 12 4.9 5.7 5.7 0 0 1 19.9 13Z',
    view: 'M2.2 12s3.5-6.6 9.8-6.6 9.8 6.6 9.8 6.6-3.5 6.6-9.8 6.6S2.2 12 2.2 12Zm12.5 0a2.7 2.7 0 1 0-5.4 0 2.7 2.7 0 0 0 5.4 0Z',
    more: 'M5 12h.1m6.8 0h.1m6.8 0h.1',
    share: 'M12 15V2.8m-4.8 4.8L12 2.8l4.8 4.8M3.5 13.5v5.4a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5.4',
    link: 'm10 14 4-4m-6.8 2.7-2 2a3.6 3.6 0 0 0 5.1 5.1l3.8-3.8a3.6 3.6 0 0 0 0-5.1m2.7.4 2-2a3.6 3.6 0 0 0-5.1-5.1L9.9 8a3.6 3.6 0 0 0 0 5.1',
    check: 'm4.5 12.4 4.9 4.9L19.5 7.1',
    settings: 'm9.5 3-.6 2.3-1.4.8-2.3-.6-2.1 3.6 1.7 1.7v2.4l-1.7 1.7 2.1 3.6 2.3-.6 1.4.8.6 2.3h5l.6-2.3 1.4-.8 2.3.6 2.1-3.6-1.7-1.7v-2.4l1.7-1.7-2.1-3.6-2.3.6-1.4-.8-.6-2.3ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0Z',
    download: 'M12 3.4v11.4m-4.5-4.1 4.5 4.5 4.5-4.5M4 15.6v3.2c0 .9.6 1.6 1.6 1.6h12.8c1 0 1.6-.7 1.6-1.6v-3.2',
    saved: 'm5.5 9.5 4.1 4.1 8.8-9M4 15.6v3.2c0 .9.6 1.6 1.6 1.6h12.8c1 0 1.6-.7 1.6-1.6v-3.2',
    partial: 'M5.5 10h1m5 0h1m5 0h1M4 15.6v3.2c0 .9.6 1.6 1.6 1.6h12.8c1 0 1.6-.7 1.6-1.6v-3.2',
    history: 'M4 10a8 8 0 1 1 .6 7M4 4.5V10h5.5M12 7.5V12l3 2',
    calendar: 'M7 3v4m10-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Z',
    refresh: 'M20 10a8 8 0 1 0-1.5 7M20 4v6h-6',
    up: 'M12 20V4m-7 7 7-7 7 7',
    external: 'M14 3h7v7m0-7L10 14M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5',
    previous: 'm14.5 5.5-6.3 6.5 6.3 6.5',
    next: 'm9.5 5.5 6.3 6.5-6.3 6.5'
  };
  const counts = new Intl.NumberFormat(locale);
  const compactCounts = new Intl.NumberFormat(locale, {notation: 'compact', maximumFractionDigits: 1});

  function socialState(id, work) {
    let state = socialStates.get(id);
    if (!state) {
      state = {
        like:{active:work.liked === true, count:work.likeCount, busy:false, updated:0},
        bookmark:{active:work.bookmarked === true, count:work.bookmarkCount, busy:false, updated:0},
        listeners:0
      };
      socialStates.set(id, state);
    }
    state.listeners++;
    return state;
  }

  function icon(name) {
    const svg = document.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('class', 'pff-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('stroke-linecap', 'round');
    const path = document.createElementNS(svgNamespace, 'path');
    path.setAttribute('d', paths[name]);
    if (name === 'more') path.setAttribute('stroke-width', '3.4');
    svg.append(path);
    if (name === 'like') {
      for (const x of [6.5, 17.5]) {
        const eye = document.createElementNS(svgNamespace, 'circle');
        eye.setAttribute('cx', x);
        eye.setAttribute('cy', '7.3');
        eye.setAttribute('r', '2.1');
        eye.setAttribute('stroke', 'none');
        eye.setAttribute('fill', 'currentColor');
        svg.append(eye);
      }
    }
    return svg;
  }

  function actionGlyph(name) {
    const glyph = document.createElement('span');
    glyph.className = 'pff-action-glyph';
    glyph.append(icon(name));
    return glyph;
  }

  function button(label, action) {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.addEventListener('click', event => {
      if (event.isTrusted) action();
    });
    return node;
  }

  function markDownload(control, state, label, hint = label) {
    if (control.dataset.history !== state) {
      control.dataset.history = state;
      const symbol = state === 'none' ? 'download' : state;
      control.replaceChildren(control.classList.contains('pff-action-icon') ? actionGlyph(symbol) : icon(symbol));
    }
    control.setAttribute('aria-label', label);
    control.dataset.historyHint = hint;
    if (!control.hasAttribute('aria-busy')) control.title = hint;
  }

  function createMenu(label, symbol, signal, onOpen) {
    const menu = document.createElement('details');
    menu.className = 'pff-actions-menu';
    const summary = document.createElement('summary');
    summary.className = 'pff-action-icon';
    summary.title = label;
    summary.append(actionGlyph(symbol));
    summary.setAttribute('aria-label', label);
    const panel = document.createElement('div');
    panel.className = 'pff-actions-panel';
    menu.name = 'pff-work-actions';
    menu.append(summary, panel);
    function item(label, action, symbol) {
      const control = button(label, () => {
        menu.open = false;
        summary.focus({preventScroll: true});
        action();
      });
      if (symbol) control.prepend(icon(symbol));
      panel.append(control);
      return control;
    }
    const outside = event => { if (!event.composedPath().includes(menu)) menu.open = false; };
    let menuEvents;
    function positionMenu() {
      if (!menu.open) return;
      const rect = summary.getBoundingClientRect();
      const viewport = window.visualViewport;
      const x = viewport?.offsetLeft || 0, y = viewport?.offsetTop || 0;
      const width = viewport?.width || document.documentElement.clientWidth;
      const height = viewport?.height || document.documentElement.clientHeight;
      const heading = summary.closest('.pff-app-page')?.querySelector('.pff-app-heading');
      const top = Math.max(y, heading?.getBoundingClientRect().bottom || y);
      if (rect.bottom <= top || rect.top >= y + height || rect.right <= x || rect.left >= x + width) {
        menu.open = false;
        return;
      }
      const edge = 8, gap = 4;
      const above = rect.top - top - edge - gap;
      const below = y + height - rect.bottom - edge - gap;
      panel.style.setProperty('--pff-menu-width', Math.max(0, width - edge * 2) + 'px');
      const contentHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
      const useBelow = contentHeight > above && below > above;
      panel.classList.toggle('pff-open-below', useBelow);
      panel.style.maxHeight = Math.max(0, useBelow ? below : above) + 'px';
      const left = Math.max(x + edge, Math.min(rect.right - panel.offsetWidth, x + width - edge - panel.offsetWidth));
      panel.style.right = (rect.right - left - panel.offsetWidth) + 'px';
    }
    signal.addEventListener('abort', () => menuEvents?.abort(), {once: true});
    menu.addEventListener('toggle', () => {
      menuEvents?.abort();
      if (!menu.open || signal.aborted) return;
      onOpen?.();
      positionMenu();
      if (!menu.open) return;
      menuEvents = new AbortController();
      const options = {signal: menuEvents.signal, passive: true};
      document.addEventListener('pointerdown', outside, {...options, capture: true});
      document.addEventListener('scroll', positionMenu, {...options, capture: true});
      window.addEventListener('resize', positionMenu, options);
      window.visualViewport?.addEventListener('resize', positionMenu, options);
      window.visualViewport?.addEventListener('scroll', positionMenu, options);
    });
    menu.addEventListener('focusout', event => {
      if (menu.open && !menu.contains(event.relatedTarget)) menu.open = false;
    });
    menu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !menu.open) return;
      event.stopPropagation();
      menu.open = false;
      summary.focus({preventScroll: true});
    });
    return {menu, summary, item};
  }

  function shareControl(work, signal, url) {
    const announcement = document.createElement('span');
    announcement.className = 'pff-sr-only';
    announcement.setAttribute('role', 'status');
    const shareData = {title: work.title, url: url};
    const share = createMenu(t('share'), 'share', signal, () => {
      systemItem.hidden = !(typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare(shareData)));
    });
    share.menu.classList.add('pff-share-menu');
    share.summary.classList.add('pff-action-share');
    share.item(t('copyLink'), copyLink, 'link');
    const systemItem = share.item(t('shareVia'), shareViaSystem, 'share');
    systemItem.hidden = true;
    const shareRecovery = document.createElement('div');
    shareRecovery.className = 'pff-actions-recovery pff-share-recovery';
    let copiedTimer;
    signal.addEventListener('abort', () => clearTimeout(copiedTimer), {once:true});

    async function copyLink() {
      shareRecovery.replaceChildren();
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        if (signal.aborted) return;
        const field = document.createElement('input');
        field.className = 'pff-share-url';
        field.readOnly = true;
        field.value = url;
        field.setAttribute('aria-label', t('artworkLink'));
        shareRecovery.append(field);
        field.focus({preventScroll:true});
        field.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch { /* The selected link remains available for manual copy. */ }
        if (!copied) {
          const message = document.createElement('span');
          message.textContent = t('copyLinkManually');
          shareRecovery.prepend(message);
          return;
        }
        shareRecovery.replaceChildren();
        share.summary.focus({preventScroll:true});
      }
      if (signal.aborted) return;
      clearTimeout(copiedTimer);
      announcement.textContent = share.summary.title = t('linkCopied');
      share.summary.toggleAttribute('data-copied', true);
      share.summary.replaceChildren(actionGlyph('check'));
      copiedTimer = setTimeout(() => {
        share.summary.removeAttribute('data-copied');
        share.summary.title = t('share');
        share.summary.replaceChildren(actionGlyph('share'));
      }, 1800);
    }

    async function shareViaSystem() {
      shareRecovery.replaceChildren();
      try {
        await navigator.share(shareData);
      } catch (error) {
        if (error?.name === 'AbortError' || signal.aborted) return;
        const message = document.createElement('span');
        message.textContent = t('shareIncomplete');
        shareRecovery.append(message, button(t('copyLink'), copyLink));
      }
    }

    return {menu: share.menu, recovery: shareRecovery, announcement};
  }

  function mount(container, work) {
    const id = String(work.id);
    const lifetime = new AbortController();
    const root = document.createElement('div');
    root.className = 'pff-actions';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', t('artworkActions'));
    const row = document.createElement('div');
    row.className = 'pff-actions-row';
    const stats = document.createElement('div');
    stats.className = 'pff-action-stats';
    const tools = document.createElement('div');
    tools.className = 'pff-action-tools';
    row.append(stats, tools);
    const downloadButton = button(t('download'), () => download());
    downloadButton.className = 'pff-action-icon pff-action-download';
    markDownload(downloadButton, 'none', t('download'), work.count > 1 ? t('downloadFullArtwork') : t('downloadArtwork'));
    const pageButtons = new Map();
    let savedPages = new Set();
    let stopHistory;
    function markPage(control, index) {
      const name = t('pageNumber', index + 1);
      const saved = savedPages.has(index);
      markDownload(control, saved ? 'saved' : 'none', saved ? name + t('downloaded') : t('download') + name,
        saved ? name + t('pageSavedDuplicateHint') : t('download') + name);
    }
    function showHistory(history) {
      savedPages = new Set(history.pages);
      if (history.saved) {
        markDownload(downloadButton, 'saved', t('downloaded'), t('formatSavedDuplicateHint'));
      } else if (history.whole) {
        const label = history.unknownWhole ? t('unknownDownloadFormat') : t('otherDownloadFormat');
        markDownload(downloadButton, 'history', label, t('useCurrentDownloadSettings', label));
      } else if (history.any) {
        const label = savedPages.size ? t('partialDownloadCount', savedPages.size, work.count) : t('downloadHistoryExists');
        markDownload(downloadButton, 'partial', label, t('useCurrentDownloadSettings', label));
      } else {
        markDownload(downloadButton, 'none', t('download'), work.count > 1 ? t('downloadFullArtwork') : t('downloadArtwork'));
      }
      for (const [index, control] of pageButtons) markPage(control, index);
    }
    const social = socialState(id, work);
    function releaseSocial() {
      if (!social.listeners && !social.like.busy && !social.bookmark.busy && !activeDownloads.has(id)) socialStates.delete(id);
    }
    const likeButton = button(t('like'), like);
    const bookmarkButton = button(t('bookmark'), () => bookmark(undefined, !social.bookmark.active));
    const views = document.createElement('span');
    views.setAttribute('role', 'img');
    let viewCount = work.viewCount;
    for (const [key, control] of [['like', likeButton], ['bookmark', bookmarkButton], ['view', views]]) {
      control.className = key === 'view' ? 'pff-stat' : 'pff-stat pff-action-' + key;
      control.dataset.stat = key;
      const amount = document.createElement('span');
      amount.className = 'pff-stat-count';
      control.replaceChildren(actionGlyph(key), amount);
      stats.append(control);
    }
    function downloadBusy(index) {
      const active = activeDownloads.get(id);
      return Boolean(active && (index === undefined || active.has(undefined) || active.has(index)));
    }
    const more = createMenu(t('moreActions'), 'more', lifetime.signal);
    const downloadItems = [more.item(t('bookmarkAndDownload'), () => download({bookmark: true}))];
    if (work.count > 1 && Number(work.type) !== 2) {
      downloadItems.push(more.item(t('zipOnce'), () => download({mode: 'zip'})),
        more.item(t('separatePagesOnce'), () => download({mode: 'files'})));
    }
    const bookmarkItems = [more.item(t('publicBookmark'), () => bookmark('public')), more.item(t('privateBookmark'), () => bookmark('private'))];
    const share = shareControl(work, lifetime.signal, 'https://www.pixiv.net/artworks/' + encodeURIComponent(id));

    const status = document.createElement('div');
    status.className = 'pff-actions-status';
    status.setAttribute('role', 'status');
    const markStatus = document.createElement('span');
    const likeStatus = document.createElement('span');
    status.append(markStatus, likeStatus);
    const announcement = document.createElement('span');
    announcement.className = 'pff-sr-only';
    announcement.setAttribute('role', 'status');
    const markRecovery = document.createElement('div');
    markRecovery.className = 'pff-actions-recovery';
    const fileNotices = new Map();
    function clearNotice(index) {
      fileNotices.get(index)?.remove();
      fileNotices.delete(index);
    }
    function showNotice(index, message, ...controls) {
      clearNotice(index);
      const notice = document.createElement('div');
      notice.className = 'pff-actions-recovery';
      const label = document.createElement('span');
      label.textContent = index === undefined ? message : t('pageNotice', index + 1, message);
      notice.append(label, ...controls);
      fileNotices.set(index, notice);
      status.append(notice);
    }
    tools.append(more.menu, share.menu, downloadButton);
    root.append(row, status, markRecovery, share.recovery, share.announcement, announcement);
    container.append(root);

    function setStats(values) {
      viewCount = values.view ?? viewCount;
      for (const [key, flag] of [['like','liked'], ['bookmark','bookmarked']]) {
        const state = social[key];
        // A caption may finish loading after a successful click on another copy of the work.
        if (values.requestedAt < state.updated) continue;
        if (typeof values[flag] === 'boolean') state.active = values[flag];
        if (Number.isSafeInteger(values[key])) state.count = values[key];
        state.updated = values.requestedAt;
      }
      socialChanges.dispatchEvent(new Event(id));
    }

    function drawStat(control, value, label, description) {
      const amount = Number.isSafeInteger(value) ? counts.format(value) : '';
      control.lastElementChild.textContent = value >= 10000 ? compactCounts.format(value) : amount;
      control.title = amount ? description + ' · ' + amount : description;
      control.setAttribute('aria-label', label);
      if (amount) control.setAttribute('aria-description', control.title);
    }

    function renderButtons() {
      const downloading = downloadBusy();
      downloadButton.setAttribute('aria-busy', String(activeDownloads.get(id)?.has(undefined) === true));
      const liked = social.like.active, bookmarked = social.bookmark.active;
      drawStat(likeButton, social.like.count, liked ? t('liked') : t('like'), liked ? t('liked') : t('like'));
      drawStat(bookmarkButton, social.bookmark.count, bookmarked ? t('bookmarked') : t('bookmark'), bookmarked ? t('removeBookmark') : t('bookmark'));
      likeButton.setAttribute('aria-pressed', String(liked));
      likeButton.setAttribute('aria-busy', String(social.like.busy));
      likeButton.disabled = liked || social.like.busy;
      bookmarkButton.setAttribute('aria-pressed', String(bookmarked));
      bookmarkButton.setAttribute('aria-busy', String(social.bookmark.busy));
      bookmarkButton.disabled = social.bookmark.busy || downloading;
      views.hidden = !Number.isSafeInteger(viewCount);
      if (!views.hidden) drawStat(views, viewCount, t('viewCount', counts.format(viewCount)), t('views'));
      for (const control of bookmarkItems) control.disabled = bookmarked || bookmarkButton.disabled;
      for (const control of [downloadButton, ...downloadItems]) control.disabled = downloading;
      for (const [index, control] of pageButtons) {
        control.disabled = downloadBusy(index);
        control.setAttribute('aria-busy', String(activeDownloads.get(id)?.has(index) === true));
      }
      for (const [index, notice] of fileNotices) {
        const retry = notice.querySelector('button');
        if (retry) retry.disabled = downloadBusy(index);
      }
    }
    downloadChanges.addEventListener(id, renderButtons, {signal:lifetime.signal});
    socialChanges.addEventListener(id, event => {
      if (event.detail === 'bookmark') {
        markStatus.textContent = '';
        markRecovery.replaceChildren();
      } else if (event.detail === 'like') likeStatus.textContent = '';
      renderButtons();
    }, {signal:lifetime.signal});
    function updateSocial(key, active, count) {
      const state = social[key];
      if (Number.isSafeInteger(count)) state.count = count;
      else if (Number.isSafeInteger(state.count) && state.active !== active) state.count = Math.max(0, state.count + (active ? 1 : -1));
      state.active = active;
      state.updated = performance.now();
      socialChanges.dispatchEvent(new CustomEvent(id, {detail:key}));
    }
    async function like() {
      const state = social.like;
      if (state.active || state.busy || lifetime.signal.aborted) return;
      state.busy = true;
      likeStatus.textContent = '';
      socialChanges.dispatchEvent(new Event(id));
      try { updateSocial('like', true, await app.upstream.like(id)); }
      catch (error) {
        if (!lifetime.signal.aborted) likeStatus.textContent = t('likeFailed', error?.message || String(error));
      } finally {
        state.busy = false;
        socialChanges.dispatchEvent(new Event(id));
        releaseSocial();
      }
    }
    function bookmarkFailed(error, visibility, desired = true) {
      if (lifetime.signal.aborted) return;
      markStatus.textContent = t(desired ? 'bookmarkFailed' : 'removeBookmarkFailed', error?.message || String(error));
      markRecovery.replaceChildren(button(t(desired ? 'retryBookmark' : 'retryRemoveBookmark'), () => bookmark(visibility, desired)));
    }
    async function bookmark(visibility, desired = true) {
      const state = social.bookmark;
      if (state.active === desired || state.busy || downloadBusy() || lifetime.signal.aborted) return;
      state.busy = true;
      markStatus.textContent = '';
      announcement.textContent = '';
      markRecovery.replaceChildren();
      socialChanges.dispatchEvent(new Event(id));
      try {
        const count = desired ? await app.upstream.bookmark(id, visibility) : await app.upstream.unbookmark(id);
        updateSocial('bookmark', desired, count);
        if (!lifetime.signal.aborted) announcement.textContent = desired ? t('bookmarked') : t('bookmarkRemoved');
      } catch (error) { bookmarkFailed(error, visibility, desired); }
      finally {
        state.busy = false;
        socialChanges.dispatchEvent(new Event(id));
        releaseSocial();
      }
    }
    async function download(options = {}) {
      const {index} = options;
      if (downloadBusy(index) || lifetime.signal.aborted) return;
      const active = activeDownloads.get(id) || new Set();
      active.add(index);
      activeDownloads.set(id, active);
      let socialPhaseStarted = options.retry === true;
      const activeButton = pageButtons.get(index) || downloadButton;
      activeButton.setAttribute('aria-busy', 'true');
      function setActivity(label) {
        activeButton.title = label;
        activeButton.setAttribute('aria-description', label);
      }
      setActivity(t('preparingDownload'));
      downloadChanges.dispatchEvent(new Event(id));
      clearNotice(index);
      announcement.textContent = '';
      if (active.size === 1) likeStatus.textContent = '';
      try {
        const result = await app.upstream.download(id, {
          ...options,
          bookmark: social.bookmark.active || social.bookmark.busy ? false : options.bookmark,
          onSocialPhaseStarted() { socialPhaseStarted = true; },
          onProgress(percent) {
            if (lifetime.signal.aborted || !Number.isFinite(percent)) return;
            const value = Math.max(0, Math.min(100, Math.round(percent))) + '%';
            activeButton.style.setProperty('--pff-progress', value);
            activeButton.classList.add('pff-determinate');
            setActivity(t('downloading', value));
          },
          onBookmarked(count) { updateSocial('bookmark', true, count); },
          onLiked(count) { updateSocial('like', true, count); },
          onBookmarkError: bookmarkFailed,
          onLikeError(error) {
            if (!lifetime.signal.aborted) likeStatus.textContent = t('likeFailed', error?.message || String(error));
          }
        });
        if (lifetime.signal.aborted) return;
        if (result?.duplicate) {
          showNotice(index, t('duplicateDownload'), button(t('downloadAnyway'), () => download({...options, force: true})),
            button(t('cancel'), () => clearNotice(index)));
        } else if (result?.ok === false) throw Error(result.error || t('saveFailed'));
        else announcement.textContent = result?.skipped ? t('duplicateSkipped') : t('saved');
      } catch (error) {
        if (!lifetime.signal.aborted) {
          if (error?.name === 'CancelError' || error?.name === 'AbortError') {
            showNotice(index, t('downloadCanceled'));
            return;
          }
          showNotice(index, t('downloadFailed', error?.message || String(error)), button(t('retryDownload'), () => download({
            ...options, ...(socialPhaseStarted ? {bookmark: false, retry: true} : {}),
            resumePages: error?.savedPages ?? options.resumePages
          })));
        }
      } finally {
        activeButton.removeAttribute('aria-busy');
        activeButton.removeAttribute('aria-description');
        activeButton.classList.remove('pff-determinate');
        activeButton.style.removeProperty('--pff-progress');
        activeButton.title = activeButton.dataset.historyHint;
        active.delete(index);
        if (!active.size) activeDownloads.delete(id);
        downloadChanges.dispatchEvent(new Event(id));
        releaseSocial();
      }
    }
    renderButtons();
    return {
      setStats,
      pageButton(index) {
        const control = button('', () => download({index}));
        control.className = 'pff-page-save';
        control.disabled = downloadBusy(index);
        control.setAttribute('aria-busy', String(activeDownloads.get(id)?.has(index) === true));
        pageButtons.set(index, control);
        markPage(control, index);
        return control;
      },
      observeHistory(visible) {
        if (visible && !stopHistory) {
          stopHistory = app.upstream.watchHistory(id, work.type, work.count, showHistory);
        } else if (!visible && stopHistory) {
          stopHistory();
          stopHistory = undefined;
        }
      },
      dispose() {
        if (lifetime.signal.aborted) return;
        lifetime.abort();
        social.listeners--;
        releaseSocial();
        stopHistory?.();
        pageButtons.clear();
        root.remove();
      }
    };
  }
  app.actions = Object.freeze({mount, icon, glyph: actionGlyph, share: shareControl});
})();
