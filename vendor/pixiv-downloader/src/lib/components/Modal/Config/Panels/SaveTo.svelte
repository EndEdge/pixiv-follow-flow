<script lang="ts">
  import { unsafeWindow } from '$';
  import check from '@/assets/check.svg?src';
  import fileSvg from '@/assets/file.svg?src';
  import { RadioGroup, RadioItem, SlideToggle } from '@skeletonlabs/skeleton';
  import { env } from '@/lib/env';
  import { downloader } from '@/lib/downloader';
  import { getContext, tick } from 'svelte';
  import type { TemplateData } from '@/sites/base/downloadConfig';
  import { t } from '@/lib/i18n.svelte';
  import { downloadSetting, normalizeDirectoryTemplate } from '@/lib/store/downloadSetting.svelte';
  import { flowSettings } from '@/sites/pixiv/flowSettings.svelte';
  import DirectoryTemplate from './DirectoryTemplate.svelte';
  import { FilenameConflictAction } from '@/lib/downloader/fileSaveAdapters/fileSystemAccess';
  import { PixivTagLocale, siteFeature } from '@/lib/store/siteFeature.svelte';
  import { liveQuery } from 'dexie';
  import { historyDb } from '@/lib/db';

  let {
    bg = 'bg-white/30 dark:bg-black/15',
    border = 'divide-y-[1px] *:border-surface-300-600-token',
    padding = 'px-4 *:py-4',
    margin = 'mt-2 *:!m-0',
    rounded = 'rounded-container-token *:!rounded-none',
    sectionSpace = `space-y-4`,
    sectionTitle = 'font-bold',
    class: UlClass = '',

    templates = getContext('supportedTemplate') as Partial<TemplateData>,
    descriptionText = 'text-sm text-surface-400'
  } = $props();

  const ulClasses = $derived(
    `list *:items-center ${padding} ${margin} ${border} ${bg} ${rounded} ${UlClass}`
  );

  let filenameRef: HTMLInputElement;

  let filename = $state(downloadSetting.filenameTemplate);

  const directoryHandleStore = liveQuery(
    async () => (await historyDb.getDirectoryHandle())?.name ?? ''
  );
  const r18DirectoryHandleStore = liveQuery(
    async () => (await historyDb.getDirectoryHandle('pixiv-r18'))?.name ?? ''
  );
  let updatingR18Folder = $state(false);
  let r18FolderError = $state('');

  async function updateR18Folder(action: 'pick' | 'clear') {
    if (updatingR18Folder) return;
    updatingR18Folder = true;
    r18FolderError = '';
    try {
      if (action === 'pick') {
        const handle = await unsafeWindow.showDirectoryPicker({ id: 'pff-r18-folder', mode: 'readwrite' });
        await historyDb.setDirectoryHandle(handle, 'pixiv-r18');
      } else {
        await historyDb.clearR18DirectoryHandle();
      }
    } catch (error) {
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return;
      const reason = error instanceof Error ? error.message : String(error);
      r18FolderError = t('flow.adultFolderUpdateFailed', {error:reason});
    } finally {
      updatingR18Folder = false;
    }
  }

  async function resetFilename() {
    filename = downloadSetting.filenameTemplate;

    await tick();
    const pos = filename.length;
    filenameRef.focus();
    filenameRef.setSelectionRange(pos, pos);
  }

  async function updatefsaDir() {
    downloader.updateDirHandle();
  }

  function insertFilenameTemplateAtCursor(template: string) {
    return async () => {
      const start = filenameRef.selectionStart!;
      const end = filenameRef.selectionEnd!;
      filename = filename.slice(0, start) + template + filename.slice(end);

      await tick();
      const newStart = start + template.length;
      filenameRef.focus();
      filenameRef.setSelectionRange(newStart, newStart);
    };
  }

  const filenameBtnDisabled = $derived(filename === downloadSetting.filenameTemplate);

  const directoryPlaceholder = $derived(
    downloadSetting.isSubpathSupported
      ? t('setting.save_to.placeholder.sub_directory_unused')
      : env.isViolentmonkey()
        ? t('setting.save_to.placeholder.vm_not_supported')
        : t('setting.save_to.placeholder.need_browser_api')
  );
</script>

<div class={sectionSpace}>
  <section>
    <p class={sectionTitle}>{t('setting.save_to.label.directory')}</p>

    <ul class={ulClasses}>
      <li class=" flex-col gap-3">
        <DirectoryTemplate name="directory-template" label={t('setting.save_to.label.directory')}
          value={downloadSetting.directoryTemplate} placeholder={directoryPlaceholder}
          disabled={!downloadSetting.isSubpathSupported} {templates}
          onapply={(template) => downloadSetting.setDirectoryTemplate(template)} />
      </li>

      {#if env.isPixiv()}
        <li>
          <div class="flex-auto">
            <p>{t('flow.separateAdultDirectory')}</p>
            <p class={descriptionText}>{t('flow.adultDirectoryDescription')}</p>
          </div>
          <SlideToggle size="sm" name="r18-directory-enable" label={t('flow.separateAdultDirectory')}
            disabled={!downloadSetting.isSubpathSupported && !env.isFileSystemAccessAvaliable()}
            bind:checked={flowSettings.useR18Directory} />
        </li>
        {#if flowSettings.useR18Directory}
          {#if env.isFileSystemAccessAvaliable()}
            <li class="flex-wrap gap-2">
              <div class="min-w-0 flex-auto">
                <p>{t('flow.adultFolder')}</p>
                <p class={descriptionText}>{$r18DirectoryHandleStore || t('flow.defaultDownloadFolder')}</p>
              </div>
              {#if $r18DirectoryHandleStore}
                <button type="button" name="r18-directory-clear" class="btn btn-sm variant-soft"
                  disabled={updatingR18Folder} onclick={() => updateR18Folder('clear')}>{t('flow.restoreDefaults')}</button>
              {/if}
              <button type="button" name="r18-directory-pick" class="btn btn-sm variant-filled"
                disabled={updatingR18Folder} onclick={() => updateR18Folder('pick')}>{t('flow.chooseAdultFolder')}</button>
              {#if r18FolderError}
                <p role="status" class="w-full text-sm text-error-600-300-token">{r18FolderError}</p>
              {/if}
            </li>
          {/if}
          <li class="flex-col gap-3">
            <DirectoryTemplate name="r18-directory-template" label={t('flow.adultDirectoryTemplate')}
              value={flowSettings.r18DirectoryTemplate} placeholder={t('flow.directFolderHint')}
              disabled={!downloadSetting.isSubpathSupported && !$r18DirectoryHandleStore} {templates}
              onapply={(template) => { flowSettings.r18DirectoryTemplate = normalizeDirectoryTemplate(template); }} />
          </li>
        {/if}
      {/if}

      <li>
        <div class="flex-auto">
          <p>{t('setting.save_to.options.use_fsa')}</p>
          <p class={descriptionText}>{t('setting.save_to.options.use_fsa_description')}</p>
        </div>
        <SlideToggle
          size="sm"
          name="fsa-enable"
          label={t('setting.save_to.options.use_fsa')}
          disabled={!env.isFileSystemAccessAvaliable()}
          bind:checked={downloadSetting.useFileSystemAccessApi}
        ></SlideToggle>
      </li>

      {#if downloadSetting.useFileSystemAccessApi}
        <li>
          <p class="flex-auto">{t('setting.save_to.options.fsa_directory')}</p>

          <span class="text-sm italic">{$directoryHandleStore}</span>
          <button class="btn btn-sm variant-filled" onclick={updatefsaDir}
            >{t('setting.save_to.button.choose_fsa_directory')}</button
          >
        </li>

      {/if}
        <li>
          <p class="flex-auto">{t('setting.save_to.options.fsa_filename_conflict')}</p>
          <RadioGroup class="shrink-0">
            <RadioItem
              name="FilenameConflictAction"
              class="text-sm"
              bind:group={downloadSetting.filenameConflictAction}
              value={FilenameConflictAction.UNIQUIFY}
              >{t('setting.save_to.radio.filename_conflict_option_uniquify')}</RadioItem
            >
            <RadioItem
              name="FilenameConflictAction"
              class="text-sm"
              bind:group={downloadSetting.filenameConflictAction}
              value={FilenameConflictAction.OVERWRITE}
              >{t('setting.save_to.radio.filename_conflict_option_overwrite')}</RadioItem
            >
            <RadioItem
              name="FilenameConflictAction"
              class="text-sm"
              bind:group={downloadSetting.filenameConflictAction}
              value={FilenameConflictAction.PROMPT}
              >{t('setting.save_to.radio.filename_conflict_option_prompt')}</RadioItem
            >
          </RadioGroup>
        </li>
    </ul>
  </section>

  <section>
    <p class={sectionTitle}>{t('setting.save_to.label.filename')}</p>

    <ul class={ulClasses}>
      <li class=" flex-col gap-3">
        <div class="input-group input-group-divider grid-cols-[auto_1fr_auto]">
          <button
            type="button"
            class="[&:not([disabled])]:variant-soft-primary"
            disabled={filenameBtnDisabled}
            onclick={resetFilename}
          >
            <i class=" w-6 fill-current">
              {@html fileSvg}
            </i>
          </button>

          <input
            type="text"
            required
            placeholder={t('setting.save_to.placeholder.filename_requried')}
            bind:this={filenameRef}
            bind:value={filename}
          />

          <button
            type="button"
            class="variant-soft-surface dark:variant-fill-surface [&:not([disabled])]:variant-soft-primary"
            disabled={filenameBtnDisabled}
            onclick={() => (filename = downloadSetting.setFilenameTemplate(filename))}
          >
            <i class=" w-6 fill-current">
              {@html check}
            </i>
          </button>
        </div>

        <div class=" flex flex-wrap self-start gap-y-1 gap-x-2">
          {#each Object.entries(templates) as [template, description]}
            <button
              class="chip variant-soft hover:variant-filled"
              onclick={insertFilenameTemplateAtCursor(`{${template}}`)}
            >
              <span>{description}</span>
            </button>
          {/each}
        </div>
      </li>

      {#if env.isPixiv()}
        <li>
          <div class="flex-auto">
            <p>{t('setting.save_to.options.tag_language')}</p>
            <p class={descriptionText}>{t('setting.save_to.options.tag_language_tips')}</p>
          </div>

          <RadioGroup class=" shrink-0">
            <RadioItem
              name="tagLang"
              class="text-sm"
              bind:group={siteFeature.tagLocale}
              value={PixivTagLocale.JAPANESE}>日本語</RadioItem
            >
            <RadioItem
              name="tagLang"
              class="text-sm"
              bind:group={siteFeature.tagLocale}
              value={PixivTagLocale.CHINESE}>简中</RadioItem
            >
            <RadioItem
              name="tagLang"
              class="text-sm"
              bind:group={siteFeature.tagLocale}
              value={PixivTagLocale.TRADITIONAL_CHINESE}>繁中</RadioItem
            >
            <RadioItem
              name="tagLang"
              class="text-sm"
              bind:group={siteFeature.tagLocale}
              value={PixivTagLocale.ENGLISH}>En</RadioItem
            >
          </RadioGroup>
        </li>
      {/if}
    </ul>
  </section>
</div>
