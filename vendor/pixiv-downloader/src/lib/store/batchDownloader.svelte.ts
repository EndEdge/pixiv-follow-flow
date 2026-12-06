import { createPersistedStore } from './storage.svelte';
import { readStoredObject } from '../util';

export type BatchDownloaderState = {
  selectedFilters: string[] | null;
  blacklistTag: string[];
  whitelistTag: string[];
  downloadAllPages: boolean;
  pageStart: number;
  pageEnd: number;
  retryFailed: boolean;
};

const legacyStore = readStoredObject<BatchDownloaderState>('pdl-downloader_option');
localStorage.removeItem('pdl-downloader_option');

export const batchDownloaderStore = createPersistedStore<BatchDownloaderState>(
  'pdl-batch-downloader',
  {
    selectedFilters: legacyStore.selectedFilters ?? null,
    blacklistTag: legacyStore.blacklistTag ?? [],
    whitelistTag: legacyStore.whitelistTag ?? [],
    downloadAllPages: legacyStore.downloadAllPages ?? true,
    pageStart: legacyStore.pageStart ?? 1,
    pageEnd: legacyStore.pageEnd ?? 1,
    retryFailed: legacyStore.retryFailed ?? false
  }
);
