(() => {
  'use strict';
  const {t, locale} = globalThis.PFFI18n;

  const PFF = window.PFF;
  const viewPreference = 'pffFeedMode';
  const routePattern = PFF.routes.feedPath;
  const standalone = matchMedia('(display-mode: standalone)');
  let active;
  let scheduled = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, className, run) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }

  function route() {
    const url = new URL(location.href);
    const key = url.pathname + url.search;
    const artist = PFF.routes.artist(url);
    if (artist) return artist.flow ? {...artist, key} : null;
    if (!PFF.routes.feed(url)) return null;
    const match = routePattern.exec(url.pathname);
    const page = Number(url.searchParams.get('p'));
    return {
      key,
      page: Number.isSafeInteger(page) && page > 0 ? page : 1,
      mode: match[1] || url.searchParams.get('mode') === 'r18' ? 'r18' : 'all'
    };
  }

  // Match artwork IDs before replacing a list. Pixiv also renders artwork links in
  // unrelated recommendations and navigation; a page-wide wrapper is unsafe.
  function findGrid(ids) {
    const scope = document.querySelector('main, [role="main"]') || document.body;
    const candidates = new Map();
    let loneCard;
    for (const link of scope.querySelectorAll('a[href*="/artworks/"]')) {
      if (link.closest('.pff-shell, header, nav, aside, footer, dialog')) continue;
      const id = /\/artworks\/(\d+)(?:\/|$)/.exec(link.pathname)?.[1];
      if (!id || (ids && !ids.has(id))) continue;
      if (ids?.size === 1) loneCard ??= link.closest('figure, li, [role="listitem"], [data-ga4-label="thumbnail"]');
      let child = link;
      for (let depth = 0; depth < 12; depth++) {
        const parent = child.parentElement;
        if (!parent || parent === scope || /^(BODY|MAIN)$/.test(parent.tagName)) break;
        let branches = candidates.get(parent);
        if (!branches) candidates.set(parent, branches = new Map());
        let artworks = branches.get(child);
        if (!artworks) branches.set(child, artworks = new Set());
        artworks.add(id);
        child = parent;
      }
    }
    let best = null;
    let bestScore = 0;
    for (const [node, branches] of candidates) {
      const semanticList = node.matches('ul, ol, [role="list"]');
      if (branches.size < 2 && !semanticList) continue;
      const unique = new Set();
      for (const idsInBranch of branches.values()) {
        for (const id of idsInBranch) unique.add(id);
      }
      if (!semanticList && unique.size < 2) continue;
      // Some layouts wrap each row separately. Only accept a larger wrapper
      // when every direct child is a matching artwork row.
      const grouped = Array.from(branches.values()).some(group => group.size > 1);
      if (grouped && (branches.size === 1 || branches.size !== node.children.length)) continue;
      if (node.querySelector('h1, h2, nav, header, main, form, [role="navigation"]')) continue;
      const score = unique.size + (semanticList ? 0.5 : 0);
      if (score > bestScore) { best = node; bestScore = score; }
    }
    return best || loneCard;
  }

  function artworkLink(work) {
    return '/artworks/' + encodeURIComponent(work.id);
  }

  function enablePreviewZoom(dialog, image, page, label) {
    const events = new AbortController();
    const options = {signal: events.signal};
    let drag;
    let dragged = false;
    const atOriginal = () => dialog.classList.contains('pff-original');
    const pixelWidth = () => image.naturalWidth || page.width;
    const pixelHeight = () => image.naturalHeight || page.height;

    function updateControl() {
      if (!dialog.open) return;
      if (atOriginal() && pixelWidth() <= dialog.clientWidth && pixelHeight() <= dialog.clientHeight) {
        dialog.classList.remove('pff-original');
      }
      const rect = image.getBoundingClientRect();
      const canZoom = atOriginal() || pixelWidth() > rect.width + 0.5 || pixelHeight() > rect.height + 0.5;
      image.classList.toggle('pff-can-zoom', canZoom);
      if (canZoom) {
        image.tabIndex = 0;
        image.setAttribute('role', 'button');
        image.setAttribute('aria-pressed', String(atOriginal()));
        image.title = atOriginal() ? t('fitImage') : t('actualImageSize');
        image.setAttribute('aria-label', label + '，' + image.title);
      } else {
        if (document.activeElement === image) dialog.focus({preventScroll:true});
        for (const name of ['tabindex', 'role', 'aria-pressed', 'aria-label', 'title']) image.removeAttribute(name);
      }
    }

    function toggle(x, y) {
      const fit = image.getBoundingClientRect();
      if (atOriginal()) {
        dialog.classList.remove('pff-original');
        dialog.scrollTo(0, 0);
      } else {
        if (pixelWidth() <= fit.width + 0.5 && pixelHeight() <= fit.height + 0.5) return;
        x ??= fit.left + fit.width / 2;
        y ??= fit.top + fit.height / 2;
        const imageX = (x - fit.left) / fit.width * pixelWidth();
        const imageY = (y - fit.top) / fit.height * pixelHeight();
        dialog.classList.add('pff-original');
        const frame = dialog.getBoundingClientRect();
        // Keep the detail under the pointer when moving from fit to 1:1.
        dialog.scrollTo(imageX - (x - frame.left), imageY - (y - frame.top));
      }
      updateControl();
    }
    image.draggable = false;
    image.addEventListener('click', event => {
      if (!dragged) toggle(event.detail ? event.clientX : undefined, event.detail ? event.clientY : undefined);
      dragged = false;
    }, options);
    dialog.addEventListener('keydown', event => {
      if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        toggle();
      }
    }, options);
    image.addEventListener('pointerdown', event => {
      dragged = false;
      if (!atOriginal() || event.pointerType !== 'mouse' || event.button !== 0) return;
      image.setPointerCapture(event.pointerId);
      drag = {id: event.pointerId, x: event.clientX, y: event.clientY, left: dialog.scrollLeft, top: dialog.scrollTop};
    }, options);
    image.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      dragged = true;
      dialog.classList.add('pff-panning');
      dialog.scrollTo(drag.left - dx, drag.top - dy);
    }, options);
    image.addEventListener('lostpointercapture', () => {
      drag = undefined;
      dialog.classList.remove('pff-panning');
    }, options);
    const resize = new ResizeObserver(updateControl);
    resize.observe(dialog);
    updateControl();
    function dispose() {
      events.abort();
      resize.disconnect();
      dialog.classList.remove('pff-original', 'pff-panning');
      dialog.scrollTo(0, 0);
    }
    return {refresh: updateControl, dispose};
  }

  function openReader(pages, start, work, anchor, signal) {
    const dialog = el('dialog', 'pff-viewer');
    dialog.setAttribute('aria-label', work.title || t('artworkPreview'));
    const retry = button(t('retryOriginalImage'), 'pff-preview-retry', () => show(index));
    let photo;
    let zoom;
    let index = start;
    async function show(i) {
      if (i < 0 || i >= pages.length) return;
      zoom?.dispose();
      index = i;
      retry.hidden = true;
      dialog.setAttribute('aria-busy', 'true');
      const page = pages[i];
      const label = t('artworkPageLabel', work.title || t('artwork'), i + 1);
      const frame = el('div', 'pff-preview-frame pff-awaiting-original');
      frame.style.setProperty('--pff-page-width', page.width + 'px');
      frame.style.setProperty('--pff-page-ratio', String(page.width / page.height));
      const progress = el('div', 'pff-preview-progress');
      progress.setAttribute('role', 'progressbar');
      progress.setAttribute('aria-label', t('loadingOriginalImage'));
      const image = el('img', 'pff-zoomphoto');
      image.referrerPolicy = 'origin';
      image.fetchPriority = 'high';
      image.alt = '';
      frame.append(image, progress);
      const previousPhoto = photo;
      photo = image;
      previousPhoto?.removeAttribute('src');
      dialog.replaceChildren(frame, retry);
      // A mouse click may have focused the previous image. Keep arrow keys
      // routed to the dialog when that focused element is replaced.
      dialog.focus({preventScroll:true});
      zoom = enablePreviewZoom(dialog, image, page, label);
      function failed() {
        if (image !== photo || !dialog.open) return;
        const hadFocus = document.activeElement === image;
        zoom?.dispose();
        zoom = undefined;
        frame.classList.add('pff-original-failed');
        progress.hidden = true;
        dialog.setAttribute('aria-busy', 'false');
        retry.hidden = false;
        if (hadFocus) retry.focus({preventScroll:true});
      }
      image.addEventListener('error', failed, {once:true});
      image.addEventListener('load', () => {
        if (image !== photo || !dialog.open) return;
        progress.hidden = true;
        frame.classList.remove('pff-awaiting-original');
        image.alt = label;
        dialog.setAttribute('aria-busy', 'false');
        zoom.refresh();
      }, {once:true});
      try {
        const original = page.original || (work.type === 2
          ? (await PFF.api.work(work.id, signal, work)).original
          : (await PFF.api.pages(work.id, signal))[i]?.original);
        if (image !== photo || !dialog.open) return;
        if (!original) throw Error(t('originalImageMissing'));
        image.src = original;
      } catch { failed(); }
    }
    dialog.addEventListener('keydown', event => {
      if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault();
        show(index + (event.key === 'ArrowRight' ? 1 : -1));
      }
    });
    let touchStart;
    dialog.addEventListener('touchstart', event => {
      touchStart = event.touches.length === 1 && photo?.parentElement?.contains(event.target) && !dialog.classList.contains('pff-original')
        ? event.touches[0] : null;
    }, {passive:true});
    dialog.addEventListener('touchcancel', () => { touchStart = null; });
    dialog.addEventListener('touchend', event => {
      if (!touchStart) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - touchStart.clientX;
      const dy = end.clientY - touchStart.clientY;
      touchStart = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) show(index + (dx < 0 ? 1 : -1));
    }, {passive:true});
    const close = () => dialog.close();
    dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
    signal.addEventListener('abort', close, {once:true});
    dialog.addEventListener('close', () => {
      signal.removeEventListener('abort', close);
      zoom?.dispose();
      photo?.removeAttribute('src');
      dialog.remove();
      // Chrome restores focus when close() runs. Its later close event can arrive
      // after the user has already moved to a download button or another image.
      if (anchor.isConnected && (!document.activeElement || document.activeElement === document.body)) {
        anchor.focus({preventScroll:true});
      }
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    show(start);
  }

  function makeCard(view, work) {
    const card = el('article', 'pff-card');
    view.workByCard.set(card, work);
    card.dataset.workId = work.id;
    if (work.masked) {
      const link = el('a', 'pff-mask', t('maskedByPixiv'));
      link.href = artworkLink(work);
      link.setAttribute('data-pff-native', '');
      card.append(link);
      return card;
    }
    const header = el('header', 'pff-byline');
    const author = el('a', 'pff-author');
    author.href = PFF.routes.artistFlowHref('/users/' + encodeURIComponent(work.userId));
    const authorName = work.artist || t('viewArtist');
    const avatar = el('span', 'pff-avatar', [...(work.artist || t('artist'))][0]);
    avatar.setAttribute('aria-hidden', 'true');
    if (work.avatar) {
      const image = el('img');
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('error', () => image.remove(), {once:true});
      image.src = work.avatar;
      avatar.append(image);
    }
    const followStatus = el('span', 'pff-follow-error');
    followStatus.setAttribute('role', 'status');
    author.append(avatar, el('span', 'pff-author-name', authorName));
    PFF.authorPreview?.bind(author, work, view.signal, followStatus);
    header.append(author);
    if (work.date) {
      const date = new Date(work.date);
      if (Number.isFinite(date.getTime())) {
        const time = el('time', 'pff-date', date.toLocaleDateString(locale, {
          year:date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
          month:'short', day:'numeric'
        }));
        time.dateTime = date.toISOString();
        time.title = date.toLocaleString(locale, {hour12:false});
        time.setAttribute('aria-label', time.title);
        header.append(time);
      }
    }
    const actions = el('div', 'pff-actionbar');
    const controls = PFF.actions.mount(actions, work);
    const caption = PFF.caption.mount(work, view.signal, controls.setStats);
    caption.element.prepend(followStatus);
    card.append(header, caption.element);
    const media = el('div', 'pff-media');
    const rail = el('div', 'pff-rail');
    rail.tabIndex = 0;
    rail.setAttribute('aria-label', t('artworkMedia'));
    const count = Math.max(1, Number(work.count) || 1);
    rail.classList.toggle('pff-single', count === 1);
    const counter = el('span', 'pff-counter', '1 / ' + count);
    const previous = button('', 'pff-prev', () => move(-1));
    const next = button('', 'pff-next', () => move(1));
    previous.append(PFF.actions.icon('previous'));
    next.append(PFF.actions.icon('next'));
    previous.setAttribute('aria-label', t('previousImage'));
    next.setAttribute('aria-label', t('nextImage'));
    previous.hidden = true;
    next.hidden = true;
    counter.hidden = count === 1;
    media.append(rail, counter, previous, next);
    const body = el('div', 'pff-card-body');
    body.append(media, actions);
    card.append(body);

    let pages;
    let items = [];
    let stops;
    let requestedStop;
    let drag;
    let glideFrame = 0;
    let suppressClick = false;
    let busy = false;
    let nearby = false;
    let error;
    let frame = 0;

    function pageStops() {
      if (stops) return stops;
      const end = Math.max(0, rail.scrollWidth - rail.clientWidth);
      stops = [0];
      for (const {slot} of items) {
        const left = Math.min(slot.offsetLeft, end);
        if (left > stops[stops.length - 1] + 1) stops.push(left);
        if (left === end) break;
      }
      return stops;
    }
    function updateArrows() {
      const positions = pageStops();
      const left = positions[requestedStop] ?? rail.scrollLeft;
      const atStart = left <= 1, atEnd = left >= positions.at(-1) - 1;
      if ((atStart && document.activeElement === previous) || (atEnd && document.activeElement === next)) rail.focus({preventScroll:true});
      previous.hidden = atStart;
      next.hidden = atEnd;
    }
    function layout() {
      frame = 0;
      if (!nearby || !pages || rail.clientWidth === 0) return;
      const left = rail.scrollLeft;
      const right = left + rail.clientWidth;
      let first = items.findIndex(item => item.slot.offsetLeft + item.slot.offsetWidth > left + 2);
      if (first === -1) first = 0;
      let last = first;
      while (last + 1 < items.length && items[last + 1].slot.offsetLeft < right - 2) last++;
      for (let i = Math.max(0, first - 1); i <= Math.min(items.length - 1, last + 1); i++) {
        if (!items[i].photo.hasAttribute('src')) items[i].photo.src = pages[i].preview;
      }
      counter.textContent = (first + 1) + (last > first ? '–' + (last + 1) : '') + ' / ' + items.length;
      if (requestedStop != null && Math.abs(left - pageStops()[requestedStop]) < 1) requestedStop = undefined;
      updateArrows();
    }
    function scheduleLayout() {
      if (!frame && nearby) frame = requestAnimationFrame(layout);
    }
    function move(direction, pageControl) {
      if (!items.length) return;
      stopGlide();
      const positions = pageStops();
      let index;
      if (pageControl) {
        const slot = pageControl.closest('.pff-slot');
        const adjacent = direction > 0 ? slot.nextElementSibling : slot.previousElementSibling;
        if (!adjacent) return;
        const selector = pageControl.matches('.pff-page-save') ? '.pff-page-save:enabled' : '.pff-zoom';
        const nextControl = adjacent.querySelector(selector) || rail;
        nextControl.focus({preventScroll:true});
        const left = Math.min(adjacent.offsetLeft, positions.at(-1));
        index = positions.findIndex(p => p >= left - 1);
      } else {
        const left = positions[requestedStop] ?? rail.scrollLeft;
        index = direction > 0 ? positions.findIndex(p => p > left + 1) : positions.findLastIndex(p => p < left - 1);
      }
      if (index < 0) index = direction > 0 ? positions.length - 1 : 0;
      requestedStop = index;
      rail.scrollTo({left: positions[requestedStop], behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
      updateArrows();
    }
    function makeSlot(page, index, pending = false) {
      const slot = el('div', 'pff-slot');
      const aspect = page.width > 0 && page.height > 0 ? page.width / page.height : 0.75;
      slot.style.setProperty('--pff-aspect', String(aspect));
      const zoom = button('', 'pff-zoom', () => {
        if (pages) openReader(pages, index, work, zoom, view.signal);
      });
      zoom.setAttribute('aria-label', t('zoomPage', index + 1));
      const photo = el('img', 'pff-photo');
      photo.alt = t('artworkPageLabel', work.title || t('artwork'), index + 1);
      photo.decoding = 'async';
      zoom.append(photo);
      slot.append(zoom);
      if (!pending) {
        photo.addEventListener('error', () => {
          if (slot.querySelector('.pff-media-retry')) return;
          const retry = button(t('retryImage'), 'pff-media-retry', () => {
            retry.remove();
            photo.src = page.preview;
          });
          slot.append(retry);
        });
      }
      if (!pending && work.type !== 2 && pages.length > 1) {
        slot.append(controls.pageButton(index));
      }
      return { slot, photo };
    }
    const placeholder = makeSlot(work, 0, true);
    placeholder.slot.classList.add('pff-placeholder');
    rail.append(placeholder.slot);
    async function prepare() {
      if (busy || pages || !nearby || error) return;
      busy = true;
      try {
        const pageList = work.type === 2 ? [work] : await PFF.api.pages(work.id, view.signal);
        if (view.signal.aborted) return;
        if (!pageList.length || pageList.some(page => !page.preview)) throw new Error(t('artworkImageDataIncomplete'));
        pages = pageList;
        items = pages.map((page, index) => makeSlot(page, index));
        stops = undefined;
        rail.classList.toggle('pff-single', items.length === 1);
        counter.hidden = items.length === 1;
        rail.replaceChildren(...items.map(item => item.slot));
        scheduleLayout();
      } catch (reason) {
        if (!view.signal.aborted) {
          error = button(t('retryImage'), 'pff-media-retry', () => {
            error.remove();
            error = null;
            prepare();
          });
          error.title = reason.message;
          media.append(error);
        }
      } finally {
        busy = false;
      }
    }
    function stopGlide() {
      cancelAnimationFrame(glideFrame);
      glideFrame = 0;
    }
    function glide(velocity) {
      if (Math.abs(velocity) < 0.16 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      // A constant deceleration starts at the measured release speed.
      const speed = Math.max(-4, Math.min(4, velocity));
      const duration = Math.min(520, Math.abs(speed) / 0.006);
      const distance = speed * duration / 2;
      const start = rail.scrollLeft, end = pageStops().at(-1);
      const released = performance.now();
      function advance(now) {
        const t = Math.max(0, Math.min(1, (now - released) / duration));
        const left = start + distance * t * (2 - t);
        rail.scrollLeft = Math.max(0, Math.min(end, left));
        glideFrame = t < 1 && left > 0 && left < end ? requestAnimationFrame(advance) : 0;
      }
      glideFrame = requestAnimationFrame(advance);
    }
    rail.addEventListener('scroll', scheduleLayout, { passive: true });
    rail.addEventListener('wheel', event => {
      stopGlide();
      if (!event.deltaX && !event.shiftKey) return;
      requestedStop = undefined;
      rail.classList.remove('pff-mouse-scroll');
    }, {passive:true});
    rail.addEventListener('dragstart', event => {
      if (event.target.closest('.pff-zoom')) event.preventDefault();
    });
    rail.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      const zoom = event.target.closest('.pff-zoom');
      const gutter = event.target === rail && event.offsetY >= rail.clientHeight;
      const handle = zoom || (!gutter && !event.target.closest('button, a[href]') && rail);
      suppressClick = Boolean(glideFrame && handle);
      stopGlide();
      if (event.pointerType !== 'mouse') {
        rail.classList.remove('pff-mouse-scroll');
        requestedStop = undefined;
        return;
      }
      if (!handle || pageStops().length <= 1) return;
      if (requestedStop != null) {
        rail.classList.add('pff-mouse-scroll');
        rail.scrollTo({left: rail.scrollLeft, behavior: 'instant'});
        requestedStop = undefined;
        scheduleLayout();
      }
      handle.setPointerCapture(event.pointerId);
      const left = rail.scrollLeft;
      drag = {id:event.pointerId, x:event.clientX, left, moved:false, samples:[{time:event.timeStamp, left}]};
    });
    function followPointer(event) {
      const distance = drag.x - event.clientX;
      if (!drag.moved && Math.abs(distance) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        rail.classList.add('pff-dragging', 'pff-mouse-scroll');
      }
      drag.x = event.clientX;
      drag.left = Math.max(0, Math.min(pageStops().at(-1), drag.left + distance));
      rail.scrollLeft = drag.left;
      // A pause drops older motion; reversing starts a new velocity estimate.
      const samples = drag.samples;
      while (samples.length && event.timeStamp - samples[0].time > 100) samples.shift();
      const last = samples.at(-1);
      if (last && (drag.left - last.left) * (last.left - samples[0].left) < 0) samples.splice(0, samples.length - 1);
      samples.push({time:event.timeStamp, left:drag.left});
    }
    rail.addEventListener('pointermove', event => {
      if (drag?.id === event.pointerId) followPointer(event);
    });
    function finishDrag(event) {
      if (drag?.id !== event.pointerId) return;
      const released = event.type === 'pointerup';
      if (released) followPointer(event);
      const {moved, samples} = drag;
      drag = undefined;
      if (!moved) return;
      suppressClick = true;
      rail.classList.remove('pff-dragging');
      const first = samples[0], last = samples.at(-1);
      if (released && nearby && last.time > first.time) glide((last.left - first.left) / (last.time - first.time));
    }
    rail.addEventListener('pointerup', finishDrag);
    rail.addEventListener('pointercancel', finishDrag);
    rail.addEventListener('lostpointercapture', finishDrag);
    rail.addEventListener('click', event => {
      if (suppressClick && event.detail > 0) {
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);
    media.addEventListener('keydown', event => {
      if (!event.altKey && !event.metaKey && !event.ctrlKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1, event.target.closest('.pff-zoom, .pff-page-save'));
      }
    });
    view.cards.set(card, visible => {
      nearby = visible;
      controls.observeHistory(visible);
      if (visible) { prepare(); caption.load(); caption.measure(); scheduleLayout(); }
      else stopGlide();
    });
    view.widths.set(rail, () => { stopGlide(); stops = requestedStop = undefined; scheduleLayout(); });
    view.widths.set(caption.element, caption.measure);
    view.near.observe(card);
    view.resize.observe(rail);
    view.resize.observe(caption.element);
    view.disposers.push(() => {
      view.near.unobserve(card);
      view.resize.unobserve(rail);
      view.resize.unobserve(caption.element);
      stopGlide();
      cancelAnimationFrame(frame);
      controls.dispose();
    });
    return card;
  }

  // Only use links to Pixiv's following sections to identify native filter rows.
  // Keeping the native controls in place also keeps React events and account-specific filters.
  const followingSection = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:(?:bookmark_new_illust(?:_r18)?|mypixiv_new_illust)\.php|novel\/(?:bookmark_new(?:_r18)?|mypixiv_new)\.php|following\/(?:watchlist\/(?:manga|novels)|collections))\/?$/i;
  function nativeGlobalHeader(target, filterRows) {
    const rows = [...filterRows];
    const precedesFeed = node => node && !node.contains(target) &&
      (node.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      !rows.some(row => node.contains(row));
    const known = [...document.querySelectorAll('#js-mount-point-header, ._global-header, #root > header')]
      .find(node => node.childElementCount && precedesFeed(node));
    if (known) return known;

    const logo = document.querySelector('[class~="group/logo"], [data-ga4-label="page_root"]:not([data-ga4-entity-id])');
    const landmark = logo?.closest('header, [role="banner"]');
    if (precedesFeed(landmark)) return landmark;

    const search = '[role="search"], input:not([type="hidden"])';
    for (let wrapper = logo?.parentElement; precedesFeed(wrapper); wrapper = wrapper.parentElement) {
      if (wrapper.querySelector(search)) return wrapper;
    }

    return [...document.querySelectorAll('header, [role="banner"]')].find(header =>
      precedesFeed(header) && !header.closest('main, [role="main"], .pff-shell') &&
      header.querySelector('a[href="/"], a[href="https://www.pixiv.net/"], [role="search"], input[type="search"], input[name="word"]'));
  }

  function nativeFilterRows(target, mark, currentMode) {
    const scope = target.closest('main, [role="main"]') || document.body;
    const rows = new Set();
    const groups = new Map();
    function markControl(control) {
      mark(control, 'data-pff-filter-link');
      for (let parent = control; parent.childElementCount === 1;) {
        const label = parent.firstElementChild;
        if (!label.matches('span:not([aria-hidden="true"]), div') || label.querySelector('svg, button, a, input')) break;
        mark(label, 'data-pff-filter-label');
        parent = label;
      }
    }
    const candidates = scope.querySelectorAll('[role="tablist"], a[href*="bookmark_new"], a[href*="mypixiv_new"], a[href*="/following/"]');
    for (const item of candidates) {
      if (item.closest('.pff-shell, aside, footer, dialog, [data-pff-obscured]')) continue;
      if (item.closest('header') && !item.closest('main,[role="main"]')) continue;
      if (!(item.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      let row = item;
      if (item.matches('a')) {
        if (item.origin !== location.origin || new URL(item.href).searchParams.has('p')) continue;
        if (!followingSection.test(item.pathname)) continue;
        row = item.parentElement;
      }
      if (!row || row.contains(target)) continue;
      while (row.parentElement !== scope && !row.parentElement.contains(target) &&
             !row.parentElement.querySelector('header, main, aside, article, form, figure, a[href*="/artworks/"]')) {
        row = row.parentElement;
      }
      if (row.querySelectorAll('a[href],button,[role="tab"]').length < 2) continue;
      rows.add(row);
      if (!item.matches('a')) continue;
      markControl(item);
      let group = item.parentElement;
      while (group !== row && group.querySelectorAll('a[href],button,[role="tab"]').length < 2) group = group.parentElement;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(item);
      for (let wrapper = group; wrapper !== row; wrapper = wrapper.parentElement) mark(wrapper, 'data-pff-filter-inner');
    }
    const current = new URL(location.href);
    for (const [group, links] of groups) {
      mark(group, 'data-pff-filter-group');
      const primary = links.some(a => /\/following\/watchlist\/|\/mypixiv_new_illust\.php/i.test(a.pathname));
      if (primary) mark(group, 'data-pff-filter-primary');
      const official = group.querySelector('[aria-current]:not([aria-current="false"]), [aria-selected="true"], [aria-pressed="true"]');
      if (official) {
        const control = official.closest('a[href],button,[role="tab"]') || official.querySelector('a[href],button,[role="tab"]');
        if (control && group.contains(control)) {
          markControl(control);
          mark(control, 'data-pff-filter-current');
        }
        continue;
      }
      const choices = links.map(a => ({a, url:new URL(a.href)}));
      const isRestricted = url => /_r18\.php\/?$/i.test(url.pathname) || url.searchParams.get('mode') === 'r18';
      const ratingFilter = choices.some(({url}) => isRestricted(url));
      const selected = choices.filter(({url}) => routePattern.test(url.pathname) &&
        (!ratingFilter || isRestricted(url) === (currentMode === 'r18')) &&
        [...url.searchParams].every(([key, value]) => key === 'mode' || key === 'lang' || current.searchParams.get(key) === value));
      if (selected.length === 1) mark(selected[0].a, 'data-pff-filter-current');
    }
    return rows;
  }

  // All three surfaces use the same artwork component, observers and download controls.
  class TimelineView {
    constructor(pageRoute) {
      this.route = pageRoute;
      this.abort = new AbortController();
      this.signal = this.abort.signal;
      this.shell = el('div', 'pff-shell');
      this.cards = new WeakMap();
      this.workByCard = new WeakMap();
      this.widths = new WeakMap();
      this.artworks = new Map();
      this.disposers = [];
      this.near = new IntersectionObserver(entries => {
        for (const entry of entries) this.cards.get(entry.target)?.(entry.isIntersecting);
      }, {rootMargin:'350px 0px'});
      this.resize = new ResizeObserver(entries => {
        for (const entry of entries) this.widths.get(entry.target)?.();
      });
      this.navigation = PFF.workNavigation.bind(this, (work, signal) => {
        const disposers = [];
        const {cards, widths, near, resize, workByCard} = this;
        const card = makeCard({cards, widths, near, resize, workByCard, disposers, signal}, work);
        signal.addEventListener('abort', () => { for (const dispose of disposers) dispose(); }, {once:true});
        return card;
      });
      this.toolStatus = el('span', 'pff-notice');
      this.toolStatus.setAttribute('role', 'status');
    }

    settingsButton() {
      const settings = button('', 'pff-tool pff-settings', event => {
        if (event.isTrusted) this.openPanel('openSettings');
      });
      settings.title = t('downloadSettings');
      settings.setAttribute('aria-label', t('downloadSettings'));
      settings.setAttribute('aria-haspopup', 'dialog');
      settings.append(PFF.actions.icon('settings'));
      return settings;
    }

    async openPanel(name) {
      this.toolStatus.textContent = '';
      try {
        await PFF.upstream[name]();
        return {ok:true};
      } catch (error) {
        const message = error?.message || t('openWindowFailed');
        if (!this.signal.aborted) this.toolStatus.textContent = message;
        return {ok:false, error:message};
      }
    }

    dispose() {
      this.abort.abort();
      this.near.disconnect();
      this.resize.disconnect();
      for (const dispose of this.disposers) dispose();
      document.querySelector('dialog.pff-viewer[open]')?.close();
      this.shell.remove();
    }
  }

  class FeedView extends TimelineView {
    constructor(pageRoute, preference) {
      super(pageRoute);
      this.preference = preference;
      this.page = pageRoute.page;
      this.repeatedPage = false;
      this.cardPositions = new WeakMap();
      this.positionFrame = 0;
      this.firstIds = null;
      this.hiddenNative = new Set();
      this.pageMarks = new Map();
      this.columns = [];
      this.columnObserver = new ResizeObserver(() => this.centerColumns());
      this.shell.classList.add('pff-docked');
      this.bar = el('div', 'pff-switch');
      this.flow = button(t('feedLayout'), '', () => this.select('flow'));
      this.grid = button(t('gridLayout'), '', event => {
        if (this.showing) {
          if (event.isTrusted) this.navigation.openNative(new URL(this.route.key, location.origin));
        } else this.select('grid');
      });
      this.bar.setAttribute('role', 'group');
      this.bar.setAttribute('aria-label', t('artworkLayout'));
      this.tools = el('div', 'pff-toolbar');
      const batch = button(t('batchDownload'), 'pff-tool', event => {
        if (event.isTrusted) this.openPanel('openBatch');
      });
      batch.setAttribute('aria-haspopup', 'dialog');
      const home = el('a', 'pff-tool pff-home-link', t('pixivHome'));
      home.href = '/';
      home.setAttribute('data-pff-native', '');
      home.target = '_blank';
      home.rel = 'noopener';
      this.tools.append(this.toolStatus, this.bar, this.pagePicker(), home, batch, this.settingsButton());
      this.notice = el('span', 'pff-notice');
      this.notice.setAttribute('role', 'status');
      this.bar.append(this.flow, this.grid);
      this.stream = el('div', 'pff-stream');
      this.footer = el('div', 'pff-end');
      this.footer.setAttribute('role', 'status');
      this.position = el('div', 'pff-feed-position');
      this.position.hidden = true;
      this.shell.append(this.tools, this.notice, this.stream, this.footer);
      document.body.append(this.shell, this.position);
      const updatePosition = () => this.schedulePosition();
      window.addEventListener('scroll', updatePosition, {passive:true, signal:this.signal});
      window.addEventListener('resize', updatePosition, {signal:this.signal});
      this.widths.set(this.stream, updatePosition);
      this.resize.observe(this.stream);
      this.bottom = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting) && this.showing && !this.failed && !this.pausedForOverlap) this.load();
      }, { rootMargin: '650px 0px' });
      this.bottom.observe(this.footer);
      this.setButtons();
      this.syncDom();
      if (this.preference === 'flow') this.load();
    }

    schedulePosition() {
      if (this.positionFrame) return;
      this.positionFrame = requestAnimationFrame(() => {
        this.positionFrame = 0;
        const cards = this.stream.children;
        if (!this.showing || !cards.length || this.shell.classList.contains('pff-reading')) {
          this.position.hidden = true;
          return;
        }
        const viewport = document.scrollingElement;
        const atEnd = this.ended && viewport.scrollTop > 0 && viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 1;
        let first = 0, last = cards.length - 1;
        if (atEnd) first = last;
        // Find the first work still visible at the top of the window.
        while (first < last) {
          const middle = Math.floor((first + last) / 2);
          if (cards[middle].getBoundingClientRect().bottom > 1) last = middle;
          else first = middle + 1;
        }
        const {page, index, total} = this.cardPositions.get(cards[first]);
        const label = t('feedPosition', page, index, total);
        if (this.position.textContent !== label) this.position.textContent = label;
        const left = Math.ceil(this.shell.getBoundingClientRect().right) + 12;
        this.position.style.left = `${left}px`;
        this.position.hidden = false;
        this.position.hidden = left + this.position.offsetWidth + 8 > document.documentElement.clientWidth;
      });
    }

    pagePicker() {
      const form = el('form', 'pff-page-picker');
      form.hidden = this.preference !== 'flow';
      const label = el('label', '', t('startPage'));
      const field = el('input');
      field.type = 'number';
      field.min = '1';
      field.max = String(Number.MAX_SAFE_INTEGER);
      field.step = '1';
      field.required = true;
      field.value = String(this.route.page);
      label.append(field);
      const submit = el('button', '', t('jumpToPage'));
      submit.type = 'submit';
      form.append(label, submit);
      form.addEventListener('submit', event => {
        event.preventDefault();
        const page = field.valueAsNumber;
        if (!Number.isSafeInteger(page) || page < 1) return;
        const url = new URL(location.href);
        url.hash = '';
        if (page === 1) url.searchParams.delete('p');
        else url.searchParams.set('p', String(page));
        if (url.href === location.href) window.scrollTo({top:0,behavior:'instant'});
        else location.assign(url.href);
      }, {signal:this.signal});
      return form;
    }

    setButtons() {
      this.flow.setAttribute('aria-pressed', String(this.preference === 'flow' && !this.failedFirst));
      this.grid.setAttribute('aria-pressed', String(this.preference === 'grid' || !!this.failedFirst));
    }

    select(preference) {
      if (this.preference === preference && !this.failedFirst) return;
      chrome.storage.local.set({ [viewPreference]: preference }).catch(() => {});
      this.dispose();
      active = new FeedView(this.route, preference);
    }

    restoreNative() {
      for (const node of this.hiddenNative) node.removeAttribute('data-pff-obscured');
      this.hiddenNative.clear();
      this.clearPageLayout();
      this.showing = false;
    }

    clearPageLayout() {
      this.columnObserver.disconnect();
      for (const column of this.columns) column.style.removeProperty('--pff-column-offset');
      this.columns = [];
      for (const [node, names] of this.pageMarks) {
        for (const name of names) node.removeAttribute(name);
      }
      this.pageMarks.clear();
      this.shell.classList.remove('pff-timeline');
      this.layoutTarget = null;
    }

    centerColumns() {
      const center = document.documentElement.clientWidth / 2;
      const positions = this.columns.map(column => {
        const {left, width} = column.getBoundingClientRect();
        const current = parseFloat(column.style.getPropertyValue('--pff-column-offset')) || 0;
        return {column, current, offset: width ? current + center - left - width / 2 : 0};
      });
      for (const {column, current, offset} of positions) {
        if (Math.abs(offset) < 0.25) column.style.removeProperty('--pff-column-offset');
        else if (Math.abs(offset - current) >= 0.125) column.style.setProperty('--pff-column-offset', `${offset}px`);
      }
      this.schedulePosition();
    }

    alignPageLayout() {
      if (this.layoutTarget === this.target && !this.pageLayoutDirty) return;
      this.pageLayoutDirty = false;
      this.layoutTarget = this.target;
      const previous = this.pageMarks;
      this.pageMarks = new Map();
      const mark = (node, name) => {
        if (!this.pageMarks.has(node)) this.pageMarks.set(node, new Set());
        this.pageMarks.get(node).add(name);
        if (!node.hasAttribute(name)) node.setAttribute(name, '');
      };
      mark(document.documentElement, 'data-pff-page');
      this.shell.classList.add('pff-timeline');
      const rows = nativeFilterRows(this.target, mark, this.route.mode);
      const globalHeader = nativeGlobalHeader(this.target, rows);
      if (globalHeader) {
        mark(document.documentElement, 'data-pff-feed-compact-header');
        mark(globalHeader, 'data-pff-feed-global-header');
      }
      for (const row of rows) mark(row, 'data-pff-filter-row');
      const filterRows = [...rows];
      const filterColumns = filterRows.filter(row => !filterRows.some(other => other !== row && other.contains(row)));
      const columns = [this.shell, ...filterColumns];
      for (const column of columns) mark(column, 'data-pff-viewport-column');
      for (const column of this.columns) {
        if (!columns.includes(column)) column.style.removeProperty('--pff-column-offset');
      }
      this.columns = columns;
      this.columnObserver.disconnect();
      this.columnObserver.observe(document.documentElement);
      for (const parent of new Set(columns.map(column => column.parentElement))) this.columnObserver.observe(parent);
      // Remove the native grid's outer spacing up to the shared filter/list wrapper.
      // Stop before page chrome, global headers, or unrelated sidebar columns.
      for (let node = this.target.parentElement; node && node !== document.body; node = node.parentElement) {
        if (node.querySelector(':is(aside, header, [role="banner"]):not(.pff-shell *)')) break;
        mark(node, 'data-pff-page-spacing');
        if (node.matches('main,[role="main"]') || !rows.size || [...rows].every(row => node.contains(row))) break;
      }
      for (const [node, names] of previous) {
        for (const name of names) if (!this.pageMarks.get(node)?.has(name)) node.removeAttribute(name);
      }
      this.centerColumns();
    }

    hideNative(node) {
      node.setAttribute('data-pff-obscured', '');
      this.hiddenNative.add(node);
    }

    syncDom() {
      if (!this.target?.isConnected || this.needsMatch) {
        this.target = findGrid(this.firstIds);
        this.needsMatch = false;
      }
      if (!this.target) {
        this.restoreNative();
        this.shell.classList.add('pff-docked');
        if (this.shell.parentElement !== document.body) document.body.append(this.shell);
        if (this.firstIds?.size && !this.failedFirst && this.notice.textContent !== t('waitingForGrid')) {
          this.notice.textContent = t('waitingForGrid');
        }
        this.stream.hidden = this.footer.hidden = this.position.hidden = true;
        return;
      }
      this.shell.classList.remove('pff-docked');
      if (this.shell.nextElementSibling !== this.target) this.target.before(this.shell);
      this.showing = this.preference === 'flow' && this.firstIds !== null && !this.failedFirst;
      this.stream.hidden = this.footer.hidden = !this.showing;
      if (!this.showing) {
        this.position.hidden = true;
        this.clearPageLayout();
        return;
      }
      this.alignPageLayout();
      this.notice.textContent = '';
      if (!this.hiddenNative.has(this.target)) this.hideNative(this.target);
      this.navigation.sync();
      this.schedulePosition();
      const scope = this.target.closest('section,main,[role="main"]') || this.target.parentElement;
      for (const nav of scope.querySelectorAll('nav, [role="navigation"]')) {
        if (this.hiddenNative.has(nav)) continue;
        const links = Array.from(nav.querySelectorAll('a[href]'));
        if (links.length && links.every(a => a.pathname === location.pathname && new URL(a.href).searchParams.has('p'))) this.hideNative(nav);
      }
    }

    async load() {
      if (this.busy || this.ended || this.signal.aborted || this.preference !== 'flow') return;
      this.busy = true;
      this.failed = false;
      this.failedFirst = false;
      this.pausedForOverlap = false;
      const first = this.firstIds === null;
      const message = first ? this.notice : this.footer;
      message.textContent = t('loadingWorks');
      try {
        const { works, hasNext, ids } = await PFF.api.list(this.page, this.route.mode, this.signal);
        if (this.signal.aborted) return;
        // Construct each batch offline before advancing so a failed render can retry.
        const pageIds = new Set((ids || works.map(work => work.id)).map(String));
        const batch = new Map();
        for (const work of works) {
          const id = String(work.id);
          if (!work.unavailable && !this.artworks.has(id) && !batch.has(id)) batch.set(id, work);
        }
        const fragment = document.createDocumentFragment();
        const additions = [];
        for (const [id, work] of batch) {
          const card = makeCard(this, work);
          additions.push({id, work, card});
          this.cardPositions.set(card, {page:this.page,index:additions.length,total:batch.size});
          fragment.append(card);
        }
        this.stream.append(fragment);
        for (const {id, work, card} of additions) this.artworks.set(id, {work, card});
        if (first) {
          this.firstIds = pageIds;
          this.needsMatch = true;
        }
        this.page++;
        const duplicatePage = !batch.size && works.some(work => this.artworks.has(String(work.id)));
        this.ended = !hasNext;
        this.pausedForOverlap = hasNext && duplicatePage && this.repeatedPage;
        this.repeatedPage = duplicatePage;
        this.footer.textContent = this.ended ? (this.stream.childElementCount ? t('endOfFeed') : t('emptyFeed')) : '';
        if (this.pausedForOverlap) this.footer.append(button(t('continueLoading'), 'pff-retry', () => this.load()));
        this.syncDom();
        if (first && !this.firstIds.size) this.notice.textContent = this.route.page === 1 ? t('emptyFeed') :
          t('emptyFeedPage', this.route.page);
        if (!this.ended && !this.pausedForOverlap && this.showing) {
          // Reobserve after appending: an unusually short page can leave the
          // sentinel continuously intersecting, without another change event.
          this.bottom.unobserve(this.footer);
          this.bottom.observe(this.footer);
        }
      } catch (reason) {
        if (this.signal.aborted) return;
        this.failed = true;
        this.failedFirst = first;
        if (first) { this.restoreNative(); this.syncDom(); }
        const retry = button(t('retry'), 'pff-retry', () => this.load());
        message.replaceChildren(document.createTextNode((reason.message || t('loadFailed')) + ' '), retry);
      } finally {
        this.busy = false;
        this.setButtons();
      }
    }

    dispose() {
      cancelAnimationFrame(this.positionFrame);
      this.bottom.disconnect();
      this.restoreNative();
      this.position.remove();
      super.dispose();
    }
  }

  // The official profile and its works are sibling branches. Leave the first
  // branch mounted so Pixiv owns the real follow button and its recommendations.
  function nativeArtistLayout(scope, id, profileName) {
    const h1 = scope.querySelector('h1:not(.pff-shell *)');
    if (!h1) return null;
    const artistLink = path => new RegExp('^/(?:[a-z]{2}(?:-[a-z]{2})?/)?users/' + id + path + '/?$', 'i');
    const artistURL = artistLink('(?:/[^/]+)?');
    const worksURL = artistLink('/(?:artworks|illustrations|manga)');
    for (let header = h1.parentElement; header && header !== scope; header = header.parentElement) {
      let gallery = header.nextElementSibling;
      if (gallery?.classList.contains('pff-shell')) gallery = gallery.nextElementSibling;
      if (!gallery || gallery.matches('aside,footer,dialog,[role="dialog"]')) continue;
      const controls = header.querySelectorAll('button.gtm-profile-follow-button-follow,button[data-click-label="follow"],[role="button"][data-click-label="follow"]');
      const button = Array.from(controls).find(control => {
        if (control.closest('.pff-shell')) return false;
        const marker = control.closest('[data-ga4-label="follow_button"][data-ga4-entity-id]');
        const owners = [control.dataset.gtmUserId, control.dataset.ga4EntityId, marker?.dataset.ga4EntityId].filter(Boolean);
        return owners.length ? owners.every(owner => owner === id || owner === 'user/' + id) :
          control.classList.contains('gtm-profile-follow-button-follow') || controls.length === 1;
      });
      if (!button) continue;
      const tabs = Array.from(gallery.querySelectorAll('a[href*="/users/"]'));
      const ownWorkTab = tabs.some(a => a.origin === location.origin && worksURL.test(a.pathname));
      if (!ownWorkTab && !gallery.querySelector('a[href*="/artworks/"]')) continue;
      if (!button.dataset.gtmUserId && !button.dataset.ga4EntityId && !button.closest('[data-ga4-label="follow_button"][data-ga4-entity-id]') &&
          !ownWorkTab && h1.textContent.trim() !== profileName &&
          !Array.from(header.querySelectorAll('a[href*="/users/"]')).some(a => a.origin === location.origin && artistURL.test(a.pathname))) continue;
      return {header, gallery};
    }
    return null;
  }

  class ArtistView extends TimelineView {
    constructor(pageRoute) {
      super(pageRoute);
      this.shell.classList.add('pff-timeline', 'pff-direct-artist');
      this.shell.append(this.toolStatus);
      this.syncDom();
    }

    syncDom() {
      const scope = this.scope?.isConnected ? this.scope :
        document.querySelector('main:not(.pff-shell *), [role="main"]:not(.pff-shell *), .__top_side_menu_body');
      this.lastHash = location.hash;
      this.pageLayoutDirty = false;
      this.scope = scope;
      if (!scope) {
        this.clearNativeLayout();
        this.showing = false;
        document.documentElement.removeAttribute('data-pff-page');
        this.shell.remove();
        return;
      }
      const rootName = this.shell.querySelector('.pff-artist-view .pff-artist-name')?.textContent.trim();
      const layout = nativeArtistLayout(scope, this.route.id, rootName);
      const header = layout?.header;
      const target = header ? layout.gallery : scope;
      if (this.target !== target || this.header !== header) this.clearNativeLayout();
      this.target = target;
      this.header = header;
      if (this.shell.nextElementSibling !== target) target.before(this.shell);
      this.showing = true;
      header?.toggleAttribute('data-pff-profile-header', true);
      this.syncHeaderVisibility();
      target.toggleAttribute('data-pff-obscured', true);
      document.documentElement.toggleAttribute('data-pff-page', true);
      this.navigation.sync();
    }

    syncHeaderVisibility() {
      const hash = location.hash;
      const nestedArtist = /^#pff-artist=(\d+)(?:\/(?:illustrations|manga))?$/.exec(hash);
      const otherPane = /^#pff-work=\d+$/.test(hash) || Boolean(nestedArtist && nestedArtist[1] !== this.route.id);
      this.shell.classList.toggle('pff-native-profile-ready', Boolean(this.header) && !otherPane);
      this.header?.toggleAttribute('data-pff-obscured', otherPane);
    }

    clearNativeLayout() {
      this.target?.removeAttribute('data-pff-obscured');
      this.header?.removeAttribute('data-pff-obscured');
      this.header?.removeAttribute('data-pff-profile-header');
      this.shell.classList.remove('pff-native-profile-ready');
      this.header = this.target = null;
    }

    dispose() {
      this.clearNativeLayout();
      if (this.showing) document.documentElement.removeAttribute('data-pff-page');
      super.dispose();
    }
  }

  let lastKey;
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.type !== 'pffOpenSettings') return;
    if (!active || route()?.key !== active.route.key) {
      respond({ok: false, error: t('openSettingsOnFeed')});
      return;
    }
    active.openPanel('openSettings').then(respond);
    return true;
  });
  async function reconcile() {
    scheduled = false;
    const pageRoute = route();
    const key = pageRoute?.key || '';
    if (key !== lastKey) {
      active?.dispose();
      active = null;
      lastKey = key;
      if (!pageRoute) return;
      if (pageRoute.kind === 'artist') { active = new ArtistView(pageRoute); return; }
      const stored = await chrome.storage.local.get(viewPreference).catch(() => ({}));
      if (route()?.key !== key || active) return;
      const preference = !standalone.matches && stored[viewPreference] === 'grid' ? 'grid' : 'flow';
      active = new FeedView(pageRoute, preference);
    } else if (active && (active.pageLayoutDirty || (active instanceof ArtistView && active.lastHash !== location.hash) ||
        !active.target?.isConnected || !active.shell.isConnected || active.shell.nextElementSibling !== active.target)) {
      active.syncDom();
    }
  }
  function schedule() {
    if (!scheduled) { scheduled = true; requestAnimationFrame(reconcile); }
  }
  new MutationObserver(records => {
    if (active instanceof FeedView && active.showing && records.some(({target}) => target instanceof Element &&
        !target.closest('.pff-shell, .pff-feed-position, [data-pff-obscured], dialog, [role="dialog"]'))) active.pageLayoutDirty = true;
    if (active instanceof ArtistView &&
        (!active.header?.isConnected || records.some(({target}) => active.header.contains(target))) &&
        records.some(({target}) => target instanceof Element && ((!target.closest('.pff-shell') && active.scope?.contains(target)) ||
          (!active.header && target.closest('.pff-artist-identity'))))) active.pageLayoutDirty = true;
    if (active || route()) schedule();
  }).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('popstate', schedule);
  window.addEventListener('pageshow', schedule);
  window.navigation?.addEventListener('currententrychange', schedule);
  schedule();
})();
