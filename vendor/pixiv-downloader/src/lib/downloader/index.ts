import { GM_xmlhttpRequest } from '$';
import { logger } from '@/lib/logger';
import { isDownloadCanceled, RequestError, TimoutError } from '@/lib/error';
import { fileSaveAdapters } from './fileSaveAdapters';
import PQueue from 'p-queue';
import {
  selectRootDirHandle,
  type FilenameConflictAction
} from './fileSaveAdapters/fileSystemAccess';

type XhrResult = [Error, null] | [null, Blob];

type DownloadOption = { signal?: AbortSignal; priority?: number };

export type DownloaderHooks = {
  onProgress?: (progress: number, config: DownloadConfig) => void;
  onXhrLoaded?: (config: DownloadConfig) => void;
  beforeFileSave?: (
    blob: Blob,
    config: DownloadConfig,
    signal?: AbortSignal
  ) => Promise<Blob | void>;
  onFileSaved?: (config: DownloadConfig) => void;
  onError?: (err: Error, config: DownloadConfig) => void;
  onAbort?: (config: DownloadConfig) => void;
};

export type DownloadConfig = {
  taskId: string;
  useFileSystemAccessApi: boolean;
  getSaveDirectory?: () => Promise<FileSystemDirectoryHandle | undefined>;
  src: string;
  path: string;
  timeout?: number;
  headers?: Record<string, string>;
  /**
   * @default 'uniquify'
   */
  filenameConflictAction?: FilenameConflictAction;
} & DownloaderHooks;

interface IDownloader {
  updateDirHandle: () => Promise<string>;
  download: (configs: DownloadConfig | DownloadConfig[], option?: DownloadOption) => Promise<void>;
}

class Downloader implements IDownloader {
  #DOWNLOAD_RETRY = 3;

  #downloadQueue = new PQueue({ concurrency: 5, interval: 1000, intervalCap: 4 });

  async updateDirHandle() {
    return (await selectRootDirHandle()).name;
  }

  #xhr(config: DownloadConfig, signal?: AbortSignal): Promise<XhrResult> {
    if (signal?.aborted) return Promise.resolve([signal.reason as Error, null]);

    const { src, onProgress, timeout, taskId, headers } = config;

    return new Promise((resolve) => {
      const abortObj = GM_xmlhttpRequest({
        url: src,
        method: 'GET',
        responseType: 'blob',
        timeout,
        headers,

        ontimeout() {
          resolve([new TimoutError(`${taskId} | ${src}`), null]);
        },

        onerror(error) {
          let err;

          if (error.status === 429) {
            err = new RequestError(config.src, error.status);
          } else {
            const detail = 'error' in error && typeof error.error === 'string' ? error.error : '';
            err = new Error(detail || `Download failed. ID: ${taskId}.`);
            if ('name' in error && typeof error.name === 'string') err.name = error.name;
          }

          resolve([err, null]);
        },

        onprogress(res) {
          if (res.loaded > 0 && res.total > 0) {
            const progress = Math.floor((res.loaded / res.total) * 100);
            onProgress?.(progress, config);
          }
        },

        onload(res) {
          const { status, statusText, finalUrl } = res;

          if (status < 200 || status > 299) {
            resolve([new RequestError(statusText + ' ' + finalUrl, status), null]);
            return;
          }

          resolve([null, res.response]);
        }
      });

      signal?.addEventListener(
        'abort',
        () => {
          abortObj.abort();
          resolve([signal.reason as Error, null]);
        },
        { once: true }
      );
    });
  }

  async #dispatchDownload(
    config: DownloadConfig,
    priority: number = 0,
    signal?: AbortSignal
  ): Promise<void> {
    try {
      const { src, taskId, path, useFileSystemAccessApi, filenameConflictAction } = config;

      const result = await this.#downloadQueue.add(
        async ({ signal }) => {
          signal?.throwIfAborted();

          logger.info('Download start:', src);

          let result: Blob;
          let retryCount = 0;

          do {
            const xhrResult = await this.#xhr(config, signal);

            signal?.throwIfAborted();

            if (xhrResult[0] === null) {
              result = xhrResult[1];
              break;
            } else {
              const err = xhrResult[0];
              if (!(err instanceof TimoutError) || ++retryCount > this.#DOWNLOAD_RETRY) {
                throw err;
              } else {
                logger.warn(`Download will be retried. Count: ${retryCount}.`, err);
              }
            }
          } while (retryCount <= this.#DOWNLOAD_RETRY);

          return result!;
        },
        { signal, priority }
      );

      // result won't be void because we does not set `options.timeout`;
      if (!result) throw new TimoutError(`${taskId} | ${src}`);

      logger.info('Xhr complete:', src);

      config.onXhrLoaded?.(config);

      const output = config.beforeFileSave
        ? await config.beforeFileSave(result, config, signal)
        : result;

      signal?.throwIfAborted();
      if (!output) return;
      const directory = await config.getSaveDirectory?.();
      signal?.throwIfAborted();
      const saveFile = fileSaveAdapters.getAdapter(
        useFileSystemAccessApi, filenameConflictAction, directory
      );
      await saveFile(output, path, signal);

      config.onFileSaved?.(config);

      logger.info('Download complete:', path);
    } catch (error) {
      if (isDownloadCanceled(error)) {
        config.onAbort?.(config);
      } else {
        config.onError?.(error as Error, config);
      }

      throw error;
    }
  }

  async download(configs: DownloadConfig | DownloadConfig[], option: DownloadOption = {}) {
    const { signal, priority } = option;

    signal?.throwIfAborted();

    logger.info('Downloader add:', configs);

    if (!Array.isArray(configs)) configs = [configs];
    if (configs.length < 1) return;

    const downloads = configs.map((config) => {
      return this.#dispatchDownload(config, priority, signal);
    });

    const downloadResult = await Promise.allSettled(downloads);

    for (const result of downloadResult) {
      if (result.status === 'rejected') throw result.reason;
    }
  }
}

export const downloader = new Downloader();
