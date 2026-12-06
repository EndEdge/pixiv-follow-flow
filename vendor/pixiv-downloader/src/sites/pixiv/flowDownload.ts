import { t } from '@/lib/i18n.svelte';
import { downloader, type DownloadConfig } from '@/lib/downloader';
import { historyDb } from '@/lib/db';
import { isDownloadCanceled } from '@/lib/error';
import { siteFeature } from '@/lib/store/siteFeature.svelte';
import { IllustType } from './types';
import type { PixivMeta } from './parser';

export type Mode = 'files' | 'zip';

export function withArtworkLock<T>(id: string, page: number | undefined, callback: () => Promise<T>) {
  const name = 'pff-pixiv-artwork-' + id;
  const mode = page === undefined ? 'exclusive' : 'shared';
  return navigator.locks.request(name, { mode, ifAvailable: true }, lock => {
    if (!lock) throw new Error(t('flow.artworkAlreadyDownloading'));
    if (page === undefined) return callback();
    return navigator.locks.request(name + '-page-' + page, { ifAvailable: true }, pageLock => {
      if (!pageLock) throw new Error(t('flow.pageAlreadyDownloading'));
      return callback();
    });
  });
}

export function outputSelection(type: IllustType, count: number, index?: number, mode?: Mode) {
  if (index !== undefined && (!Number.isSafeInteger(index) || index < 0 || index >= count)) {
    throw new Error(t('flow.selectedPageOutOfRange'));
  }
  let format: string;
  let page: number | undefined;
  if (type === IllustType.ugoira) {
    format = 'ugoira-' + (siteFeature.ugoiraFormat || 'zip');
  } else if (index !== undefined || count === 1) {
    if (siteFeature.mixSeasonalEffect) {
      const converted = siteFeature.ugoiraFormat;
      format = 'effect-' + (converted && converted !== 'zip' ? converted : 'mp4') + '-p' + (index ?? 0);
    } else {
      format = 'page';
      page = index ?? 0;
    }
  } else {
    const compress = type === IllustType.manga ? siteFeature.compressManga : siteFeature.compressMultiIllusts;
    format = mode ?? (compress ? 'zip' : 'files');
  }
  return { format, page, count };
}

type Selection = ReturnType<typeof outputSelection>;
export interface LegacyHistory {
  pages?: number[];
  zip?: boolean;
}

export function historyEntries(id: string) {
  // Card and upstream writes use numeric keys; JSON imports may also contain string keys.
  return Promise.all([historyDb.get(Number(id)), historyDb.get(id)]);
}

export function legacyHistory(id: string): Promise<LegacyHistory | undefined> {
  return (globalThis as any).chrome.runtime.sendMessage({ type: 'pffLegacyHistory', id });
}

export function outputHistory(
  entries: Awaited<ReturnType<typeof historyEntries>>,
  legacy: LegacyHistory | undefined,
  { format, page, count }: Selection
) {
  const validPage = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < count;
  const files = new Set<number>((legacy?.pages ?? []).filter(validPage));
  const formats = new Set<string>(legacy?.zip ? ['zip'] : []);
  let unknownWhole = false;
  for (const entry of entries) {
    if (!entry) continue;
    if (entry.flowSaved) {
      for (const key of entry.flowSaved.formats ?? []) if (typeof key === 'string') formats.add(key);
      for (const n of entry.flowSaved.pages ?? []) if (validPage(n)) files.add(n);
    }
    if (entry.page) {
      for (let i = 0; i < count; i++) if (entry.page[i >> 3] & (1 << (i & 7))) files.add(i);
    } else if (!entry.flowSaved) {
      unknownWhole = true;
    }
  }
  // A creator may append pages later. Only the recorded page indexes prove
  // that those originals were saved; an old whole-work marker cannot cover them.
  unknownWhole ||= formats.has('unknown-whole') || (formats.has('files') && files.size === 0);
  let saved = formats.has(format);
  if (page !== undefined) saved = files.has(page) || (unknownWhole && count === 1);
  if (format === 'files') saved = files.size === count;

  // The action can have saved a page as an effect video without saving its original image.
  const individual = new Set(files);
  let whole = unknownWhole;
  for (const key of formats) {
    const effect = /^effect-.+-p(\d+)$/.exec(key);
    if (effect) {
      const index = Number(effect[1]);
      if (validPage(index)) individual.add(index);
    } else if (key === 'zip' || key.startsWith('ugoira-')) {
      whole = true;
    }
  }
  whole ||= individual.size === count;
  const pages = [...individual].sort((a, b) => a - b);
  return { files, saved, unknownWhole, pages, whole, any: whole || pages.length > 0 };
}

export async function savedOutput(id: string, selection: Selection) {
  const [entries, legacy] = await Promise.all([historyEntries(id), legacyHistory(id)]);
  return outputHistory(entries, legacy, selection);
}

function record(meta: PixivMeta, format: string, page?: number) {
  const { id, artist, userId, title, comment, tags } = meta;
  return historyDb.add({
    pid: Number(id), user: artist, userId: Number(userId), title, comment, tags, page,
    flowSaved: { formats: page === undefined ? [format] : [], pages: page === undefined ? [] : [page] }
  });
}

export async function saveOutput(
  meta: PixivMeta, selection: Selection, configs: DownloadConfig | DownloadConfig[],
  options: { skipPages?: Set<number>; resumePages?: number[]; signal?: AbortSignal; priority?: number }
) {
  const { format, page } = selection;
  const { signal, priority, skipPages } = options;
  if (format !== 'files' || !Array.isArray(configs)) {
    await downloader.download(configs, { signal, priority });
    await record(meta, format, page);
    return;
  }

  const savedPages = new Set(options.resumePages);
  let hasCanceledPages = false;
  try {
    const results = await Promise.allSettled(configs.map(async (config, i) => {
      if (skipPages?.has(i)) return;
      if (!savedPages.has(i)) {
        await downloader.download(config, { signal, priority });
        savedPages.add(i);
      }
      await record(meta, format, i);
    }));
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failures.length) {
      hasCanceledPages = failures.some(result => isDownloadCanceled(result.reason));
      const failure = failures.find(result => !isDownloadCanceled(result.reason)) ?? failures[0];
      throw failure.reason;
    }
    await record(meta, format);
  } catch (error) {
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), {
      savedPages: [...savedPages], hasCanceledPages
    });
  }
}
