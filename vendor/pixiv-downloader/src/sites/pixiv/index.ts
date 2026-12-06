import { SiteInject } from '../base';
import { historyDb, type HistoryData } from '@/lib/db';
import { pixivParser, type PixivIllustMeta, type PixivMeta } from './parser';
import { BookmarkRestrict, IllustType, type BookmarksRest, type Category } from './types';
import { downloader, type DownloadConfig } from '@/lib/downloader';
import { getSelfId } from './helpers/getSelfId';
import { regexp } from '@/lib/regExp';
import { pixivApi } from './api';
import { logger } from '@/lib/logger';
import { createThumbnailBtn } from './observerCB/createThumbnailBtn';
import { fixPixivPreviewer } from './helpers/fixPixivPreviewer';
import { createToolbarBtn } from './observerCB/artworksPage/toolbarButton';
import { createWorkExpanedViewBtn } from './observerCB/artworksPage/workExpanedViewButton';
import { createPresentationBtn } from './observerCB/artworksPage/presentationButton';
import { createPreviewModalBtn } from './observerCB/artworksPage/previewModalButton';
import { createMangaViewerBtn } from './observerCB/artworksPage/mangaViewerButton';
import { createUnlistedToolbar } from './observerCB/artworksPage/unlistedToolbar';
import { createTagListBtn } from './observerCB/userPage/tagListButton';
import { createFrequentTagBtn } from './observerCB/userPage/frequentTagButton';
import type { TagProps } from '@/lib/components/Pixiv/artworkTagButton';
import { ThumbnailBtnStatus, ThumbnailButton } from '@/lib/components/Button/thumbnailButton';
import { PixivDownloadConfig } from './downloadConfig';
import { addBookmark } from './helpers/addBookmark';
import { likeIllust } from './helpers/likeIllust';
import type { TemplateData } from '../base/downloadConfig';
import { t } from '@/lib/i18n.svelte';
import { ConvertFormat, type QualityOption } from '@/lib/converter/adapter';
import { downloadSetting, storedDownloadSettings } from '@/lib/store/downloadSetting.svelte';
import { flowSettings } from './flowSettings.svelte';
import { convertSetting } from '@/lib/store/convertSetting.svelte';
import { PixivTagLocale, siteFeature, type UgoiraFormat } from '@/lib/store/siteFeature.svelte';
import { ReactiveValue } from '@/lib/reactiveValue.svelte';
import { clientSetting } from '@/lib/store/clientSetting.svelte';
import { legacyConfig } from '@/lib/store/legacyConfig';
import { createHomeRecommendBtn } from './observerCB/createHomeRecommendBtn';
import type { BatchArtworkOptions } from '@/lib/components/Downloader/useBatchDownload.svelte';

export class Pixiv extends SiteInject {
  private firstObserverCbRunFlag = true;
  protected useBatchDownload = this.app.initBatchDownloader({
    async avatar(url: string) {
      let userId: string;
      let matchReg: RegExpExecArray | null;

      if ((matchReg = regexp.series.exec(url))) {
        userId = matchReg[1];
      } else if ((matchReg = regexp.userPage.exec(url))) {
        userId = matchReg[1] || matchReg[2];
      } else {
        userId = getSelfId() ?? '';
      }

      if (!userId) return '';

      try {
        const userData = await pixivApi.getUserData(userId);
        return userData.imageBig;
      } catch (error) {
        logger.warn('Optional artist avatar could not be loaded.', error);
        return '';
      }
    },

    parseMetaByArtworkId: (id) => {
      const tagLang = siteFeature.tagLocale ?? PixivTagLocale.JAPANESE;
      return pixivParser.parse(id, { tagLang, type: 'api' });
    },

    downloadArtworkByMeta: (meta, signal, options) => this.downloadBatchArtwork(meta, signal, options),

    filterOption: {
      filters: [
        {
          id: 'exclude_downloaded',
          type: 'exclude',
          name: () => t('downloader.category.filter.exclude_downloaded'),
          checked: false,
          fn: (meta) => this.hasBatchHistory(meta)
        },
        {
          id: 'illust',
          type: 'include',
          name: () => t('downloader.category.filter.pixiv_illust'),
          checked: true,
          fn(meta) {
            return meta.illustType === IllustType.illusts;
          }
        },
        {
          id: 'manga',
          type: 'include',
          name: () => t('downloader.category.filter.pixiv_manga'),
          checked: true,
          fn(meta) {
            return meta.illustType === IllustType.manga;
          }
        },
        {
          id: 'ugoira',
          type: 'include',
          name: () => t('downloader.category.filter.pixiv_ugoira'),
          checked: true,
          fn(meta) {
            return meta.illustType === IllustType.ugoira;
          }
        }
      ],
      enableTagFilter: true
    },

    pageOption: {
      flow_list: {
        name: () => (globalThis as any).PFFI18n?.t('currentFlowList') || 'Current list',
        match: () => {
          const route = (globalThis as any).PFF?.application?.route;
          return route && ['following', 'ranking'].includes(route.kind) && route.content !== 'novel';
        },
        filterInGenerator: true,
        fn: (range, checkValidity) => (globalThis as any).PFF.application.batchList(range, checkValidity)
      },
      self_bookmark_public: {
        name: () => t('downloader.download_type.pixiv_bookmark_public'),
        match(url) {
          const userIdMatch = regexp.userPage.exec(url);
          if (!userIdMatch) return false;

          const userId = userIdMatch[1] || userIdMatch[2];
          return userId === getSelfId();
        },
        filterInGenerator: true,
        fn: (pageRange, checkValidity) => {
          return pixivParser.bookmarkGenerator(pageRange, checkValidity, getSelfId());
        }
      },

      self_bookmark_private: {
        name: () => t('downloader.download_type.pixiv_bookmark_private'),
        match(url) {
          const userIdMatch = regexp.userPage.exec(url);
          if (!userIdMatch) return false;

          const userId = userIdMatch[1] || userIdMatch[2];
          return userId === getSelfId();
        },
        filterInGenerator: true,
        fn: (pageRange, checkValidity) => {
          return pixivParser.bookmarkGenerator(pageRange, checkValidity, getSelfId(), 'hide');
        }
      },

      user_page_works: {
        name: () => t('downloader.download_type.pixiv_works'),
        match: regexp.userPage,
        filterInGenerator: true,
        fn: (pageRange, checkValidity) => {
          const userIdMatch = regexp.userPage.exec(location.href)!;
          const userId = userIdMatch[1] || userIdMatch[2];

          return pixivParser.illustMangaGenerator(pageRange, checkValidity, userId);
        }
      },

      user_page_bookmark: {
        name: () => t('downloader.download_type.pixiv_bookmark'),
        match: regexp.userPage,
        filterInGenerator: true,
        fn: (pageRange, checkValidity) => {
          const userIdMatch = regexp.userPage.exec(location.href)!;
          const userId = userIdMatch[1] || userIdMatch[2];

          return pixivParser.bookmarkGenerator(pageRange, checkValidity, userId);
        }
      },

      follow_latest_all: {
        name: () => t('downloader.download_type.pixiv_follow_latest_all'),
        match: (url) => !(globalThis as any).PFF && regexp.followLatest.test(url),
        filterInGenerator: true,
        fn: (pageRange, checkValidity) => {
          return pixivParser.followLatestGenerator(pageRange, checkValidity, 'all');
        }
      },

      follow_latest_r18: {
        name: () => t('downloader.download_type.pixiv_follow_latest_r18'),
        match: (url) => !(globalThis as any).PFF && regexp.followLatest.test(url),
        filterInGenerator: true,
        fn: (pageRange, checkValidity) => {
          return pixivParser.followLatestGenerator(pageRange, checkValidity, 'r18');
        }
      },

      series: {
        name: () => t('downloader.download_type.pixiv_series'),
        match: regexp.series,
        filterInGenerator: true,
        fn: (pageRange, checkValidity) => {
          const matchSeries = regexp.series.exec(location.pathname)!;
          return pixivParser.seriesGenerator(pageRange, checkValidity, matchSeries[2]);
        }
      },

      tagged_artwork: {
        name: 'tagged_artwork',
        match: () => false, // use for user tag download
        filterInGenerator: true,
        fn: (
          pageRange: [start: number, end: number] | null,
          checkValidity: (meta: Partial<PixivMeta>) => Promise<boolean>,
          userId: string,
          category: Category,
          tag: string,
          bookmarkRest: BookmarksRest = 'show'
        ) => {
          if (category === 'bookmarks') {
            return pixivParser.taggedArtworkGenerator(
              pageRange,
              checkValidity,
              userId,
              category,
              tag,
              bookmarkRest
            );
          } else {
            return pixivParser.taggedArtworkGenerator(
              pageRange,
              checkValidity,
              userId,
              category,
              tag
            );
          }
        }
      }
    }
  });

  protected async hasBatchHistory(meta: Partial<PixivMeta>) {
    return !!meta.id && historyDb.has(meta.id);
  }

  protected async downloadBatchArtwork(
    meta: PixivMeta, signal: AbortSignal, _options: BatchArtworkOptions
  ): Promise<void | 'excluded'> {
    await downloader.download(this.getDownloadConfig(meta), { signal });
    const { comment, id, tags, artist, userId, title } = meta;
    await historyDb.add({ pid: Number(id), user: artist, userId: Number(userId), title, comment, tags });
  }

  constructor() {
    if (clientSetting.version === null) {
      if (!Object.hasOwn(storedDownloadSettings, 'directoryTemplate'))
        downloadSetting.setDirectoryTemplate(legacyConfig.folderPattern ?? 'Pixiv/{artist}');
      if (!Object.hasOwn(storedDownloadSettings, 'filenameTemplate'))
        downloadSetting.setFilenameTemplate(legacyConfig.filenamePattern ?? '{id}_{title}_p{page1}');

      siteFeature.$update((state) => {
        return {
          ...state,
          ugoiraFormat: state.ugoiraFormat ?? legacyConfig.ugoiraFormat ?? 'zip',
          mixSeasonalEffect: state.mixSeasonalEffect ?? legacyConfig.mixEffect ?? false,
          tagLocale:
            state.tagLocale ?? (legacyConfig.tagLang as PixivTagLocale | undefined) ?? PixivTagLocale.JAPANESE,
          compressMultiIllusts: state.compressMultiIllusts ?? legacyConfig.bundleIllusts ?? false,
          compressManga: state.compressManga ?? legacyConfig.bundleManga ?? false,
          addBookmark: state.addBookmark ?? false,
          bookmarkWithTags: state.bookmarkWithTags ?? legacyConfig.addBookmarkWithTags ?? false,
          privateBookmarkIfR18: state.privateBookmarkIfR18 ?? legacyConfig.privateR18 ?? false,
          likeIllustWhenDownloading: state.likeIllustWhenDownloading ?? legacyConfig.likeIllust ?? false
        };
      });
    }

    const themeWatcher = new ReactiveValue<boolean>(
      () => (document.documentElement.getAttribute('data-theme') as 'default' | 'dark') === 'dark',
      (update) => {
        const observer = new MutationObserver((records) => {
          const isThemeChanged = records.some((record) => record.attributeName === 'data-theme');
          isThemeChanged && update();
        });
        observer.observe(document.documentElement, {
          attributes: true,
          childList: false,
          subtree: false
        });

        return () => {
          observer.disconnect();
        };
      }
    );

    clientSetting.setThemeWatcher(themeWatcher);

    super();
  }

  static get hostname(): string {
    return 'www.pixiv.net';
  }

  public inject() {
    super.inject();

    this.downloadArtwork = this.downloadArtwork.bind(this);

    new MutationObserver((records) => {
      const addedElements: HTMLElement[] = records.flatMap((record) => {
        if (!record.addedNodes.length) return [];

        return Array.from(record.addedNodes).filter(
          (node): node is HTMLElement =>
            node.nodeType === Node.ELEMENT_NODE &&
            (node as HTMLElement).tagName.toLowerCase() !== ThumbnailButton.tagNameLowerCase &&
            (node as HTMLElement).tagName !== 'IMG'
        );
      });

      this.injectThumbnailButtons(addedElements);
      this.pageActions(addedElements);
    }).observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  protected getSupportedTemplate(): Partial<TemplateData> {
    return PixivDownloadConfig.supportedTemplate;
  }

  private injectThumbnailButtons(addedElements: HTMLElement[]) {
    if (!addedElements.length) return;

    //为小图添加下载按钮
    if (this.firstObserverCbRunFlag) {
      //排行榜页前50不是动态加载，第一次加载没有Pdlbtn
      createThumbnailBtn(document.querySelectorAll('a'), this.downloadArtwork);
      this.firstObserverCbRunFlag = false;
    } else {
      fixPixivPreviewer(addedElements);

      const thumbnails = addedElements.reduce((prev, current) => {
        //新增的node也没有pdlbtn
        return prev.concat(
          current instanceof HTMLAnchorElement
            ? [current]
            : Array.from(current.querySelectorAll('a'))
        );
      }, [] as HTMLAnchorElement[]);
      createThumbnailBtn(thumbnails, this.downloadArtwork);
    }
  }

  private pageActions(addedElements: HTMLElement[]) {
    const pathname = location.pathname;
    let param: RegExpExecArray | null;
    switch (true) {
      case !!(param = regexp.artworksPage.exec(pathname)): {
        const id = param[1];
        createToolbarBtn(id, this.downloadArtwork);
        createWorkExpanedViewBtn(id, this.downloadArtwork);
        createPresentationBtn(id, this.downloadArtwork);
        createPreviewModalBtn(id, this.downloadArtwork);
        createMangaViewerBtn(id, this.downloadArtwork);
        break;
      }
      case regexp.userPageTags.test(pathname): {
        const { downloading, batchDownload } = this.useBatchDownload();
        const handleDownload = (props: TagProps) => {
          const { userId, category, tag, rest } = props;
          return batchDownload('tagged_artwork', userId, category, tag, rest);
        };

        createFrequentTagBtn(downloading, handleDownload);
        createTagListBtn(downloading, handleDownload);
        break;
      }
      case regexp.historyPage.test(pathname): {
        createThumbnailBtn(
          document.querySelectorAll<HTMLSpanElement>('span[style]._history-item'),
          this.downloadArtwork
        );
        break;
      }
      case !!(param = regexp.unlisted.exec(pathname)): {
        const unlistedId = param[0];
        const canonicalUrlEL =
          document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]') ||
          document.head.querySelector<HTMLLinkElement>(
            'link[data-next-head][href^="https://www.pixiv.net/artworks/"]'
          );
        const canonicalUrl = canonicalUrlEL?.getAttribute('href');

        if (!canonicalUrl) throw new Error(`Cannot get canonical url for ${unlistedId}`);
        const id = regexp.artworksPage.exec(canonicalUrl)?.[1];
        if (!id) throw new Error(`Cannot get artwork id for ${unlistedId}`);

        createUnlistedToolbar(id, this.downloadArtwork, unlistedId);
        createWorkExpanedViewBtn(id, this.downloadArtwork, unlistedId);
        createPresentationBtn(id, this.downloadArtwork, unlistedId);
        createPreviewModalBtn(id, this.downloadArtwork, unlistedId);
        createMangaViewerBtn(id, this.downloadArtwork, unlistedId);
        break;
      }
      case pathname === '/' || pathname === '/en/': {
        createHomeRecommendBtn(addedElements, this.downloadArtwork);
        break;
      }
      default:
        break;
    }
  }

  protected isMultiImageMeta(
    meta: PixivIllustMeta<string | string[]>
  ): meta is PixivIllustMeta<string[]> {
    return Array.isArray(meta.src) && meta.src.length > 1;
  }

  protected getConvertQualityOption(ugoiraFormat: ConvertFormat): QualityOption;
  protected getConvertQualityOption(ugoiraFormat?: UgoiraFormat | null): QualityOption | void;
  protected getConvertQualityOption(ugoiraFormat?: UgoiraFormat | null): QualityOption | void {
    switch (ugoiraFormat) {
      case ConvertFormat.GIF:
        return {
          format: ConvertFormat.GIF,
          quality: convertSetting.gifQuality
        };
      case ConvertFormat.PNG:
        return {
          format: ConvertFormat.PNG,
          cnum: convertSetting.pngColor
        };
      case ConvertFormat.WEBM:
        return {
          format: ConvertFormat.WEBM,
          bitrate: convertSetting.webmBitrate
        };
      case ConvertFormat.WEBP: {
        const { losslessWebp: lossless, webpQuality: quality, webpMehtod: method } = convertSetting;
        return {
          format: ConvertFormat.WEBP,
          lossless,
          quality,
          method
        };
      }
      case ConvertFormat.MP4:
        return {
          format: ConvertFormat.MP4,
          bitrate: convertSetting.mp4Bitrate
        };
      default:
        return;
    }
  }

  protected isAgeRestricted(xRestrict: number | undefined, tags: string[]): boolean {
    return xRestrict == null
      ? tags.some(tag => tag === 'R-18' || tag === 'R-18G')
      : [1, 2].includes(Number(xRestrict));
  }

  protected getDownloadConfig(
    meta: PixivMeta,
    setProgress?: (progress: number) => void,
    page?: number,
    mode?: 'files' | 'zip'
  ): DownloadConfig | DownloadConfig[] {
    const { compressManga, compressMultiIllusts, mixSeasonalEffect, ugoiraFormat, tagLocale } =
      siteFeature;

    const defaultFormat = ConvertFormat.MP4;
    const qualityOption = this.getConvertQualityOption(ugoiraFormat);

    const useR18Directory = flowSettings.useR18Directory && this.isAgeRestricted(meta.xRestrict, meta.tags);
    let directoryHandle: Promise<FileSystemDirectoryHandle | undefined> | undefined;
    const option = {
      ...downloadSetting,
      directoryTemplate: useR18Directory
        ? flowSettings.r18DirectoryTemplate
        : downloadSetting.directoryTemplate,
      getSaveDirectory: useR18Directory
        ? () => (directoryHandle ??= historyDb.getDirectoryHandle('pixiv-r18'))
        : undefined,
      useTranslatedTags: !!tagLocale && tagLocale !== PixivTagLocale.JAPANESE,
      setProgress
    };

    if ('ugoiraMeta' in meta) {
      if (qualityOption) {
        return new PixivDownloadConfig(meta).createConvert({
          ...option,
          qualityOption
        });
      }

      return new PixivDownloadConfig(meta).createBundle(option);
    }

    if (this.isMultiImageMeta(meta)) {
      if (page !== undefined) {
        if (mixSeasonalEffect) {
          return new PixivDownloadConfig(meta).createSeasonalEffect({
            ...option,
            index: page,
            qualityOption: qualityOption || this.getConvertQualityOption(defaultFormat)
          });
        }

        return new PixivDownloadConfig(meta).create({
          ...option,
          index: page
        });
      }

      if (
        mode === 'zip' || (mode !== 'files' && (
          (meta.illustType === IllustType.manga && compressManga) ||
          (meta.illustType === IllustType.illusts && compressMultiIllusts)
        ))
      ) {
        return new PixivDownloadConfig(meta).createBundle(option);
      }

      return new PixivDownloadConfig(meta).createMulti(option);
    }

    if (mixSeasonalEffect) {
      return new PixivDownloadConfig(meta).createSeasonalEffect({
        ...option,
        qualityOption: qualityOption || this.getConvertQualityOption(defaultFormat)
      });
    }

    return new PixivDownloadConfig(meta).create(option);
  }

  protected async downloadArtwork(btn: ThumbnailButton) {
    const { id, page, unlistedId } = btn.dataset as {
      id: string;
      page?: string;
      unlistedId?: string;
    };
    const pageNum = page !== undefined ? +page : undefined;

    const tagLang = siteFeature.tagLocale ?? PixivTagLocale.JAPANESE;

    let pixivMeta: PixivMeta;

    if (!unlistedId) {
      const shouldAddBookmark = siteFeature.addBookmark;
      const shouldLikeIllust = siteFeature.likeIllustWhenDownloading;

      if (shouldAddBookmark || shouldLikeIllust) {
        pixivMeta = await pixivParser.parse(id, { tagLang, type: 'html' });
        const { bookmarkData, token, tags, likeData } = pixivMeta;

        if (!bookmarkData && shouldAddBookmark) {
          const addedTags = siteFeature.bookmarkWithTags ? tags : undefined;
          const restrict =
            siteFeature.privateBookmarkIfR18 && this.isAgeRestricted(pixivMeta.xRestrict, tags)
              ? BookmarkRestrict.private
              : BookmarkRestrict.public;
          addBookmark(id, token, { btn, tags: addedTags, restrict });
        }

        if (!likeData && shouldLikeIllust) {
          likeIllust(id, token);
        }
      } else {
        pixivMeta = await pixivParser.parse(id, { tagLang, type: 'api' });
      }
    } else {
      pixivMeta = await pixivParser.parse(unlistedId, { tagLang, type: 'unlisted' });
    }

    const downloadConfigs = this.getDownloadConfig(
      pixivMeta,
      (progress: number) => {
        if (progress > 0) {
          btn.setProgress(progress);
        } else {
          btn.setStatus(ThumbnailBtnStatus.Loading);
        }
      },
      pageNum
    );

    await downloader.download(downloadConfigs, { priority: 1 });

    const { comment, tags, artist, userId, title } = pixivMeta;
    const historyData: HistoryData = {
      pid: Number(id),
      user: artist,
      userId: Number(userId),
      title,
      comment,
      tags
    };

    if (page !== undefined) {
      historyData.page = Number(page);
    }

    if (unlistedId) {
      historyData.unlistedId = unlistedId;
    }

    historyDb.add(historyData);
  }
}
