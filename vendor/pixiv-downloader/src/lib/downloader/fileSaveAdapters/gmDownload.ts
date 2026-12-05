import { GM_download } from '$';
import { CancelError, isDownloadCanceled } from '@/lib/error';
import { logger } from '@/lib/logger';

// 需要下载到子目录的场景
export async function gmDownload(blob: Blob, path: string, signal?: AbortSignal, conflictAction: 'uniquify' | 'overwrite' | 'prompt' = 'uniquify'): Promise<void> {
  signal?.throwIfAborted();
  const imgUrl = URL.createObjectURL(blob);
  let abort: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const request = GM_download({
        url: imgUrl,
        name: path,
        conflictAction,
        // The MV3 adapter can use this Blob without a second page-origin fetch.
        ...{ sourceBlob: blob },
        onerror(error) {
          const message = error.details || error.error;
          reject('name' in error && error.name === 'AbortError' ? new CancelError(message) : new Error(message));
        },
        onload: resolve
      });
      abort = () => request.abort();
      signal?.addEventListener('abort', abort, { once: true });
    });
  } catch (error) {
    signal?.throwIfAborted();
    if (isDownloadCanceled(error)) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    const message = `无法保存「${path}」：${detail}`;
    logger.error(message);
    throw new Error(message, { cause: error });
  } finally {
    if (abort) signal?.removeEventListener('abort', abort);
    URL.revokeObjectURL(imgUrl);
  }
}
