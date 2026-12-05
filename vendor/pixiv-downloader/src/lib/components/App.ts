import type { MediaMeta } from '@/sites/base/parser';
import App from './App.svelte';
import { mount, flushSync } from 'svelte';
import {
  defineBatchDownload,
  type BatchDownloadConfig,
  type BatchDownloadDefinition,
  type PageOption
} from './Downloader/useBatchDownload.svelte';
import type { TemplateData } from '@/sites/base/downloadConfig';

// Chromium content scripts have no custom-element registry in the isolated
// world. Mount the upstream Svelte component into a native shadow host.
export class PdlApp {
  readonly element = document.createElement('div');
  readonly shadowRoot = this.element.attachShadow({mode: 'open'});
  private config?: BatchDownloadConfig<any, any>;
  private batch?: BatchDownloadDefinition<any, any>;
  private component?: ReturnType<typeof App>;

  constructor(private props: {supportedTemplate: Partial<TemplateData>}) {
    this.element.dataset.pffUpstream = '';
    if (globalThis.PFFI18n) this.element.lang = globalThis.PFFI18n.locale;
    let trustedClick = false;
    this.shadowRoot.addEventListener('click', e => {
      trustedClick = e.isTrusted;
      if (trustedClick) queueMicrotask(() => { trustedClick = false; });
      // Skeleton's upload button activates its own hidden input during a
      // genuine click. All other programmatic activations are ignored.
      const internalFilePicker = e.target instanceof HTMLInputElement &&
        e.target.type === 'file' && navigator.userActivation.isActive;
      if (!e.isTrusted && !internalFilePicker) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
    for (const type of ['keydown', 'mousedown', 'pointerdown', 'submit', 'change', 'input']) {
      this.shadowRoot.addEventListener(type, e => {
        if (!e.isTrusted && !trustedClick) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }, true);
    }
  }

  initBatchDownloader<T extends MediaMeta<string | string[]>, P extends PageOption<T>>(
    config: BatchDownloadConfig<T, P>
  ): BatchDownloadDefinition<T, P> {
    this.config = config;
    return (this.batch = defineBatchDownload(config));
  }

  mount() {
    if (!this.element.isConnected) document.body.append(this.element);
    if (!this.component) {
      this.component = mount(App, {
        target: this.shadowRoot,
        props: {...this.props, downloaderConfig: this.config, useBatchDownload: this.batch}
      });
      flushSync();
    }
  }

  showSetting() { this.component?.showSetting(); }
  showBatch() { this.component?.showBatch(); }
  closePanels() { this.component?.closePanels(); }
  toast(options: Parameters<ReturnType<typeof App>['toast']>[0]) { return this.component?.toast(options); }
}
