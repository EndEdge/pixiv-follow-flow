import { t } from '@/lib/i18n.svelte';
import { FlowPixiv, type CardDownload } from './sites/pixiv/flow';
import { clientSetting } from './lib/store/clientSetting.svelte';
import { migrateSettings } from './extension-migrate';
import { watchOutputHistory, type CardHistory } from './sites/pixiv/flowHistory';
import type { IllustType } from './sites/pixiv/types';

const host = globalThis as any;
const namespace = host.PFF ??= {};
const isActivePage = () => namespace.routes.active(new URL(location.href));
let instance: FlowPixiv | undefined;
let startup: Promise<FlowPixiv> | undefined;

async function ready() {
  if (!isActivePage()) throw new Error(t('flow.requiresArtworkFeed'));
  if (!startup) {
    startup = (async () => {
      const firstUse = clientSetting.version === null;
      instance = new FlowPixiv();
      await migrateSettings(firstUse);
      await instance.mountPanel();
      instance.setActive(isActivePage());
      return instance;
    })().catch(error => { startup = undefined; throw error; });
  }
  return startup;
}
function artworkId(value: unknown) {
  if (!/^\d+$/.test(String(value))) throw new Error(t('flow.invalidArtworkId'));
  return String(value);
}
const updateRoute = () => { if (instance) instance.setActive(isActivePage()); };
window.addEventListener('popstate', updateRoute);
(window as any).navigation?.addEventListener('currententrychange', updateRoute);

namespace.upstream = {
  ready,
  watchHistory(id: string, type: IllustType, count: number, callback: (state: CardHistory) => void) {
    let disposed = false;
    let stop: (() => void) | undefined;
    ready().then(() => {
      if (!disposed) stop = watchOutputHistory(artworkId(id), type, count, callback);
    }).catch(error => { if (!disposed) console.warn('Pixiv download history', error); });
    return () => { disposed = true; stop?.(); };
  },
  async openSettings() { (await ready()).showSettings(); },
  async openBatch() { (await ready()).showBatchPanel(); },
  async bookmark(id: string, visibility?: 'public' | 'private') {
    return (await ready()).bookmark(artworkId(id), visibility);
  },
  async unbookmark(id: string) {
    return (await ready()).unbookmark(artworkId(id));
  },
  async like(id: string) {
    return (await ready()).like(artworkId(id));
  },
  async download(id: string, options: CardDownload = {}) {
    return (await ready()).downloadCard(artworkId(id), options);
  }
};
