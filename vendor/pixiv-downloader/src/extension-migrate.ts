import { downloadSetting } from './lib/store/downloadSetting.svelte';
import { siteFeature } from './lib/store/siteFeature.svelte';
import { flowSettings } from './sites/pixiv/flowSettings.svelte';

// Keep any existing Pixiv Downloader configuration ahead of extension defaults.
export async function migrateSettings(firstUse: boolean) {
  if (!firstUse) return;
  const {pffDownloadSettings: old} = await chrome.storage.local.get('pffDownloadSettings');
  siteFeature.compressManga = old?.mangaMode !== 'files';
  siteFeature.compressMultiIllusts = old?.illustMode === 'zip';
  downloadSetting.setDirectoryTemplate(old?.folderTemplate ?? 'Pixiv/{artist}');
  downloadSetting.setFilenameTemplate(old?.filenameTemplate || '{id}_{title}_p{page1}');
  if (!old) return;
  if (['uniquify','overwrite','prompt'].includes(old.conflict)) downloadSetting.filenameConflictAction = old.conflict;
  if (['ask','skip','allow'].includes(old.duplicates)) flowSettings.duplicates = old.duplicates;
  flowSettings.bookmarkVisibility = old.bookmarkVisibility === 'private' ? 'private' : 'public';
  downloadSetting.useFileSystemAccessApi = old.destination === 'directory';
  siteFeature.addBookmark = ['private','public'].includes(old.bookmarkOnDownload);
  flowSettings.downloadBookmarkVisibility = old.bookmarkOnDownload === 'private' ? 'private' : 'default';
}
