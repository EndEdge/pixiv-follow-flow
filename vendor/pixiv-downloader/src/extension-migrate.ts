import { downloadSetting, storedDownloadSettings } from './lib/store/downloadSetting.svelte';
import { siteFeature } from './lib/store/siteFeature.svelte';
import { flowSettings } from './sites/pixiv/flowSettings.svelte';
import { FilenameConflictAction } from './lib/downloader/fileSaveAdapters/fileSystemAccess';

interface LegacyDownloadSettings {
  mangaMode?: string; illustMode?: string; folderTemplate?: string; filenameTemplate?: string;
  conflict?: string; duplicates?: string; bookmarkVisibility?: string; destination?: string; bookmarkOnDownload?: string;
}
declare const chrome: {storage:{local:{get(key:string):Promise<{pffDownloadSettings?:LegacyDownloadSettings}>}}};

// Keep any existing Pixiv Downloader configuration ahead of extension defaults.
export async function migrateSettings(firstUse: boolean) {
  if (!firstUse) return;
  if (Object.keys(storedDownloadSettings).length) return;
  const {pffDownloadSettings: old} = await (globalThis as any).PFFContext.call(() => chrome.storage.local.get('pffDownloadSettings'));
  if (!old || typeof old !== 'object') return;
  siteFeature.compressManga = old?.mangaMode !== 'files';
  siteFeature.compressMultiIllusts = old?.illustMode === 'zip';
  downloadSetting.setDirectoryTemplate(typeof old.folderTemplate === 'string' ? old.folderTemplate : 'Pixiv/{artist}');
  downloadSetting.setFilenameTemplate(typeof old.filenameTemplate === 'string' && old.filenameTemplate ? old.filenameTemplate : '{id}_{title}_p{page1}');
  if (old.conflict === 'uniquify') downloadSetting.filenameConflictAction = FilenameConflictAction.UNIQUIFY;
  else if (old.conflict === 'overwrite') downloadSetting.filenameConflictAction = FilenameConflictAction.OVERWRITE;
  else if (old.conflict === 'prompt') downloadSetting.filenameConflictAction = FilenameConflictAction.PROMPT;
  if (old.duplicates === 'ask' || old.duplicates === 'skip' || old.duplicates === 'allow') flowSettings.duplicates = old.duplicates;
  flowSettings.bookmarkVisibility = old.bookmarkVisibility === 'private' ? 'private' : 'public';
  downloadSetting.useFileSystemAccessApi = old.destination === 'directory';
  siteFeature.addBookmark = old.bookmarkOnDownload === 'private' || old.bookmarkOnDownload === 'public';
  flowSettings.downloadBookmarkVisibility = old.bookmarkOnDownload === 'private' ? 'private' : 'default';
}
