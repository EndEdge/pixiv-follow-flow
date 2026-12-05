import { createPersistedStore } from '@/lib/store/storage.svelte';

export const flowSettings = createPersistedStore<{
  duplicates: 'ask' | 'skip' | 'allow';
  bookmarkVisibility: 'public' | 'private';
  downloadBookmarkVisibility: 'default' | 'private';
  useR18Directory: boolean;
  r18DirectoryTemplate: string;
}>('pff-card-preferences', {
  duplicates: 'ask', bookmarkVisibility: 'public', downloadBookmarkVisibility: 'default',
  useR18Directory: false, r18DirectoryTemplate: 'Pixiv/R-18/{artist}'
});
