<script lang="ts">
  import { fly, slide } from 'svelte/transition';
  import {
    Accordion,
    AccordionItem,
    TabGroup,
    Tab,
    InputChip,
    RadioGroup,
    RadioItem,
    ProgressBar,
    SlideToggle
  } from '@skeletonlabs/skeleton';
  import { logger } from '@/lib/logger';

  import downloadSvg from '@/assets/download.svg?src';
  import stopSvg from '@/assets/close.svg?src';
  import playSvg from '@/assets/play-circle-outline.svg?src';
  import stopOutLineSvg from '@/assets/stop-circle-outline.svg?src';

  import {
    type BatchDownloadConfig,
    type BatchDownloadDefinition,
    type PageOption
  } from './useBatchDownload.svelte';
  import type { MediaMeta } from '@/sites/base/parser';
  import { t } from '@/lib/i18n.svelte';
  import { inputValidation } from '../Actions/inputValidation.svelte';
  import { batchDownloaderStore } from '@/lib/store/batchDownloader.svelte';
  import { ReactiveValue } from '@/lib/reactiveValue.svelte';
  import {
    EVENT_FILE_HANDLE_NOT_FOUND,
    type FileHandleNotFoundEventDetail
  } from '@/lib/globalEvents';
  import { untrack } from 'svelte';
  import { InvalidPostError } from '@/lib/error';

  interface Props {
    downloaderConfig: BatchDownloadConfig<MediaMeta<string | string[]>>;
    useBatchDownload: BatchDownloadDefinition<MediaMeta<string | string[]>>;
  }

  type FunctionKeys<T> = {
    [K in keyof T]: T[K] extends Function ? K : never;
  }[keyof T];

  let { downloaderConfig, useBatchDownload }: Props = $props();

  const {
    artworkCount,
    successd,
    failed,
    excluded,
    downloading,
    log,
    hasTask,
    batchDownload,
    abort,
    getConcurrency,
    setConcurrency
  } = useBatchDownload();

  const reactiveUrl = new ReactiveValue(
    () => location.href,
    (update) => {
      if ('navigation' in window) {
        let prevUrl: string;
        let nextUrl: string;

        //@ts-expect-error navigation
        navigation.addEventListener('navigatesuccess', () => {
          // avoid updating when navigating to the same URL.
          prevUrl !== nextUrl && update();
        });

        //@ts-expect-error navigation
        navigation.addEventListener('navigate', (evt) => {
          prevUrl = location.href;
          nextUrl = evt.destination.url;
        });
      } else {
        const rewrite = (type: FunctionKeys<History>) => {
          const oriHistory = history[type];
          return function (this: History, ...args: any[]) {
            const currentUrl = location.href;
            const res = oriHistory.apply(this, args);
            const navigateUrl = location.href;

            currentUrl !== navigateUrl && update();

            return res;
          };
        };

        history.pushState = rewrite('pushState');
        history.replaceState = rewrite('replaceState');
      }
    }
  );

  initFilterStore();

  // dom binding
  let panel = $state<HTMLDivElement>();

  let fileHandleNotFoundTasks = $state<FileHandleNotFoundEventDetail[]>([]);


  let menuTabSet: number = $state(0);

  let showMenu = $state(false);
  $effect(() => {
    const surface = panel;
    if (!showMenu || !surface) return;
    const origin = document.activeElement as HTMLElement | null;
    surface.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true});
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(surface)) showMenu = false;
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); showMenu = false; }
    };
    document.addEventListener('pointerdown', outside, true);
    surface.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      surface.removeEventListener('keydown', keyboard);
      const shadow = surface.getRootNode() as ShadowRoot;
      if (origin?.isConnected && (surface.contains(shadow.activeElement) || document.activeElement === document.body)) {
        origin.focus({preventScroll:true});
      }
    };
  });

  const batchDownloadEntries:
    | [string, PageOption<MediaMeta<string | string[]>>['string']][]
    | null = $derived.by(() => {
    if (!downloaderConfig) return null;

    const url = reactiveUrl.current;
    logger.info('Navigating to ', url);

    const { pageOption } = downloaderConfig;
    const generatorOptionEntries: [string, PageOption<MediaMeta<string | string[]>>['string']][] =
      [];

    for (const key in pageOption) {
      const item = pageOption[key];
      const { match: matchPattern } = item;

      if (typeof matchPattern === 'string') {
        url.match(matchPattern) && generatorOptionEntries.push([key, item]);
      } else if (typeof matchPattern === 'function') {
        matchPattern(url) && generatorOptionEntries.push([key, item]);
      } else {
        matchPattern.test(url) && generatorOptionEntries.push([key, item]);
      }
    }

    if (generatorOptionEntries.length) {
      return generatorOptionEntries;
    }

    return null;
  });

  const showDownloader = $derived(downloading.current || !!batchDownloadEntries);

  const processed = $derived(
    successd.current.length + failed.current.length + excluded.current.length
  );

  const downloadProgress = $derived(
    artworkCount.current ? (processed / artworkCount.current) * 100 : undefined
  );

  const downloadResult = $derived(
    !downloading.current && artworkCount.current
      ? t('flow.batchResult', {completed:successd.current.length, failed:failed.current.length, excluded:excluded.current.length})
      : ''
  );

  // Close the panel when leaving supported routes.
  $effect(() => {
    if (!showDownloader) showMenu = false;
  });

  // alert before unload while downloading
  $effect(() => {
    if (downloading.current) {
      globalThis.addEventListener('beforeunload', beforeUnloadHandler);
    } else {
      globalThis.removeEventListener('beforeunload', beforeUnloadHandler);
    }
  });

  $effect(() => {
    if (downloading.current) {
      globalThis.addEventListener(EVENT_FILE_HANDLE_NOT_FOUND, fileHandleNotFoundHandler);
    } else {
      globalThis.removeEventListener(EVENT_FILE_HANDLE_NOT_FOUND, fileHandleNotFoundHandler);
      untrack(() => {
        if (fileHandleNotFoundTasks.length !== 0) {
          fileHandleNotFoundTasks.forEach((detail) => detail.abort());
          fileHandleNotFoundTasks = [];
          setConcurrency();
        }
      });
    }
  });

  function initFilterStore() {
    if (batchDownloaderStore.selectedFilters === null) {
      batchDownloaderStore.selectedFilters = downloaderConfig.filterOption.filters
        .filter((filter) => filter.checked)
        .map((filter) => filter.id);
    }
  }

  function beforeUnloadHandler(evt: BeforeUnloadEvent) {
    evt.preventDefault();
    // Included for legacy support, e.g. Chrome/Edge < 119
    evt.returnValue = true;
  }

  function fileHandleNotFoundHandler(evt: Event) {
    if (!downloading.current) return;

    const customEvent = evt as CustomEvent<FileHandleNotFoundEventDetail>;
    const { signal } = customEvent.detail;

    if (!signal || !hasTask(signal)) return;

    fileHandleNotFoundTasks.push(customEvent.detail);
    setConcurrency(getConcurrency() + 1);
  }

  export function togglePanel(open?: boolean) { showMenu = open ?? !showMenu; }

  function startDownload(id: string) {
    return (batchDownload as any)(id).catch(logger.error);
  }
</script>

{#if showMenu && showDownloader}
  <div
    bind:this={panel}
    tabindex="-1"
    transition:fly={{ x: 50, opacity: 0 }}
    data-theme="skeleton"
    role="dialog" aria-label={t('flow.batchDownload')}
    style="max-height: calc(100dvh - 32px); max-width: calc(100vw - 32px); overflow: auto"
    class="pff-download-panel card px-4 pb-4 fixed right-4 top-20 w-[600px] *:text-sm shadow-xl bg-scroll"
  >
    <div class="flex justify-end pt-2"><button class="btn btn-sm" onclick={() => togglePanel(false)} aria-label={t('flow.closeBatchDownload')}>{t('flow.close')}</button></div>
    {#if !downloading.current}
      <div class="downloader-filter">
        <TabGroup regionList="text-surface-700-200-token" class="text-sm">
          <Tab bind:group={menuTabSet} name="category" value={0}
            >{t('downloader.category.tab_name')}</Tab
          >
          {#if !!downloaderConfig.filterOption.enableTagFilter}
            <Tab bind:group={menuTabSet} name="tag_filter" value={1}
              >{t('downloader.tag_filter.tab_name')}</Tab
            >
          {/if}
          <Tab bind:group={menuTabSet} name="tag_filter" value={2}
            >{t('downloader.others.tab_name')}</Tab
          >

          <svelte:fragment slot="panel">
            {#if menuTabSet === 0}
              {#if downloaderConfig.filterOption.filters.length}
                <div class="flex justify-end items-center my-4">
                  <div class="btn-group w-full">
                    {#each downloaderConfig.filterOption.filters as { id, name }}
                      <label
                        class="btn !py-2 rounded-none !transform-none cursor-pointer variant-soft-surface has-[:checked]:!variant-filled-primary text-sm w-full"
                      >
                        <!-- NOTE: Don't use `hidden` as it prevents `required` from operating -->
                        <div class="w-0 h-0 overflow-hidden hidden">
                          <input
                            type="checkbox"
                            bind:group={batchDownloaderStore.selectedFilters}
                            value={id}
                          />
                        </div>
                        <div class="!m-0">{typeof name === 'function' ? name() : name}</div>
                      </label>
                    {/each}
                  </div>
                </div>
              {/if}

              <div class="flex justify-between items-center my-4 gap-4">
                <div class="flex-grow w-full">
                  <RadioGroup
                    regionLabel="text-surface-700-200-token"
                    active="variant-filled-primary"
                    background="bg-surface-400/20 dark:bg-surface-500/20"
                    border=""
                    display="flex"
                  >
                    <RadioItem
                      class="text-sm !py-[7px]"
                      bind:group={batchDownloaderStore.downloadAllPages}
                      name="justify"
                      value={true}>{t('downloader.category.filter.download_all_pages')}</RadioItem
                    >
                    <RadioItem
                      class="text-sm !py-[7px]"
                      bind:group={batchDownloaderStore.downloadAllPages}
                      name="justify"
                      value={false}
                      >{t('downloader.category.filter.download_selected_pages')}</RadioItem
                    >
                  </RadioGroup>
                </div>

                <div class="flex justify-between items-center gap-4 w-full">
                  <label
                    class="input-group input-group-divider flex [&>input]:!min-w-0 [&>input]:!border-transparent border-surface-400/20 dark:border-surface-500/20 bg-surface-400/20 dark:bg-surface-500/20"
                  >
                    <div class="input-group-shim !px-1 flex-none">
                      <i class="w-6 fill-current">
                        {@html playSvg}
                      </i>
                    </div>
                    <input
                      class="w-20 pr-0 text-surface-700-200-token text-sm"
                      type="number"
                      min="1"
                      step="1"
                      required
                      disabled={batchDownloaderStore.downloadAllPages}
                      use:inputValidation={{
                        get() {
                          return batchDownloaderStore.pageStart;
                        },
                        set(v) {
                          batchDownloaderStore.pageStart = v;
                        }
                      }}
                    />
                  </label>

                  <label
                    class="input-group input-group-divider flex [&>input]:!min-w-0 [&>input]:!border-transparent border-surface-400/20 dark:border-surface-500/20 bg-surface-400/20 dark:bg-surface-500/20"
                  >
                    <div class="input-group-shim !px-1 flex-none">
                      <i class="w-6 fill-current">
                        {@html stopOutLineSvg}
                      </i>
                    </div>
                    <input
                      class="w-20 pr-0 text-surface-700-200-token text-sm"
                      type="number"
                      min="1"
                      step="1"
                      required
                      disabled={batchDownloaderStore.downloadAllPages}
                      use:inputValidation={{
                        get() {
                          return batchDownloaderStore.pageEnd;
                        },
                        set(v) {
                          batchDownloaderStore.pageEnd = v;
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            {:else if menuTabSet === 1}
              <InputChip
                bind:value={batchDownloaderStore.blacklistTag}
                allowUpperCase
                name="blacklist"
                chips="variant-filled-primary"
                placeholder={t('downloader.tag_filter.placeholder.blacklist_tag')}
              />
              <InputChip
                bind:value={batchDownloaderStore.whitelistTag}
                allowUpperCase
                name="whitelist"
                chips="variant-filled-primary"
                placeholder={t('downloader.tag_filter.placeholder.whitelist_tag')}
                class="my-4"
              />
            {:else if menuTabSet === 2}
              <div class="flex justify-between items-center text-base text-surface-700-200-token">
                <p>{t('downloader.others.options.retry_failed')}</p>
                <SlideToggle
                  size="sm"
                  name="download-retry"
                  bind:checked={batchDownloaderStore.retryFailed}
                ></SlideToggle>
              </div>
            {/if}
          </svelte:fragment>
        </TabGroup>
        <hr class="!border-t-1 my-4" />
      </div>
    {/if}

    <div class="flex flex-col relative mt-4 gap-4">
      {#if !downloading.current}
        <div
          class="flex justify-end flex-grow w-full gap-4"
        >
          <div
            class="flex flex-grow flex-col justify-between overflow-hidden text-surface-700-200-token"
          >
            <p class="truncate">
              {downloadResult}
            </p>
            <p class="break-words" class:text-error-500={log.current?.type === 'Error'}>
              {log.current?.message ?? ''}
            </p>
          </div>

          {#if batchDownloadEntries && batchDownloadEntries.length > 1}
            <div class=" flex-none btn-group self-start">
              {#each batchDownloadEntries as [id, item]}
                {#if 'fn' in item}
                  <button
                    class="btn rounded-none !transform-none !variant-filled-primary"
                    onclick={() => {
                      startDownload(id);
                    }}
                  >
                    <i class="w-5">
                      {@html downloadSvg}
                    </i>
                    <span>{typeof item.name === 'function' ? item.name() : item.name}</span>
                  </button>
                {/if}
              {/each}
            </div>
          {:else if batchDownloadEntries && 'fn' in batchDownloadEntries[0][1]}
            <button
              class="btn variant-filled-primary self-start"
              onclick={() => {
                startDownload(batchDownloadEntries?.[0][0] ?? '');
              }}
            >
              <i class="w-5">
                {@html downloadSvg}
              </i>
              <span
                >{typeof batchDownloadEntries[0][1].name === 'function'
                  ? batchDownloadEntries[0][1].name()
                  : batchDownloadEntries[0][1].name}</span
              >
            </button>
          {/if}
        </div>
      {:else}
        <div
          class="flex flex-grow w-full gap-6 items-center"
        >
          <div class="flex flex-grow flex-col justify-between h-full overflow-hidden">
            <ProgressBar
              height="h-4"
              rounded="rounded-md"
              meter="bg-primary-500"
              track="bg-primary-500/30"
              max={100}
              value={downloadProgress}
            />
            <div class="flex items-center justify-between gap-4 basis-0 text-surface-700-200-token">
              <p class="truncate" class:text-error-500={log.current?.type === 'Error'}>
                {log.current?.message ?? ''}
              </p>
              <p class=" flex-none">
                {artworkCount.current ? `${processed} / ${artworkCount.current}` : ''}
              </p>
            </div>
          </div>

          <button
            class="btn variant-filled-primary"
            onclick={() => {
              abort();
            }}
          >
            <i class="w-5">
              {@html stopSvg}
            </i>
            <span>{t('downloader.download_type.stop')}</span>
          </button>
        </div>
      {/if}
    </div>

    {#if fileHandleNotFoundTasks.length}
      <div transition:slide={{ duration: 250 }} class="text-surface-700-200-token mt-4">
        <h3 class="text-sm">{t('downloader.file_handle_not_found.title')}</h3>
        <ul
          class="relative list px-4 *:py-2 mt-2 bg-white/30 dark:bg-black/15 rounded-container-token *:!rounded-none max-h-80 scrollbar-track-transparent scrollbar-thumb-slate-400/50 scrollbar-corner-transparent scrollbar-thin overflow-y-auto divide-y-[1px] *:border-surface-300-600-token"
          style="scrollbar-gutter: stable"
        >
          {#each fileHandleNotFoundTasks as task, i (task)}
            {@const filenameIndex = task.path.lastIndexOf('/')}
            {@const hasSubpath = filenameIndex !== -1}
            <li transition:slide={{ duration: 250 }}>
              <div class="flex-1 flex flex-col overflow-hidden">
                <span class="text-base truncate"
                  >{hasSubpath ? task.path.slice(filenameIndex + 1) : task.path}</span
                >
                <span class="text-sm text-surface-400 truncate"
                  >{hasSubpath ? task.path.slice(0, filenameIndex) : ''}</span
                >
              </div>
              <div>
                <button
                  class="btn variant-soft-surface"
                  onclick={() => {
                    task.abort();
                    fileHandleNotFoundTasks.splice(i, 1);
                    setConcurrency(getConcurrency() - 1);
                  }}>{t('downloader.file_handle_not_found.button.cancel')}</button
                >
                <button
                  class="btn variant-soft-primary"
                  onclick={async () => {
                    await task.getFileHandle();
                    fileHandleNotFoundTasks.splice(i, 1);
                    setConcurrency(getConcurrency() - 1);
                  }}>{t('downloader.file_handle_not_found.button.save')}</button
                >
              </div>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if !downloading.current && failed.current.length}
      {@const invalidIdFirst = failed.current.toSorted((item) =>
        item.reason instanceof InvalidPostError ? -1 : 1
      )}
      <Accordion class="text-surface-700-200-token mt-4">
        <AccordionItem class="bg-white/30 dark:bg-black/15 rounded-container-token">
          {#snippet lead()}
            <span class="badge variant-soft-error">{invalidIdFirst.length}</span>
          {/snippet}
          {#snippet summary()}
            {t('downloader.failed_downloads')}
          {/snippet}
          {#snippet content()}
            <ul
              class="list max-h-80 scrollbar-track-transparent scrollbar-thumb-slate-400/50 scrollbar-corner-transparent scrollbar-thin overflow-y-auto"
              style="scrollbar-gutter: stable"
            >
              {#each invalidIdFirst as item (item)}
                <li>
                  <span class="flex-[0_0_20%] truncate">{item.id}</span>
                  <span class="text-error-400">{item.reason}</span>
                </li>
              {/each}
            </ul>
          {/snippet}
        </AccordionItem>
      </Accordion>
    {/if}
  </div>
{/if}

<style>
  .pff-download-panel { left:50%; right:auto; top:16px; translate:-50% 0; background:#fff; color:#0f1419; border:1px solid #cfd9de; border-radius:16px; }
  :global(.dark) .pff-download-panel { background:#000; color:#e7e9ea; border-color:#2f3336; }
</style>
