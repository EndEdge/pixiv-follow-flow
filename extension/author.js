(() => {
  'use strict';
  const {t} = globalThis.PFFI18n;
  const app = globalThis.PFF ||= {};
  let results = new WeakMap();
  const relationships = new Map();
  function relationship(id, followed, hint = false) {
    let state = relationships.get(id);
    if (!state) {
      state = {followed:followed ?? hint, checked:typeof followed === 'boolean' ? Date.now() : 0,
        after:0, committed:false, busy:false, buttons:new Set()};
      relationships.set(id, state);
    }
    return state;
  }
  function expireProfiles() {
    results = new WeakMap();
    for (const state of relationships.values()) {
      state.after = Date.now();
      state.checked = 0;
      state.check?.abort();
    }
  }
  window.addEventListener('pageshow', event => { if (event.persisted) expireProfiles(); });
  document.addEventListener('click', event => {
    if (!event.isTrusted || !(event.target instanceof Element) || !app.routes.active(new URL(location.href))) return;
    const button = event.target.closest('button[data-click-label="follow"],button[data-ga4-label="follow_button"]');
    const id = button?.dataset.gtmUserId;
    const before = button?.dataset.variant;
    if (!/^\d+$/.test(id || '') || !['Default', 'Primary'].includes(before)) return;
    // Keep the preview in sync when Pixiv replaces its own profile control.
    if (before === 'Primary' && button.closest('[data-pff-profile-header]')) app.nativeFollow.watchHeaderSheet();
    const parent = button.parentElement;
    const changes = new MutationObserver(() => {
      const live = button.isConnected ? button : parent?.querySelector('button[data-gtm-user-id="' + id + '"]');
      if (!live || live.disabled || live.getAttribute('aria-busy') === 'true') return;
      const variant = live.dataset.variant;
      if (variant === before || !['Default', 'Primary'].includes(variant)) return;
      clearTimeout(timeout);
      changes.disconnect();
      commitRelationship(id, variant === 'Default');
    });
    changes.observe(parent, {subtree:true, childList:true, attributes:true, attributeFilter:['data-variant','disabled','aria-busy']});
    const timeout = setTimeout(() => changes.disconnect(), 30000);
  }, true);
  const hoverInput = matchMedia('(any-hover: hover)');
  let current;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    if (text) element.textContent = text;
    return element;
  }
  function link(className, href, label) {
    const a = node('a', className, label);
    a.href = href;
    return a;
  }

  function drawButton(button, state) {
    const label = state.busy ? (state.followed ? t('unfollowing') : t('followingInProgress')) : state.followed ? t('followed') : t('follow');
    button.firstElementChild.textContent = label;
    button.dataset.actionLabel = state.followed ? t('unfollow') : t('follow');
    button.setAttribute('aria-label', label);
    if (state.followed) button.setAttribute('aria-description', t('unfollowHint'));
    else button.removeAttribute('aria-description');
    button.setAttribute('aria-pressed', String(state.followed === true));
    button.setAttribute('aria-disabled', String(state.busy));
    button.setAttribute('aria-busy', String(state.busy));
    button.dataset.followed = String(state.followed === true);
  }
  function drawFollow(state) {
    for (const button of state.buttons) drawButton(button, state);
  }

  function recordRelationship(id, followed, checked = Date.now()) {
    const state = relationships.get(id);
    if (!state || state.busy || typeof followed !== 'boolean' || checked <= state.after || checked < state.checked) return;
    const changed = followed !== state.followed || !state.checked;
    state.followed = followed;
    state.checked = checked;
    if (changed) drawFollow(state);
  }

  function commitRelationship(id, followed) {
    if (typeof followed !== 'boolean') return;
    const state = relationship(id);
    state.check?.abort();
    state.followed = followed;
    state.checked = state.after = Date.now();
    state.committed = true;
    results = new WeakMap();
    if (!state.busy) drawFollow(state);
  }

  function followControl(id, signal, {followed, hint = false, feedback} = {}) {
    const state = relationship(id, followed, hint);
    if (!state.after && !state.checked && !state.busy && typeof followed === 'boolean') {
      recordRelationship(id, followed);
    }
    const wrap = node('span', 'pff-follow-control');
    const button = node('button', 'pff-follow-button');
    button.type = 'button';
    button.dataset.userId = id;
    button.append(node('span', 'pff-follow-label'));
    const status = node('span', 'pff-follow-error');
    status.setAttribute('role','status');
    wrap.append(button, status);
    state.buttons.add(button);
    drawButton(button, state);

    function release() {
      if (!state.buttons.size && !state.busy) {
        state.check?.abort();
        // Work metadata may be reused on back navigation. Preserve relationship
        // changes for this document, even while none of this artist's rows exist.
        if (!state.committed && relationships.get(id) === state) relationships.delete(id);
      }
    }
    async function refresh() {
      const checked = Date.now();
      if (state.busy || state.check || checked - state.checked < 60000) return;
      const read = state.check = new AbortController();
      try {
        const value = await app.api.artistRelationship(id, read.signal);
        if (!read.signal.aborted) recordRelationship(id, value, checked);
      } catch { /* An unavailable status read leaves the native follow action available. */ }
      finally { if (state.check === read) state.check = undefined; }
    }
    button.addEventListener('pointerenter', refresh, {signal});
    button.addEventListener('focus', refresh, {signal});
    // A relationship read can finish between pressing and releasing. Preserve
    // the action offered when the user pressed this particular control.
    let press;
    function clearPress() { press = undefined; }
    function armForClick() {
      const active = press;
      active.ready = true;
      setTimeout(() => { if (press === active) clearPress(); }, 0);
    }
    button.addEventListener('pointerdown', event => {
      clearPress();
      if (event.isTrusted && event.isPrimary && event.button === 0)
        press = {pointerId:event.pointerId, desired:!state.followed, blocked:state.busy};
    }, {signal});
    button.addEventListener('pointerup', event => {
      if (event.isTrusted && press?.pointerId === event.pointerId) armForClick();
    }, {signal});
    button.addEventListener('pointercancel', clearPress, {signal});
    button.addEventListener('blur', clearPress, {signal});
    button.addEventListener('keydown', event => {
      if (!event.isTrusted || !['Enter', ' '].includes(event.key)) { clearPress(); return; }
      if (event.repeat) { event.preventDefault(); return; }
      press = {key:event.key, desired:!state.followed, blocked:state.busy};
      if (event.key === 'Enter') armForClick();
    }, {signal});
    button.addEventListener('keyup', event => {
      if (event.isTrusted && press?.key === ' ' && event.key === ' ') armForClick();
    }, {signal});
    button.addEventListener('click', async event => {
      event.stopPropagation();
      if (!event.isTrusted) return;
      const wasPressed = press?.ready && (event.detail > 0 ? press.pointerId === event.pointerId : Boolean(press.key));
      const activation = wasPressed ? press : undefined;
      clearPress();
      if (state.busy || activation?.blocked) return;
      const desired = activation?.desired ?? !state.followed;
      const hovered = current?.panel.contains(button) && current;
      const origin = hovered?.anchor || button;
      const resultStatus = feedback || status;
      resultStatus.textContent = '';
      state.busy = true;
      state.after = Date.now();
      state.check?.abort();
      for (const item of state.buttons) item.nextElementSibling.textContent = '';
      drawFollow(state);
      if (hovered) {
        hovered.close();
        if (!event.detail) hovered.restoreFocus();
      } else current?.close();
      try {
        if (!app.nativeFollow?.setFollowing) throw new Error(t('followControlUnavailable'));
        const result = await app.nativeFollow.setFollowing(id, desired, origin, !event.detail);
        if (typeof result?.followed !== 'boolean') throw new Error(t('followStatusUnknown'));
        commitRelationship(id, result.followed);
      } catch (error) {
        state.checked = 0;
        if (resultStatus.isConnected) resultStatus.textContent = error?.message || (desired ? t('followFailed') : t('unfollowFailed'));
      } finally {
        state.busy = false;
        drawFollow(state);
        release();
      }
    }, {signal});
    signal.addEventListener('abort', () => { state.buttons.delete(button); release(); }, {once:true});
    return wrap;
  }

  function bind(anchor, work, signal, feedback) {
    const home = '/users/' + work.userId;
    const profilePath = home + (work.kind === 'novel' ? '/novels' : '');
    anchor.setAttribute('aria-haspopup', 'dialog');
    anchor.setAttribute('aria-expanded', 'false');
    let enterTimer;
    let restoringFocus = false;
    const cancelOpen = () => clearTimeout(enterTimer);
    function restoreFocus() {
      restoringFocus = true;
      anchor.focus({preventScroll:true});
      restoringFocus = false;
    }

    function open() {
      cancelOpen();
      if (signal.aborted || !anchor.isConnected || current?.anchor === anchor) return;
      current?.close();
      const lifetime = new AbortController();
      const options = {signal: lifetime.signal};
      const panel = node('div', 'pff-author-preview');
      panel.popover = 'manual';
      panel.id = 'pff-author-preview';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', t('profileOf', work.artist || t('artist')));
      const header = node('div', 'pff-profile-heading');
      const profile = link('pff-profile-link', app.routes.artistFlowHref(profilePath));
      profile.title = t('viewArtistProfile');
      const avatar = node('img', 'pff-profile-avatar');
      avatar.alt = '';
      if (work.avatar) avatar.src = work.avatar;
      else avatar.hidden = true;
      const name = node('strong', 'pff-profile-name', work.artist || t('artistHome'));
      profile.append(avatar, name);
      const follow = node('span', 'pff-profile-follow');
      header.append(profile, follow);
      const content = node('div', 'pff-profile-content');
      const loading = node('span', 'pff-profile-status', t('loadingProfile'));
      loading.setAttribute('role', 'status');
      content.append(loading);
      panel.append(header, content);
      anchor.after(panel);
      anchor.setAttribute('aria-controls', panel.id);
      anchor.setAttribute('aria-expanded', 'true');
      panel.showPopover();
      let leaveTimer, frame;
      function close() {
        if (current?.anchor !== anchor) return;
        current = undefined;
        lifetime.abort();
        clearTimeout(leaveTimer);
        cancelAnimationFrame(frame);
        observer.disconnect();
        panel.remove();
        anchor.removeAttribute('aria-controls');
        anchor.setAttribute('aria-expanded', 'false');
      }
      function place() {
        frame = 0;
        const rect = anchor.getBoundingClientRect();
        const vp = window.visualViewport;
        const x = vp?.offsetLeft || 0, y = vp?.offsetTop || 0;
        const w = vp?.width || document.documentElement.clientWidth;
        const h = vp?.height || document.documentElement.clientHeight;
        if (!anchor.isConnected || rect.bottom <= y || rect.top >= y + h || rect.right <= x || rect.left >= x + w) {
          close();
          return;
        }
        const box = panel.getBoundingClientRect();
        const left = Math.max(x + 8, Math.min(rect.left, x + w - box.width - 8));
        const fitsBelow = rect.bottom + box.height + 8 <= y + h;
        const top = fitsBelow || rect.top < y + box.height + 8 ? rect.bottom + 4 : rect.top - box.height - 4;
        panel.style.left = left + 'px';
        panel.style.top = Math.max(y + 8, Math.min(top, y + h - box.height - 8)) + 'px';
      }
      function schedulePlace() { if (!frame) frame = requestAnimationFrame(place); }
      function deferClose() {
        clearTimeout(leaveTimer);
        leaveTimer = setTimeout(() => {
          if (!anchor.matches(':hover, :focus-visible') && !panel.matches(':hover, :focus-within')) close();
        }, 180);
      }
      current = {anchor, panel, close, restoreFocus, deferClose, stay: () => clearTimeout(leaveTimer)};
      const observer = new ResizeObserver(schedulePlace);
      observer.observe(panel);
      observer.observe(anchor);
      place();
      if (lifetime.signal.aborted) return;
      document.addEventListener('scroll', schedulePlace, {...options, capture: true, passive: true});
      window.addEventListener('resize', schedulePlace, options);
      window.visualViewport?.addEventListener('resize', schedulePlace, options);
      window.visualViewport?.addEventListener('scroll', schedulePlace, options);
      panel.addEventListener('pointerenter', current.stay, options);
      panel.addEventListener('pointerleave', deferClose, options);
      panel.addEventListener('focusout', deferClose, options);
      document.addEventListener('pointerdown', event => {
        if (!panel.contains(event.target) && !anchor.contains(event.target)) close();
      }, {...options, capture: true});
      document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const focused = panel.contains(document.activeElement);
        event.stopPropagation();
        close();
        if (focused) restoreFocus();
      }, {...options, capture: true});

      async function load() {
        content.replaceChildren(loading);
        let cache = results.get(signal);
        if (!cache) results.set(signal, cache = new Map());
        const cacheKey = profilePath;
        const entry = cache.get(cacheKey);
        const started = Date.now();
        try {
          let data;
          let checked = started;
          if (entry && started - entry.time < 60000) { data = entry.data; checked = entry.time; }
          else {
            data = await app.api.author(work.userId, lifetime.signal, work.kind);
            if (lifetime.signal.aborted) return;
            if (cache.size >= 40) cache.delete(cache.keys().next().value);
            cache.set(cacheKey, {time: started, data});
          }
          if (data.name) name.textContent = data.name;
          if (data.avatar) { avatar.src = data.avatar; avatar.hidden = false; }
          follow.replaceChildren();
          if (!data.own) {
            recordRelationship(data.id, data.followed, checked);
            follow.append(followControl(data.id, lifetime.signal, {
              followed:data.followed ?? work.artistFollowed, hint:work.followingFeed === true, feedback
            }));
          }
          const body = document.createDocumentFragment();
          if (data.bio) body.append(node('p', 'pff-profile-bio', data.bio));
          if (data.latest.length) {
            const gallery = node('div', 'pff-profile-gallery');
            for (const work of data.latest) {
              const title = work.title || t('viewArtwork');
              const tile = link('pff-profile-tile', work.kind === 'novel' ? '/novel/show.php?id=' + work.id : '/artworks/' + work.id);
              tile.setAttribute('aria-label', title);
              tile.title = title;
              const img = node('img', 'pff-profile-thumb');
              img.alt = '';
              img.src = work.preview;
              tile.append(img);
              gallery.append(tile);
            }
            body.append(gallery);
          }
          if (data.accepting) {
            const footer = node('div', 'pff-profile-footer');
            footer.append(link('pff-profile-request', data.plan ? '/request/plans/' + data.plan : home + '/request', t('openForRequests')));
            body.append(footer);
          }
          content.replaceChildren(body);
        } catch (error) {
          if (lifetime.signal.aborted) return;
          const retry = node('button', 'pff-profile-retry', t('retry'));
          retry.type = 'button';
          retry.addEventListener('click', load, {once: true});
          content.replaceChildren(node('span', 'pff-profile-status', error?.message || t('profileLoadFailed')), retry);
        }
        schedulePlace();
      }
      load();
    }
    const on = {signal};
    anchor.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch' || !hoverInput.matches) return;
      if (current?.anchor === anchor) current.stay();
      else { cancelOpen(); enterTimer = setTimeout(open, 180); }
    }, on);
    anchor.addEventListener('pointerleave', () => {
      cancelOpen();
      if (current?.anchor === anchor) current.deferClose();
    }, on);
    anchor.addEventListener('focus', () => {
      if (!restoringFocus && anchor.matches(':focus-visible')) open();
    }, on);
    anchor.addEventListener('blur', () => {
      if (current?.anchor === anchor) current.deferClose();
    }, on);
    signal.addEventListener('abort', () => {
      cancelOpen();
      if (current?.anchor === anchor) current.close();
    }, {once: true});
  }
  app.authorPreview = {bind, followControl, recordRelationship, commitRelationship, dismiss: () => current?.close()};
})();
