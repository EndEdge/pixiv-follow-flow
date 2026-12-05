import { t } from '@/lib/i18n.svelte';
import { logger } from '@/lib/logger';
import { Pixiv } from './index';
import { pixivParser, type PixivMeta } from './parser';
import { pixivApi } from './api';
import { BookmarkRestrict, IllustType } from './types';
import { likeIllust } from './helpers/likeIllust';
import { addBookmark } from './helpers/addBookmark';
import { siteFeature, PixivTagLocale } from '@/lib/store/siteFeature.svelte';
import { flowSettings } from './flowSettings.svelte';
import type { BatchArtworkOptions } from '@/lib/components/Downloader/useBatchDownload.svelte';
import { outputSelection, savedOutput, saveOutput, withArtworkLock, type Mode } from './flowDownload';

type Visibility = 'public' | 'private';
export interface CardDownload {
  index?: number;
  mode?: Mode;
  force?: boolean;
  bookmark?: boolean;
  retry?: boolean;
  resumePages?: number[];
  onSocialPhaseStarted?: () => void;
  onProgress?: (percent: number) => void;
  onBookmarked?: (count?: number) => void;
  onLiked?: (count?: number) => void;
  onBookmarkError?: (error: Error, visibility?: Visibility) => void;
  onLikeError?: (error: Error) => void;
}

const language = () => siteFeature.tagLocale ?? PixivTagLocale.JAPANESE;
function tokenFromPage(doc: Document): string | undefined {
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="global-data"],meta#meta-global-data');
  if (meta?.content) {
    try { const value = JSON.parse(meta.content).token; if (value) return value; } catch { /* Try Next.js. */ }
  }
  const next = doc.getElementById('__NEXT_DATA__');
  if (!next?.textContent) return;
  const state = JSON.parse(next.textContent).props?.pageProps?.serverSerializedPreloadedState;
  return (typeof state === 'string' ? JSON.parse(state) : state)?.api?.token;
}
async function csrf(id: string) {
  const token = tokenFromPage(document) || tokenFromPage(await pixivApi.getArtworkDoc(id, language()));
  if (!token) throw new Error(t('flow.signInReload'));
  return token;
}

export class FlowPixiv extends Pixiv {
  private bookmarkJobs = new Map<string, Promise<number | undefined>>();

  mountPanel() { this.app.mount(); }
  showSettings() {
    this.app.showSetting();
  }
  showBatchPanel() { this.app.showBatch(); }
  setActive(active: boolean) {
    this.app.element.hidden = !active;
    if (!active) this.app.closePanels();
  }

  bookmark(id: string, visibility?: Visibility) {
    const pending = this.bookmarkJobs.get(id);
    if (pending) return pending;
    const job = navigator.locks.request('pff-pixiv-bookmark-' + id, async () => {
      const detail = await pixivApi.getArtworkDetail(id, language());
      if (detail.bookmarkData) return detail.bookmarkCount;
      const tags = detail.tags.tags.map(tag => tag.tag);
      const restricted = siteFeature.privateBookmarkIfR18 && this.isAgeRestricted(detail.xRestrict, tags);
      const privateBookmark = visibility === 'private' ||
        (!visibility && (restricted || flowSettings.bookmarkVisibility === 'private'));
      await addBookmark(id, await csrf(id), { tags: siteFeature.bookmarkWithTags ? tags : [],
        restrict: privateBookmark ? BookmarkRestrict.private : BookmarkRestrict.public, throwOnError: true });
      if (Number.isSafeInteger(detail.bookmarkCount)) return detail.bookmarkCount + 1;
    }).finally(() => this.bookmarkJobs.delete(id));
    this.bookmarkJobs.set(id, job);
    return job;
  }

  unbookmark(id: string) {
    return navigator.locks.request('pff-pixiv-bookmark-' + id, async () => {
      const detail = await pixivApi.getArtworkDetail(id, language());
      if (!detail.bookmarkData) return detail.bookmarkCount;
      const bookmarkId = String(detail.bookmarkData.id);
      if (!/^\d+$/.test(bookmarkId)) throw new Error(t('flow.bookmarkEntryUnavailable'));
      await pixivApi.removeBookmark(bookmarkId, await csrf(id));
      if (Number.isSafeInteger(detail.bookmarkCount)) return Math.max(0, detail.bookmarkCount - 1);
    });
  }

  like(id: string) {
    // Two page downloads can see the same pre-like metadata, including in different tabs.
    return navigator.locks.request('pff-pixiv-like-' + id, async () => {
      const detail = await pixivApi.getArtworkDetail(id, language());
      if (detail.likeData) return detail.likeCount;
      await likeIllust(id, await csrf(id));
      if (Number.isSafeInteger(detail.likeCount)) return detail.likeCount + 1;
    });
  }

  protected override async hasBatchHistory(meta: Partial<PixivMeta> & { pageCount?: number }) {
    const count = meta.pageCount ?? (Array.isArray(meta.src) ? meta.src.length : meta.src ? 1 : 0);
    if (!meta.id || meta.illustType === undefined || !count) return false;
    const history = await savedOutput(meta.id, outputSelection(meta.illustType, count));
    return history.saved || history.unknownWhole;
  }

  protected override async downloadBatchArtwork(meta: PixivMeta, signal: AbortSignal, options: BatchArtworkOptions) {
    return withArtworkLock(meta.id, undefined, async (): Promise<void | 'excluded'> => {
      signal.throwIfAborted();
      const count = Array.isArray(meta.src) ? meta.src.length : 1;
      const selection = outputSelection(meta.illustType, count);
      const configs = this.getDownloadConfig(meta);
      const exclude = options.selectedFilters.includes('exclude_downloaded');
      const history = exclude ? await savedOutput(meta.id, selection) : undefined;
      if (history?.saved || history?.unknownWhole) return 'excluded';
      const previous = options.previousError;
      const resumePages = previous instanceof Error && 'savedPages' in previous && Array.isArray(previous.savedPages)
        ? previous.savedPages : undefined;
      await saveOutput(meta, selection, configs, { signal, skipPages: history?.files, resumePages });
    });
  }

  async downloadCard(id: string, options: CardDownload) {
    return withArtworkLock(id, options.index, async () => {
      const meta = await pixivParser.parse(id, {tagLang: language(), type: 'api'});
      if (options.index !== undefined && meta.illustType === IllustType.ugoira) {
        throw new Error(t('flow.useArtworkAnimationDownload'));
      }
      const count = Array.isArray(meta.src) ? meta.src.length : 1;
      const selection = outputSelection(meta.illustType, count, options.index, options.mode);
      const configs = this.getDownloadConfig(meta, options.onProgress, options.index, options.mode);
      const { files, saved } = await savedOutput(id, selection);
      const repeat = !!options.force || flowSettings.duplicates === 'allow';
      if (saved && !repeat) {
        if (flowSettings.duplicates === 'ask') return {ok:false,duplicate:true};
      }

      const shouldBookmark = options.bookmark ?? !!siteFeature.addBookmark;
      const social: Promise<void>[] = [];
      options.onSocialPhaseStarted?.();
      if (shouldBookmark) {
        const restricted = siteFeature.privateBookmarkIfR18 && this.isAgeRestricted(meta.xRestrict, meta.tags);
        const visibility = options.bookmark === true && !siteFeature.addBookmark ? undefined :
          flowSettings.downloadBookmarkVisibility === 'private' || restricted ? 'private' : 'public';
        social.push(this.bookmark(id, visibility).then(total => options.onBookmarked?.(total)).catch(error =>
          (options.onBookmarkError ?? logger.error)(error, visibility)));
      }
      if (!options.retry && siteFeature.likeIllustWhenDownloading && !meta.likeData) {
        social.push(this.like(id).then(total => options.onLiked?.(total)).catch(options.onLikeError ?? logger.error));
      }
      try {
        if (saved && !repeat) return {ok:true,skipped:true};
        await saveOutput(meta, selection, configs, {
          priority: 1, skipPages: repeat ? undefined : files,
          resumePages: options.retry ? options.resumePages : undefined
        });
        return {ok:true};
      } finally { await Promise.allSettled(social); }
    });
  }
}
