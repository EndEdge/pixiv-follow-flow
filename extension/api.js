(() => {
  'use strict';
  const {t} = globalThis.PFFI18n;

  const app = globalThis.PFF ??= {};
  const numericId = value => /^\d+$/.test(String(value));
  function imageUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.host === 'i.pximg.net' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }

  async function request(path, init = {}, raw = false) {
    const response = await fetch(path, {credentials: 'same-origin', ...init});
    if (response.status === 401 || response.redirected) throw new Error(t('signInRequired'));
    if (response.status === 429) throw new Error(t('rateLimited'));
    if (!response.ok) throw new Error(t('httpError', response.status));
    const data = await response.json();
    if (data.error) throw new Error(data.message || t('contentUnavailable'));
    return raw ? data : data.body;
  }

  let bootstrap;
  function pageState(doc) {
    const nextData = doc.getElementById('__NEXT_DATA__')?.textContent;
    const globalData = doc.querySelector('meta[name="global-data"],meta#meta-global-data')?.content;
    if (bootstrap && bootstrap.nextData === nextData && bootstrap.globalData === globalData) return bootstrap.value;
    let state, legacy, siteLocale;
    try {
      const next = JSON.parse(nextData || 'null');
      siteLocale = next?.props?.pageProps?.lang;
      const value = next?.props?.pageProps?.serverSerializedPreloadedState;
      state = typeof value === 'string' ? JSON.parse(value) : value;
    } catch { /* The classic page uses meta tags. */ }
    try {
      legacy = JSON.parse(globalData || 'null');
    } catch { /* Some page shells include only the Next.js state. */ }
    const value = {self: state?.userData?.self ?? legacy?.userData, mute: state?.mute,
      revealed: state?.work?.sensitiveVisibility?.illust, siteLocale};
    bootstrap = {nextData, globalData, value};
    return value;
  }

  // A new native page or refreshed feed reads the current account preferences again.
  async function viewerRules(signal) {
    const {self, mute, revealed} = pageState(document);
    const valueOf = entry => entry?.value ?? entry;
    let users, tags;
    if (Array.isArray(mute?.tags) && Array.isArray(mute?.userIds) &&
        [...mute.tags, ...mute.userIds].every(entry => ['string', 'number'].includes(typeof valueOf(entry)))) {
      users = mute.userIds;
      tags = mute.tags;
    } else {
      const data = await request('/ajax/mute/items?context=setting', {signal});
      if (!Array.isArray(data?.mute_items)) throw new Error(t('mutingUnavailable'));
      const active = data.mute_items.filter(item => item?.value != null && item.enabled !== false && item.isMuted !== false);
      users = active.filter(item => item.type === 'user');
      tags = active.filter(item => item.type === 'tag');
    }
    const activeValues = entries => entries.filter(entry => self?.premium === true || !(entry?.premium ?? entry?.premiumSlot))
      .map(entry => String(valueOf(entry)));
    const mutedUsers = new Set(activeValues(users));
    if (self?.id != null) mutedUsers.delete(String(self.id));
    return {self, revealed, mutedUsers, mutedTags: new Set(activeValues(tags).map(tag => tag.toUpperCase()))};
  }

  function normalize(item, rules) {
    const tags = (Array.isArray(item.tags) ? item.tags : item.tags?.tags || [])
      .map(tag => typeof tag === 'string' ? tag : tag?.tag).filter(tag => typeof tag === 'string' && tag);
    const id = String(item.id ?? item.illustId), userId = String(item.userId || '');
    const self = rules.self;
    const ownWork = self?.id != null && userId === String(self.id);
    const workRating = Number(item.xRestrict || 0), viewerRating = Number(self?.xRestrict || 0);
    const ageAllowed = workRating === 0 || (self?.adult === true && (viewerRating === 2 || viewerRating === workRating));
    const sensitiveAllowed = item.sl == null || Number(item.sl) === 2 || self?.isSensitiveViewable === true || rules.revealed?.[id] === true;
    const masked = Boolean(item.isMasked || item.isMuted || item.locationMask || (!ownWork && (
      !ageAllowed || !sensitiveAllowed || rules.mutedUsers.has(userId) || tags.some(tag => rules.mutedTags.has(tag.toUpperCase())))));
    return {
      id, title: item.title ?? item.illustTitle ?? '',
      userId, artist: item.userName || '', avatar: imageUrl(item.profileImageUrl), ownArtist:ownWork,
      artistFollowed:typeof item.isFollowed === 'boolean' ? item.isFollowed : undefined,
      preview: masked ? '' : imageUrl(item.url ?? item.urls?.small ?? item.urls?.regular),
      original: masked ? '' : imageUrl(item.urls?.original),
      date: item.createDate || item.uploadDate || item.updateDate || '',
      width: Number(item.width) || 1, height: Number(item.height) || 1,
      count: Math.max(1, Number(item.pageCount) || 1), type: Number(item.illustType) || 0,
      bookmarked: item.bookmarkData === undefined ? undefined : Boolean(item.bookmarkData),
      liked: item.likeData, likeCount: count(item.likeCount), bookmarkCount: count(item.bookmarkCount),
      viewCount: count(item.viewCount), tags, masked, xRestrict:workRating,
      unavailable: Boolean(!item.userId || (self?.hideAiWorks && item.aiType === 2))
    };
  }

  function siteLanguage() {
    const raw = pageState(document).siteLocale || document.documentElement.lang || navigator.language || 'en';
    const tag = String(raw).toLowerCase().replaceAll('_', '-');
    if (/^zh-(?:tw|hk|mo|hant)(?:-|$)/.test(tag)) return 'zh_tw';
    return tag.split('-')[0];
  }
  const lang = () => encodeURIComponent(siteLanguage());
  function visibleWorks(entries, rules, artistId, excludeId) {
    const works = new Map();
    for (const [key, item] of Object.entries(entries || {})) {
      if (!item || typeof item !== 'object') continue;
      const id = item.id ?? item.illustId ?? (Array.isArray(entries) ? null : key);
      if (!numericId(id) || String(id) === excludeId) continue;
      const work = normalize({...item, id, userId: item.userId ?? artistId}, rules);
      if ((!artistId || work.userId === artistId) && work.preview && !work.masked && !work.unavailable) {
        works.set(work.id, work);
      }
    }
    return [...works.values()];
  }
  function newestFirst(left, right) {
    const a = Date.parse(left.date), b = Date.parse(right.date);
    return (Number.isFinite(a) && Number.isFinite(b) ? b - a : 0) || Number(right.id) - Number(left.id);
  }
  function publicLink(value) {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }
  function profileData(id, profile, rules) {
    if (!profile?.name || (profile.userId != null && String(profile.userId) !== id) ||
        profile.isBlocking || rules.mutedUsers.has(id)) throw new Error(t('profileUnavailable'));
    const own = String(rules.self?.id) === id;
    const webpage = publicLink(profile.webpage);
    const seen = new Set([webpage]);
    const social = [];
    function addLink(value) {
      const url = publicLink(typeof value === 'string' ? value : value?.url);
      if (!url || seen.has(url)) return;
      seen.add(url);
      social.push({url, label:new URL(url).hostname.replace(/^www\./, '')});
    }
    Object.values(profile.social || {}).forEach(addLink);
    Object.values(profile.externalLinks || {}).forEach(addLink);
    const background = profile.background;
    const plan = profile.commission?.planId;
    return {id, name:profile.name, pixivId:validText(profile.pixivId), avatar:imageUrl(profile.imageBig) || imageUrl(profile.image),
      bio:validText(profile.comment).trim(), own, webpage, social,
      cover:(!background?.isPrivate || own) && !background?.isMasked ? imageUrl(background?.url) : '',
      followed:typeof profile.isFollowed === 'boolean' ? profile.isFollowed : undefined,
      accepting:profile.commission?.acceptRequest === true, plan:numericId(plan) ? String(plan) : undefined};
  }
  async function artistProfile(userId, signal) {
    const id = artworkId(userId);
    const [profile, rules] = await Promise.all([
      request('/ajax/user/' + id + '?full=1&lang=' + lang(), {signal}), viewerRules(signal)
    ]);
    return profileData(id, profile, rules);
  }
  async function artistRelationship(userId, signal) {
    const id = artworkId(userId);
    const profile = await request('/ajax/user/' + id + '?full=0&lang=' + lang(), {signal, cache:'no-store'});
    if (profile?.userId != null && String(profile.userId) !== id) throw new Error(t('profileMismatch'));
    return typeof profile?.isFollowed === 'boolean' ? profile.isFollowed : undefined;
  }
  async function author(userId, signal, kind) {
    const id = artworkId(userId);
    const [rawProfile, rules, top] = await Promise.all([
      request('/ajax/user/' + id + '?full=1&lang=' + lang(), {signal}), viewerRules(signal),
      request('/ajax/user/' + id + '/profile/top?lang=' + lang(), {signal})
    ]);
    const profile = profileData(id, rawProfile, rules);
    const latest = (kind === 'novel' ? visibleNovels(top?.novels, rules, id) : visibleWorks({...top?.illusts, ...top?.manga}, rules, id)).sort(newestFirst).slice(0, 3);
    const plans = Object.values(top?.requestPlans || {});
    const plan = plans.map(entry => entry?.planId ?? entry?.plan?.planId ?? entry?.id).find(numericId);
    return {...profile, plan:plan ?? profile.plan, latest};
  }
  function normalizeNovel(item, rules) {
    const work = normalize(item, rules);
    let cover = '';
    if (!work.masked && !work.unavailable) {
      try {
        const url = new URL(item.coverUrl || item.url || item.urls?.regular || item.urls?.small);
        if (url.protocol === 'https:' && ['i.pximg.net', 'source.pixiv.net'].includes(url.host) && !url.username && !url.password) cover = url.href;
      } catch { /* A novel can have no cover. */ }
    }
    return {...work, kind:'novel', preview:cover, original:'', count:1,
      summary:validText(item.description), characters:count(item.characterCount) ?? count(item.textCount) ?? 0,
      language:validText(item.language)};
  }
  function visibleNovels(entries, rules, userId) {
    const works = new Map();
    for (const [key, item] of Object.entries(entries || {})) {
      if (!item || typeof item !== 'object') continue;
      const id = item.id ?? (Array.isArray(entries) ? '' : key);
      if (!numericId(id)) continue;
      const work = normalizeNovel({...item, id, userId: item.userId ?? userId}, rules);
      if (work.userId === userId && !work.masked && !work.unavailable) works.set(work.id, work);
    }
    return [...works.values()];
  }

  async function list(page, mode = 'all', signal, content = 'all') {
    const number = Number.parseInt(page, 10);
    if (!(number > 0)) throw new Error(t('invalidFeedPage'));
    // Pixiv's followed-artist groups are carried on the native page query.
    // Keep them when advancing the feed rather than reverting to all artists.
    const params = new URLSearchParams(location.search);
    for (const key of ['pff-flow','pff-native','pff-install']) params.delete(key);
    params.set('p', String(number));
    params.set('mode', mode === 'r18' ? 'r18' : 'all');
    if (!params.has('lang')) params.set('lang', siteLanguage());
    const type = content === 'novel' ? 'novel' : 'illust';
    const body = await request('/ajax/follow_latest/' + type + '?' + params, {signal});
    const thumbnails = body?.thumbnails?.[type];
    if (!Array.isArray(thumbnails) || !Array.isArray(body.page?.ids)) throw new Error(t('feedFormatChanged'));
    const ids = body.page.ids.map(String);
    const rules = ids.length ? await viewerRules(signal) : undefined;
    const byId = new Map(thumbnails.map(item => [String(item.id), item]));
    const works = ids.map(id => byId.get(id)).filter(Boolean).map(item => type === 'novel'
      ? normalizeNovel(item, rules) : {...normalize(item, rules), followingFeed:true});
    return {works, hasNext: body.page.isLastPage !== true && ids.length > 0, ids};
  }

  function artworkId(id) {
    if (!numericId(id)) throw new Error(t('invalidArtworkId'));
    return String(id);
  }
  // Completed metadata only. An aborted gallery request cannot cancel a download on the same work.
  const pageCache = new Map();
  async function pages(id, signal) {
    id = artworkId(id);
    if (signal?.aborted) throw signal.reason;
    if (pageCache.has(id)) return pageCache.get(id);
    const result = await request(`/ajax/illust/${id}/pages?lang=${lang()}`, {signal});
    if (!Array.isArray(result) || !result.length) throw new Error(t('artworkImagesUnavailable'));
    const images = result.map(page => ({
      original: imageUrl(page.urls?.original), preview: imageUrl(page.urls?.regular || page.urls?.small),
      width: Number(page.width) || 1, height: Number(page.height) || 1
    }));
    if (images.some(page => !page.preview)) throw new Error(t('previewUrlsMissing'));
    if (images.every(page => page.original)) {
      if (pageCache.size >= 120) pageCache.delete(pageCache.keys().next().value);
      pageCache.set(id, images);
    }
    return images;
  }

  const validText = value => typeof value === 'string' && value.trim() ? value : '';
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;

  // The card, full caption and thread can ask for one artwork in the same render.
  // Only share within a caller's lifetime, with a brief window for sequential consumers.
  const detailReads = new WeakMap();
  const detailRequestedAt = new WeakMap();
  function readDetail(id, signal) {
    id = artworkId(id);
    signal?.throwIfAborted();
    const url = '/ajax/illust/' + id + '?lang=' + lang();
    const state = pageState(document);
    const current = signal && detailReads.get(signal);
    if (current?.url === url && current.state === state && Date.now() < current.expires) return current.read;
    const requestedAt = performance.now();
    const read = request(url, {signal}).then(detail => {
      if (String(detail?.id ?? detail?.illustId) !== id || detail.isMasked || detail.isMuted || detail.locationMask) {
        throw new Error(t('artworkDetailsUnavailable'));
      }
      detailRequestedAt.set(detail, requestedAt);
      return detail;
    });
    if (signal) {
      const entry = {url, state, read, expires: Infinity};
      detailReads.set(signal, entry);
      read.then(() => { entry.expires = Date.now() + 2000; }, () => {
        if (detailReads.get(signal) === entry) detailReads.delete(signal);
      });
    }
    return read;
  }
  async function visibleDetail(id, signal) {
    const [detail, rules] = await Promise.all([readDetail(id, signal), viewerRules(signal)]);
    const work = normalize(detail, rules);
    if (work.masked || work.unavailable || !numericId(work.userId)) throw new Error(t('artworkNotVisible'));
    return {detail, rules, work};
  }
  async function work(id, signal, source) {
    const {detail, work} = await visibleDetail(id, signal);
    if (!work.avatar && source?.userId === work.userId) work.avatar = imageUrl(source.avatar);
    if (!work.avatar) work.avatar = imageUrl(detail.userIllusts?.[work.id]?.profileImageUrl);
    if (!work.avatar) {
      try {
        const profile = await request('/ajax/user/' + work.userId + '?full=0&lang=' + lang(), {signal});
        work.avatar = imageUrl(profile?.imageBig || profile?.image);
      } catch { signal?.throwIfAborted(); }
    }
    return work;
  }
  async function animation(id, signal, {original = false} = {}) {
    const {work} = await visibleDetail(id, signal);
    if (work.type !== 2) throw new Error(t('animationUnavailable'));
    const meta = await request('/ajax/illust/' + work.id + '/ugoira_meta?lang=' + lang(), {signal});
    if (!Array.isArray(meta?.frames) || !meta.frames.length) throw new Error(t('animationFramesMissing'));
    const archive = original
      ? imageUrl(meta.originalSrc) || imageUrl(meta.src)
      : imageUrl(meta.src) || imageUrl(meta.originalSrc);
    if (!archive || !new URL(archive).pathname.startsWith('/img-zip-ugoira/img/')) throw new Error(t('animationFrameUrlMissing'));
    const frames = meta.frames.map(frame => {
      const delay = Number(frame?.delay);
      if (frame?.delay == null || !Number.isFinite(delay) || delay < 0) throw new Error(t('invalidFrameDuration'));
      if (typeof frame.file !== 'string' || !/^[^/\\]+\.(?:jpe?g|png|gif|webp|avif|bmp)$/i.test(frame.file)) throw new Error(t('animationFramesMissing'));
      return {file:frame.file, delay:Math.max(1, delay)};
    });
    const mime = /^image\/(?:jpeg|png|gif|webp|avif|bmp)$/.test(meta.mime_type) ? meta.mime_type : 'application/octet-stream';
    return await app.upstream.animationFrames(archive, frames, mime, signal);
  }
  async function workExtras(id, signal) {
    const {detail, rules, work} = await visibleDetail(id, signal);
    const nav = detail.seriesNavData;
    const series = nav && validText(nav.title) ? {
      title: nav.title, order: count(Number(nav.order)),
      prev: numericId(nav.prev?.id) ? String(nav.prev.id) : null,
      next: numericId(nav.next?.id) ? String(nav.next.id) : null
    } : null;
    const known = detail.userIllusts || {};
    return {commentOff: Number(detail.commentOff) === 1, commentCount: count(detail.commentCount), series,
      authorWorks: visibleWorks(known, rules, work.userId, work.id).sort(newestFirst),
      authorPage: (remaining, pageSignal) => authorPage(work, known, remaining, pageSignal)};
  }
  const galleryPageSize = 18;
  function distinctIds(values, excluded) {
    const ids = values.map(value => String(value?.id ?? value)).filter(id => numericId(id) && !excluded.has(id));
    return [...new Set(ids)];
  }
  function idQuery(name, ids) {
    const params = new URLSearchParams({lang:siteLanguage()});
    for (const id of ids) params.append(name + '[]', id);
    return params;
  }
  async function artistIndex(userId, signal) {
    const id = artworkId(userId);
    const all = await request('/ajax/user/' + id + '/profile/all?lang=' + lang(), {signal});
    if (!all || (!all.illusts && !all.manga && !all.novels)) throw new Error(t('artistWorksUnavailable'));
    const sorted = values => distinctIds(values, new Set()).sort((a,b) => Number(b) - Number(a));
    const ids = group => Array.isArray(group) ? group : Object.keys(group || {});
    const illustrations = sorted(ids(all.illusts));
    const manga = sorted(ids(all.manga));
    return {illustrations, manga, novels:sorted(ids(all.novels)), all:sorted([...illustrations, ...manga])};
  }
  async function readArtistWorks(userId, ids, known, first, signal) {
    if (!ids.length) return [];
    const missing = ids.filter(id => {
      const item = known[id];
      return !item || !(item.url || item.urls?.small || item.urls?.regular || item.isMasked || item.isMuted || item.locationMask);
    });
    const params = idQuery('ids', missing);
    params.set('work_category', 'illustManga');
    params.set('is_first_page', first ? '1' : '0');
    const [result, rules] = await Promise.all([
      missing.length ? request('/ajax/user/' + userId + '/profile/illusts?' + params, {signal}) : {works:{}}, viewerRules(signal)
    ]);
    if (!result?.works || typeof result.works !== 'object') throw new Error(t('artistThumbnailsUnavailable'));
    const entries = ids.map(id => {
      const item = result.works[id] || known[id];
      return item && {...item, id};
    });
    return visibleWorks(entries, rules, userId);
  }
  async function artistWorks(userId, ids, signal, first = false, profile) {
    const id = artworkId(userId);
    const batch = distinctIds(ids, new Set());
    const works = await readArtistWorks(id, batch, {}, first, signal);
    if (profile?.id === id) {
      for (const work of works) {
        work.artist ||= profile.name;
        work.avatar ||= profile.avatar;
        work.artistFollowed ??= profile.followed;
      }
    }
    return works;
  }
  async function artistNovels(userId, ids, signal, profile) {
    const id = artworkId(userId), batch = distinctIds(ids, new Set());
    if (!batch.length) return [];
    const [data, rules] = await Promise.all([
      request('/ajax/user/' + id + '/profile/novels?' + idQuery('ids', batch), {signal}), viewerRules(signal)
    ]);
    if (!data?.works || typeof data.works !== 'object') throw new Error(t('artistThumbnailsUnavailable'));
    const byId = new Map(visibleNovels(data.works, rules, id).map(work => [work.id, work]));
    return batch.map(id => byId.get(id)).filter(Boolean).map(work => ({...work,
      artist:work.artist || profile?.name || '', avatar:work.avatar || profile?.avatar || '',
      artistFollowed:work.artistFollowed ?? profile?.followed}));
  }
  async function authorPage(work, known, remaining, signal) {
    const first = !remaining;
    if (first) remaining = (await artistIndex(work.userId, signal)).all.filter(id => id !== work.id);
    const ids = remaining.slice(0, galleryPageSize);
    const works = await readArtistWorks(work.userId, ids, known, first, signal);
    return {works, next:remaining.slice(ids.length)};
  }
  async function related(id, signal, remaining) {
    id = artworkId(id);
    const ids = remaining?.slice(0, galleryPageSize);
    const url = ids ? '/ajax/illust/recommend/illusts?' + idQuery('illust_ids', ids)
      : '/ajax/illust/' + id + '/recommend/init?limit=' + galleryPageSize + '&lang=' + lang();
    const [data, rules] = await Promise.all([
      request(url, {signal}), viewerRules(signal)
    ]);
    const entries = data?.illusts ?? data?.thumbnails?.illust;
    if (!Array.isArray(entries)) throw new Error(t('relatedUnavailable'));
    const works = visibleWorks(entries, rules, undefined, id);
    if (ids) {
      const byId = new Map(works.map(work => [work.id, work]));
      return {works:ids.map(key => byId.get(key)).filter(Boolean), next:remaining.slice(ids.length)};
    }
    const included = new Set([id, ...entries.map(item => String(item?.id ?? item?.illustId))]);
    return {works, next:distinctIds(Array.isArray(data.nextIds) ? data.nextIds : [], included)};
  }
  function stampUrl(value) {
    const fromImages = imageUrl(value);
    if (fromImages) return fromImages;
    try {
      const url = new URL(value, 'https://s.pximg.net/');
      return url.origin === 'https://s.pximg.net' && !url.username && !url.password &&
        url.pathname.startsWith('/common/images/stamp/') ? url.href : '';
    } catch { return ''; }
  }
  async function comments(id, {parentId, offset = 0, signal} = {}) {
    id = artworkId(id);
    if (!Number.isSafeInteger(offset) || offset < 0 || (parentId != null && !numericId(parentId))) {
      throw new Error(t('invalidCommentPage'));
    }
    const roots = parentId == null;
    const params = new URLSearchParams(roots ? {illust_id:id, offset, limit:10} : {comment_id:parentId, page:offset + 1});
    params.set('lang', siteLanguage());
    const [data, rules] = await Promise.all([
      request('/ajax/illusts/comments/' + (roots ? 'roots' : 'replies') + '?' + params, {signal}), viewerRules(signal)
    ]);
    if (!Array.isArray(data?.comments)) throw new Error(t('commentsUnavailable'));
    const items = [];
    for (const item of data.comments) {
      if (!numericId(item?.id) || rules.mutedUsers.has(String(item.userId))) continue;
      const stampId = /^[1-9]\d*$/.test(String(item.stampId)) ? String(item.stampId) : '';
      const generatedStamp = stampId ? 'https://s.pximg.net/common/images/stamp/generated-stamps/' + stampId + '_s.jpg' : '';
      const stamp = stampUrl(item.stampLink) || generatedStamp;
      items.push({id:String(item.id), userId:numericId(item.userId) ? String(item.userId) : '',
        name:validText(item.userName), avatar:imageUrl(item.img), text:validText(item.comment),
        stamp, stampFallback:generatedStamp !== stamp ? generatedStamp : '',
        date:validText(item.commentDate || item.date), hasReplies:item.hasReplies === true || Number(item.hasReplies) > 0});
    }
    return {items, hasNext:(data.hasNext === true || Number(data.hasNext) === 1) && data.comments.length > 0,
      nextOffset:offset + (roots ? data.comments.length : 1)};
  }
  async function caption(id, signal) {
    const language = siteLanguage();
    const detail = await readDetail(id, signal);
    const original = {title: validText(detail.title ?? detail.illustTitle),
      description: validText(detail.description ?? detail.illustComment)};
    const machine = {};
    const autoEnabled = pageState(document).self?.viewingAutoTranslationEnabled !== false;
    // Pixiv provides each field independently. A creator's manual translation
    // remains visible when the reader switches an automatic field to the original.
    for (const [target, field, legacy] of [['title', 'title', 'workTitle'], ['description', 'caption', 'workCaption']]) {
      const entry = detail.translation?.[field];
      const text = validText(entry?.text);
      if (entry?.type === 'manual' && text) original[target] = text;
      if (autoEnabled && entry?.type === 'auto' && text && text !== original[target]) machine[target] = text;
      if (detail.translation == null && language === 'en') {
        original[target] = validText(detail.titleCaptionTranslation?.[legacy]) || original[target];
      }
    }
    const tags = (Array.isArray(detail.tags?.tags) ? detail.tags.tags : []).filter(tag => validText(tag?.tag))
      .map(tag => ({name: tag.tag, translation: validText(tag.translation?.[language]) || validText(tag.translation?.en)}));
    return {original, translated: Object.keys(machine).length ? machine : undefined, initialTranslated: false, tags,
      stats: {like: count(detail.likeCount), bookmark: count(detail.bookmarkCount), view: count(detail.viewCount),
        liked: detail.likeData, bookmarked: detail.bookmarkData === undefined ? undefined : Boolean(detail.bookmarkData),
        requestedAt: detailRequestedAt.get(detail)},
      date: detail.createDate || detail.uploadDate};
  }

  app.api = {request, normalize, normalizeNovel, viewerRules, pageState, imageUrl, siteLanguage, list, pages, clearImageCache:() => pageCache.clear(), author, artistProfile, artistRelationship, artistIndex, artistWorks, artistNovels, caption, work, workExtras, comments, related, animation};
})();
