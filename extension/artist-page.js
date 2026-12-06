(() => {
  'use strict';
  const {t} = globalThis.PFFI18n;
  const app = globalThis.PFF ||= {};
  const tabs = {all:t('illustrationsAndManga'), illustrations:t('illustrations'), manga:t('manga'), novels:t('rankType_novel')};
  const batchSize = 18;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function link(className, href, label) {
    const a = el('a', className, label);
    a.href = href;
    return a;
  }
  function status(className) {
    const node = el('p', className);
    node.setAttribute('role', 'status');
    return node;
  }
  function button(className, label, action, signal) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', action, {signal});
    return node;
  }
  function biography(text, signal) {
    const box = el('div', 'pff-artist-bio');
    const content = el('span');
    app.caption.addPlainText(content, text);
    const firstLines = text.split(/\r?\n/).slice(0, 3).join('\n');
    let excerpt = Array.from(firstLines).slice(0, 165).join('').trimEnd();
    if (excerpt.length >= text.trimEnd().length) {
      box.append(content);
      return box;
    }
    // Never turn a truncated web address into a different, clickable URL.
    if (/\S/u.test(text[excerpt.length] || ' ')) excerpt = excerpt.replace(/https?:\/\/\S*$/iu, '').trimEnd();
    const summary = el('span');
    app.caption.addPlainText(summary, excerpt);
    summary.append('…');
    const toggle = button('pff-artist-more-bio', t('expandBio'), () => {
      const open = content.hidden;
      content.hidden = !open;
      summary.hidden = open;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = open ? t('collapseBio') : t('expandBio');
    }, signal);
    content.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    box.append(summary, content, toggle);
    return box;
  }

  function mount(container, {id, tab = 'all', signal, makeCard}) {
    if (signal.aborted) return;
    const home = '/users/' + encodeURIComponent(id);
    const page = el('div', 'pff-artist-page');
    const identity = el('section', 'pff-artist-identity');
    identity.setAttribute('aria-label', t('artistProfile'));
    const profileStatus = status('pff-artist-profile-status');
    const section = tab === 'all' ? home : home + '/' + tab;
    const native = link('pff-artist-native', section, t('originalPixivPage'));
    native.setAttribute('data-pff-native', '');
    const profileRetry = button('pff-artist-retry', t('retryProfile'), loadProfile, signal);
    profileRetry.hidden = true;
    const feedback = el('div', 'pff-artist-feedback');
    feedback.append(profileStatus, profileRetry);
    const summary = el('div', 'pff-artist-summary');
    summary.append(native);
    identity.append(summary);
    const filters = el('nav', 'pff-artist-tabs pff-ranking-tabs');
    filters.setAttribute('aria-label', t('artistWorkTypes'));
    for (const [key, label] of Object.entries(tabs)) {
      const a = link('', app.routes.artistFlowHref(key === 'all' ? home : home + '/' + key), label);
      if (tab === key) a.setAttribute('aria-current', 'page');
      filters.append(a);
    }
    const stream = el('div', 'pff-artist-stream pff-stream');
    const footer = el('div', 'pff-artist-list-footer');
    const listStatus = status('pff-artist-list-status');
    const more = button('pff-artist-load', t('loadMore'), loadBatch, signal);
    more.hidden = true;
    footer.append(listStatus, more);
    // The native header replaces identity on a direct visit. Profile read
    // failures still need a visible retry before the artwork list can start.
    page.append(identity, feedback, filters, stream, footer);
    container.append(page);

    let profile, index, offset = 0, busy = false;
    window.addEventListener('pageshow', async event => {
      if (!event.persisted || !profile || profile.own) return;
      const checked = Date.now();
      try {
        const updated = await app.api.artistProfile(id, signal);
        if (!signal.aborted) app.authorPreview.recordRelationship(id, updated.followed, checked);
      } catch { /* Refresh again when the user interacts with a follow control. */ }
    }, {signal});
    const nearEnd = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadBatch();
    }, {rootMargin:'400px 0px'});
    signal.addEventListener('abort', () => nearEnd.disconnect(), {once:true});

    async function loadProfile() {
      feedback.hidden = false;
      profileRetry.hidden = true;
      profileStatus.textContent = t('loadingProfile');
      identity.setAttribute('aria-busy', 'true');
      const checked = Date.now();
      try {
        const result = await app.api.artistProfile(id, signal);
        if (signal.aborted) return;
        profile = result;
        const heading = el('div', 'pff-artist-heading');
        const avatar = el('span', 'pff-artist-avatar', [...profile.name][0]);
        avatar.setAttribute('aria-hidden', 'true');
        if (profile.avatar) {
          const image = el('img');
          image.alt = '';
          image.addEventListener('error', () => image.remove(), {once:true});
          image.src = profile.avatar;
          avatar.append(image);
        }
        const names = el('div', 'pff-artist-names');
        names.append(el('h2', 'pff-artist-name', profile.name));
        heading.append(avatar, names);
        if (!profile.own) {
          app.authorPreview.recordRelationship(id, profile.followed, checked);
          heading.append(app.authorPreview.followControl(id, signal, {followed:profile.followed}));
          native.classList.add('pff-artist-open-original');
          native.title = t('originalPixivPage');
          native.setAttribute('aria-label', t('originalPixivPage'));
          native.replaceChildren(app.actions.icon('external'));
          heading.append(native);
        } else {
          native.textContent = profile.own ? t('manageOriginalProfile') : t('originalPixivPage');
          heading.append(native);
        }
        summary.replaceChildren(heading);
        if (profile.bio) summary.append(biography(profile.bio, signal));
        const links = el('div', 'pff-artist-links');
        const sites = [...profile.social];
        if (profile.webpage) sites.push({url:profile.webpage, label:new URL(profile.webpage).hostname});
        for (const item of sites) {
          const a = link('', item.url, item.label);
          a.target = '_blank';
          a.rel = 'noopener noreferrer ugc';
          links.append(a);
        }
        if (profile.accepting) links.append(link('', profile.plan ? '/request/plans/' + profile.plan : home + '/request', t('openForRequests')));
        if (links.childElementCount) summary.append(links);
        if (profile.cover) {
          const cover = el('img', 'pff-artist-cover');
          cover.alt = '';
          cover.addEventListener('error', () => cover.remove(), {once:true});
          cover.src = profile.cover;
          identity.prepend(cover);
        }
        feedback.hidden = true;
        loadBatch();
      } catch (error) {
        if (signal.aborted) return;
        summary.replaceChildren(native);
        profileStatus.textContent = error?.message || t('profileLoadFailed');
        profileRetry.hidden = false;
      } finally {
        identity.removeAttribute('aria-busy');
      }
    }

    async function loadBatch() {
      if (busy || signal.aborted || (index && offset >= index.length)) return;
      busy = true;
      nearEnd.unobserve(footer);
      stream.setAttribute('aria-busy', 'true');
      listStatus.textContent = t('loadingWorks');
      more.hidden = true;
      try {
        if (!index) {
          const catalog = await app.api.artistIndex(id, signal);
          if (signal.aborted) return;
          index = catalog[tab];
        }
        const ids = index.slice(offset, offset + batchSize);
        const works = !ids.length ? [] : tab === 'novels'
          ? await app.api.artistNovels(id, ids, signal, profile)
          : await app.api.artistWorks(id, ids, signal, offset === 0, profile);
        if (signal.aborted) return;
        const rows = document.createDocumentFragment();
        for (const work of works) rows.append(makeCard(work, signal));
        stream.append(rows);
        offset += ids.length;
        if (!stream.childElementCount && offset >= index.length) listStatus.textContent = t('noWorksToShow');
        else listStatus.textContent = works.length || offset >= index.length ? '' : t('noWorksInBatch');
        if (offset < index.length) {
          more.textContent = t('loadMore');
          more.hidden = false;
          if (works.length) nearEnd.observe(footer);
        }
      } catch (error) {
        if (signal.aborted) return;
        listStatus.textContent = error?.message || t('artistWorksFailed');
        more.textContent = t('retry');
        more.hidden = false;
      } finally {
        busy = false;
        stream.removeAttribute('aria-busy');
      }
    }
    loadProfile();
  }

  app.artistPage = {mount};
})();
