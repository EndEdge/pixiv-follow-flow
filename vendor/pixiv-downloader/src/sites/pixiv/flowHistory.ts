import { liveQuery } from 'dexie';
import { toStore } from 'svelte/store';
import { historyEntries, legacyHistory, outputHistory, outputSelection, type LegacyHistory } from './flowDownload';
import type { IllustType } from './types';

export type CardHistory = Omit<ReturnType<typeof outputHistory>, 'files'>;

export function watchOutputHistory(id: string, type: IllustType, count: number, callback: (state: CardHistory) => void) {
  let entries: Awaited<ReturnType<typeof historyEntries>> | undefined;
  let legacy: LegacyHistory | undefined;
  let selection = outputSelection(type, count);
  let legacyRequest = 0;
  function publish() {
    if (!entries || !legacy) return;
    const { saved, pages, any, whole, unknownWhole } = outputHistory(entries, legacy, selection);
    callback({ saved, pages, any, whole, unknownWhole });
  }
  function refreshLegacy() {
    const request = ++legacyRequest;
    legacyHistory(id).catch(() => undefined).then(result => {
      if (request !== legacyRequest) return;
      legacy = result ?? {};
      publish();
    });
  }
  function storageChanged(changes: Record<string, unknown>, area: string) {
    if (area === 'local' && 'pffIgnoreLegacyHistory' in changes) refreshLegacy();
  }
  const storage = (globalThis as any).chrome.storage.onChanged;
  storage.addListener(storageChanged);
  refreshLegacy();
  const query = liveQuery(() => historyEntries(id)).subscribe({
    next(value) { entries = value; publish(); },
    error(reason) { console.warn('Pixiv download history', reason); }
  });
  const stopSettings = toStore(() => outputSelection(type, count)).subscribe(value => {
    selection = value;
    publish();
  });
  return () => {
    legacyRequest++;
    storage.removeListener(storageChanged);
    stopSettings();
    query.unsubscribe();
  };
}
