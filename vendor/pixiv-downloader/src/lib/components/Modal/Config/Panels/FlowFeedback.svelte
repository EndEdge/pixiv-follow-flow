<script lang="ts">
  import { t } from '@/lib/i18n.svelte';
  import { projectIssues, projectRepository, upstreamRepository } from '@/lib/project';

  let { bg = '' }: { bg?: string } = $props();
</script>

<div class="space-y-6 leading-relaxed rounded-container-token p-4 {bg}">
  <section class="space-y-2">
    <h4 class="font-bold">{t('flow.projectFeedback')}</h4>
    <p>{t('flow.projectFeedbackDescription')}</p>
    <a href={projectIssues} target="_blank" rel="noopener noreferrer" class="anchor">
      {t('flow.reportIssue')}
    </a>
  </section>

  <section class="space-y-2">
    <h4 class="font-bold">{t('flow.projectRepository')}</h4>
    <a href={projectRepository} target="_blank" rel="noopener noreferrer" class="anchor">
      Pixiv Following Feed
    </a>
  </section>

  <section class="space-y-2 border-t border-surface-300-600-token pt-4">
    <h4 class="font-bold">{t('flow.downloadEngineCredits')}</h4>
    <p>{t('flow.downloadEngineAttribution')}</p>
    <div class="flex flex-wrap gap-x-4 gap-y-2">
      <a href={upstreamRepository} target="_blank" rel="noopener noreferrer" class="anchor">
        Pixiv-Downloader
      </a>
      <a
        href={projectRepository + '/blob/main/extension/THIRD-PARTY-NOTICES.txt'}
        target="_blank" rel="noopener noreferrer" class="anchor"
      >{t('flow.thirdPartyNotices')}</a>
    </div>
  </section>
</div>
