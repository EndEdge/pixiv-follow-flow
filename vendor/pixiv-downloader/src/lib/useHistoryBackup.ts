import { historyDb, type HistoryImportObject } from '@/lib/db';
import { aDownload } from '@/lib/util';

async function importJSON(file: File) {
  const contents = await file.text();
  let history: HistoryImportObject[];
  try {
    history = JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('下载历史文件不是有效的 JSON，请检查文件是否完整。');
  }
  if (!Array.isArray(history)) throw new Error('下载历史应为 JSON 数组。');
  return historyDb.import(history);
}

function exportAsJSON() {
  return historyDb.getAll().then((datas) => {
    const str = JSON.stringify(datas);
    const blob = new Blob([str], { type: 'application/json' });
    const filename = `Pixiv Downloader_${location.hostname}_${new Date().toLocaleString()}.json`;
    aDownload(blob, filename);
  });
}

function exportAsCSV() {
  return historyDb.generateCsv().then((csv) => {
    const filename = `Pixiv Downloader_${location.hostname}_${new Date().toLocaleString()}.csv`;
    aDownload(csv, filename);
  });
}

export function useHistoryBackup() {
  return {
    importJSON,
    exportAsJSON,
    exportAsCSV
  };
}
