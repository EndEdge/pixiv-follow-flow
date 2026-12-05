<script lang="ts">
  import { SlideToggle } from '@skeletonlabs/skeleton';
  import { env } from '@/lib/env';
  import { t } from '@/lib/i18n.svelte';
  import { siteFeature } from '@/lib/store/siteFeature.svelte';
  import { flowSettings } from '@/sites/pixiv/flowSettings.svelte';

  let {
    bg = 'bg-white/30 dark:bg-black/15',
    border = 'divide-y-[1px] *:border-surface-300-600-token',
    padding = 'px-4 *:py-4',
    margin = 'mt-2 *:!m-0',
    rounded = 'rounded-container-token *:!rounded-none',
    sectionSpace = `space-y-4`,
    sectionTitle = 'font-bold',
    descriptionText = 'text-sm text-surface-400',
    class: UlClass = ''
  } = $props();

  const ulClasses = $derived(
    `list *:items-center ${padding} ${margin} ${border} ${bg} ${rounded} ${UlClass}`
  );
</script>

<!-- svelte-ignore a11y_label_has_associated_control -->
<div class={sectionSpace}>
  <ul class={ulClasses}>
    <li><label class="flex items-center justify-between gap-3">{t('flow.duplicateDownloads')}
      <select class="select w-auto" name="flow-duplicates" bind:value={flowSettings.duplicates}>
        <option value="ask">{t('flow.ask')}</option><option value="skip">{t('flow.skip')}</option><option value="allow">{t('flow.saveAgain')}</option>
      </select>
    </label></li>
    <li><label class="flex items-center justify-between gap-3">{t('flow.cardBookmarkVisibility')}
      <select class="select w-auto" name="flow-bookmark-visibility" bind:value={flowSettings.bookmarkVisibility}>
        <option value="public">{t('flow.public')}</option><option value="private">{t('flow.private')}</option>
      </select>
    </label></li>

    {#if env.isPixiv() || env.isNijie()}
      <li>
        <p class="flex-auto">{t('setting.others.options.bundle_multipage_illust')}</p>
        <SlideToggle
          name="bundle-illusts"
          bind:checked={siteFeature.compressMultiIllusts!}
          size="sm"
        ></SlideToggle>
      </li>
    {/if}

    {#if env.isPixiv()}
      <li>
        <p class="flex-auto">{t('setting.others.options.bundle_manga')}</p>
        <SlideToggle name="bundle-manga" bind:checked={siteFeature.compressManga!} size="sm"
        ></SlideToggle>
      </li>
      <li>
        <div class="flex-auto">
          <p>{t('setting.others.options.like_illust_when_downloading')}</p>
          <p class={descriptionText}>
            {t('setting.others.options.option_does_not_apply_to_batch_download')}
          </p>
        </div>
        <SlideToggle
          name="like-illust"
          bind:checked={siteFeature.likeIllustWhenDownloading!}
          size="sm"
        ></SlideToggle>
      </li>
    {/if}

    {#if siteFeature.addBookmark !== null}
      <li class="flex-col !items-stretch">
        <div class="flex items-center">
          <div class="flex-auto">
            <p>{t('setting.others.options.add_bookmark_when_downloading')}</p>
            <p class={descriptionText}>
              {t('setting.others.options.option_does_not_apply_to_batch_download')}
            </p>
          </div>
          <SlideToggle name="add-bookmark" bind:checked={siteFeature.addBookmark!} size="sm"
          ></SlideToggle>
        </div>

        {#if siteFeature.addBookmark && (env.isPixiv() || env.isNijie())}
          <ul class="list {border} {rounded} [&:not(:last-child)]:*:py-4 [&:last-child]:*:pt-4">
            <li><label class="flex items-center justify-between gap-3">{t('flow.downloadBookmarkVisibility')}
              <select class="select w-auto" name="flow-download-bookmark-visibility" bind:value={flowSettings.downloadBookmarkVisibility}>
                <option value="default">{t('flow.useArtworkRating')}</option><option value="private">{t('flow.alwaysPrivate')}</option>
              </select>
            </label></li>
            <li>
              <label class="label flex flex-grow items-center justify-center">
                <p class="flex-auto">{t('setting.others.options.add_bookmark_with_tags')}</p>
                <SlideToggle
                  name="bookmark-with-tags"
                  bind:checked={siteFeature.bookmarkWithTags!}
                  size="sm"
                ></SlideToggle>
              </label>
            </li>

            {#if env.isPixiv()}
              <li>
                <label class="label flex flex-grow items-center justify-center">
                  <p class="flex-auto">{t('setting.others.options.add_bookmark_private_r18')}</p>
                  <SlideToggle
                    name="private-bookmark-if-r18"
                    bind:checked={siteFeature.privateBookmarkIfR18!}
                    size="sm"
                  ></SlideToggle>
                </label>
              </li>
            {/if}
          </ul>
        {/if}
      </li>
    {/if}
  </ul>

  {#if env.isPixiv()}
    <section>
      <p class={sectionTitle}>{t('flow.experimentalFeatures')}</p>
      <ul class={ulClasses}>
        <li>
          <div class="flex-auto">
            <p>{t('flow.pixivGlow')}</p>
            <p class="{descriptionText} !text-error-500">
              {t('flow.pixivGlowHint')}
            </p>
          </div>
          <SlideToggle name="mix-effect" bind:checked={siteFeature.mixSeasonalEffect!} size="sm"
          ></SlideToggle>
        </li>
      </ul>
    </section>
  {/if}
</div>
