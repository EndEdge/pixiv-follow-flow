(() => {
  'use strict';
  const {t} = globalThis.PFFI18n;
  const app = globalThis.PFF ||= {};
  function hashRoute() {
    const work = /^#pff-work=(\d+)$/.exec(location.hash);
    if (work) return {kind:'work', id:work[1]};
    const artist = /^#pff-artist=(\d+)(?:\/(illustrations|manga))?$/.exec(location.hash);
    return artist && {kind:'artist', id:artist[1], tab:artist[2] || 'all'};
  }
  function samePage(a, b) { return a && b && a.kind === b.kind && a.id === b.id && a.tab === b.tab; }
  function destination(url) {
    // The embedded views represent plain works and profiles. Preserve links to
    // a particular comment, image or filtered view as their author supplied them.
    if (url.origin !== location.origin || url.hash) return;
    const artist = app.routes.artist(url);
    if (artist && (!url.search || (artist.flow && [...url.searchParams.keys()].every(key => key === 'pff-flow')))) return artist;
    if (url.search) return;
    const work = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?artworks\/(\d+)\/?$/i.exec(url.pathname);
    if (work) return {kind:'work', id:work[1]};
  }

  function bind(view, makeDetailCard) {
    const stack = [];
    const options = {signal:view.signal};
    let restoration;
    function openNative(url) {
      url.searchParams.delete('pff-flow');
      if (app.routes.feedPath.test(url.pathname)) {
        url.searchParams.set('pff-native', '1');
        url.searchParams.delete('pff-install');
      }
      view.toolStatus.textContent = '';
      chrome.runtime.sendMessage({type:'pffOpenNative', url:url.href}).then(result => {
        if (!result?.ok) throw Error(result?.error);
      }).catch(() => {
        if (!view.signal.aborted) view.toolStatus.textContent = t('openOriginalFailed');
      });
    }
    const level = () => {
      const index = window.navigation?.currentEntry?.index;
      return Number.isInteger(index) && index >= 0 ? index : Number(history.state?.pffWorkDepth) || 0;
    };

    function back() {
      if (history.state?.pffWorkEntry && hashRoute()) history.back();
      else if (!hashRoute() && view.route.kind === 'artist') {
        if (window.navigation?.canGoBack) history.back();
        else location.assign('/bookmark_new_illust.php');
      } else {
        history.replaceState(history.state, '', location.pathname + location.search);
        sync();
      }
    }

    function openWork(workOrId, trigger) {
      const id = String(workOrId?.id ?? workOrId);
      if (/^\d+$/.test(id)) open({kind:'work', id}, trigger, typeof workOrId === 'object' ? workOrId : undefined);
    }

    function open(page, trigger, source) {
      if (!view.showing || samePage(stack.at(-1)?.page, page)) return;
      const existing = stack.find(entry => samePage(entry.page, page));
      if (existing && existing.level < level()) { history.go(existing.level - level()); return; }
      const key = crypto.randomUUID();
      const authorPanel = trigger?.closest('.pff-author-preview');
      const origin = {x:scrollX, y:scrollY, focus:authorPanel?.previousElementSibling || trigger};
      if (restoration === undefined) {
        restoration = history.scrollRestoration;
        history.scrollRestoration = 'manual';
      }
      const hash = page.kind === 'work' ? '#pff-work=' + page.id :
        '#pff-artist=' + page.id + (page.tab === 'all' ? '' : '/' + page.tab);
      history.pushState({...history.state, pffWorkEntry:key, pffWorkRestoration:restoration,
        pffWorkDepth:(Number(history.state?.pffWorkDepth) || 0) + 1}, '', hash);
      show(page, key, origin, source);
    }

    function railState(card) {
      const rail = card?.querySelector('.pff-rail');
      return rail && {rail, left:rail.scrollLeft, free:rail.classList.contains('pff-mouse-scroll')};
    }
    function restoreRail(state) {
      if (!state) return;
      state.rail.classList.toggle('pff-mouse-scroll', state.free);
      state.rail.scrollTo({left:state.left, behavior:'instant'});
    }

    function show(page, key, origin, source) {
      const {id} = page;
      const isArtist = page.kind === 'artist';
      const base = key === 'artist-root';
      if (!base && restoration === undefined) {
        restoration = history.state?.pffWorkRestoration === 'auto' ? 'auto' : history.scrollRestoration;
        history.scrollRestoration = 'manual';
      }
      const previous = stack.at(-1);
      const fromCard = origin.focus?.closest?.('.pff-stream > .pff-card');
      const originWork = view.workByCard.get(fromCard);
      const record = !isArtist && (originWork?.id === id ? {work:originWork, card:fromCard} : view.artworks.get(id));
      const original = railState(record?.card);
      view.syncHeaderVisibility?.();
      if (previous) {
        if (previous.page.kind === 'work') previous.rail = railState(previous.pane);
        previous.pane.hidden = true;
      }
      app.authorPreview.dismiss();
      const pane = document.createElement('section');
      pane.className = isArtist ? 'pff-artist-view' : 'pff-thread-view';
      if (isArtist && view.route.kind === 'artist' && view.route.id === id) pane.setAttribute('data-pff-host-artist', '');
      const heading = document.createElement('header');
      heading.className = 'pff-thread-heading';
      const goBack = document.createElement('button');
      goBack.type = 'button';
      goBack.title = t('back');
      goBack.setAttribute('aria-label', t('back'));
      goBack.append(app.actions.icon('previous'));
      goBack.addEventListener('click', back);
      const title = document.createElement('h2');
      title.textContent = isArtist ? t('artistHome') : t('artworkDetails');
      heading.append(goBack, title);
      if (view.route.kind === 'artist') heading.append(view.settingsButton());
      const main = document.createElement('div');
      const extra = document.createElement('div');
      pane.setAttribute('aria-label', title.textContent);
      pane.append(heading, main);
      if (!isArtist) pane.append(extra);
      const entry = {page, key, level:level(), pane, origin, abort:new AbortController(), original};
      stack.push(entry);
      view.shell.append(pane);
      view.shell.classList.add('pff-reading');
      const signal = entry.abort.signal;

      async function load() {
        main.textContent = '';
        const status = document.createElement('p');
        status.className = 'pff-thread-status';
        status.setAttribute('role','status');
        try {
          let work = record?.work;
          if (!work) {
            status.textContent = t('loadingWorks');
            main.append(status);
            work = await app.api.work(id, signal, source);
          }
          if (signal.aborted) return;
          if (!work || work.masked || work.unavailable) throw Error(t('artworkRestricted'));
          let card;
          if (record) {
            card = record.card;
            entry.marker = document.createComment('pff-work');
            card.before(entry.marker);
            entry.card = card;
          } else card = makeDetailCard(work, signal);
          main.replaceChildren(card);
          restoreRail(entry.original);
          if (work.type === 2) app.threadAnimation.bind(card, work, signal);
          app.thread.mount(extra, work, signal, {openWork});
        } catch (error) {
          if (signal.aborted) return;
          status.textContent = error?.message || t('artworkLoadFailed');
          main.replaceChildren(status);
          if (!record?.work.masked && !record?.work.unavailable) {
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'pff-thread-linkbtn';
            retry.textContent = t('retry');
            retry.addEventListener('click', load, {once:true});
            main.append(retry);
          }
          const originalLink = document.createElement('a');
          originalLink.className = 'pff-thread-linkbtn';
          originalLink.href = '/artworks/' + id;
          originalLink.setAttribute('data-pff-native', '');
          originalLink.textContent = t('viewOnPixiv');
          main.append(originalLink);
        }
      }
      if (isArtist) app.artistPage.mount(main, {id, tab:page.tab, signal, makeCard:makeDetailCard});
      else load();
      if (!base) {
        pane.scrollIntoView({block:'start', behavior:'instant'});
        goBack.focus({preventScroll:true});
      }
    }

    function leave() {
      const entry = stack.pop();
      entry.abort.abort();
      if (entry.marker?.isConnected) entry.marker.replaceWith(entry.card);
      entry.pane.remove();
      return entry;
    }

    function sync() {
      if (!view.showing || view.signal.aborted) return;
      const hashed = hashRoute();
      const page = hashed || (view.route.kind === 'artist' ? view.route : null);
      const key = hashed ? (history.state?.pffWorkEntry || location.hash) : page ? 'artist-root' : null;
      if ((!page && !stack.length) || stack.at(-1)?.key === key) return;
      view.syncHeaderVisibility?.();
      app.authorPreview.dismiss();
      const viewer = document.querySelector('dialog.pff-viewer[open]');
      if (viewer) viewer.close();
      if (page && !stack.some(entry => entry.key === key)) {
        let origin = {x:scrollX, y:scrollY, focus:document.activeElement};
        // A reload can discard a parent pane while its browser entry survives.
        while (stack.length && stack.at(-1).level >= level()) origin = leave().origin;
        show(page, key, origin);
        if (key === 'artist-root' && restoration !== undefined) {
          history.scrollRestoration = restoration;
          restoration = undefined;
        }
        return;
      }
      let last;
      while (stack.length && stack.at(-1).key !== key) last = leave();
      const current = stack.at(-1);
      if (current) current.pane.hidden = false;
      view.shell.classList.toggle('pff-reading', Boolean(current));
      if (last?.card?.closest('.pff-stream')) view.widths.get(last.card.querySelector('.pff-caption'))?.();
      restoreRail(last?.original);
      restoreRail(current?.rail);
      if (last) {
        window.scrollTo({left:last.origin.x, top:last.origin.y, behavior:'instant'});
        if (last.origin.focus?.isConnected) last.origin.focus.focus({preventScroll:true});
      }
      if ((!current || current.key === 'artist-root') && restoration !== undefined) {
        history.scrollRestoration = restoration;
        restoration = undefined;
      }
    }

    function openNativeLink(event) {
      if (!view.showing || !event.isTrusted || event.defaultPrevented || event.button > 1) return;
      const link = event.target.closest?.('a[href]:not([download])');
      if (!link) return;
      const url = new URL(link.href);
      if (url.origin !== location.origin) return;
      const marked = link.hasAttribute('data-pff-native');
      const inShell = view.shell.contains(link);
      const hostNavigation = link.matches('[data-pff-filter-link]') || link.closest('[data-pff-feed-global-header], [data-pff-profile-header]');
      if (!inShell && !hostNavigation) return;
      if (!marked && (app.routes.active(url) || (inShell && link.target !== '_blank' && destination(url)))) return;
      event.preventDefault();
      event.stopPropagation();
      openNative(url);
    }
    document.addEventListener('click', openNativeLink, {...options, capture:true});
    document.addEventListener('auxclick', openNativeLink, {...options, capture:true});

    view.shell.addEventListener('click', event => {
      if (!view.showing || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const selection = getSelection();
      if (event.detail && selection && !selection.isCollapsed && selection.containsNode(target, true)) return;
      const link = target.closest('a[href]');
      if (link) {
        if (link.hasAttribute('data-pff-native') || link.hasAttribute('download') ||
            (link.target && link.target.toLowerCase() !== '_self')) return;
        const page = destination(new URL(link.href));
        if (!page) return;
        event.preventDefault();
        open(page, link);
        return;
      }
      const card = target.closest('.pff-stream > .pff-card');
      if (!card || target.closest('button,summary,input,textarea,select,[contenteditable="true"],.pff-author-preview,.pff-actions-panel')) return;
      if (target.matches('.pff-rail') && event.offsetY >= target.clientHeight) return;
      openWork(card.dataset.workId, card.querySelector('.pff-title a, .pff-mask'));
    }, options);
    window.addEventListener('popstate', () => { if (location.pathname + location.search === view.route.key) sync(); }, options);
    window.addEventListener('hashchange', () => { if (location.pathname + location.search === view.route.key) sync(); }, options);
    app.openFollowDestination = (url, origin) => {
      if (!view.showing || view.signal.aborted) return false;
      const page = destination(url);
      if (page) open(page, origin);
      else openNative(url);
      return true;
    };
    view.signal.addEventListener('abort', () => {
      app.nativeFollow.dismiss();
      delete app.openFollowDestination;
      while (stack.length) leave();
      if (restoration !== undefined) history.scrollRestoration = restoration;
    }, {once:true});
    return {sync, openNative};
  }
  app.workNavigation = {bind};
})();
