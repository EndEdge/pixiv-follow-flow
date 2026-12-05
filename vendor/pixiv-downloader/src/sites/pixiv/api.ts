import type {
  PixivAjaxResponse,
  AddBookmark,
  FollowLatest,
  AllProfile,
  UgoiraMeta,
  ArtworkDetail,
  FollowLatestMode,
  UserData,
  SeriesData,
  LikeIllust
} from './types';
import { BookmarkRestrict } from './types';
import { RequestError, JsonDataError } from '@/lib/error';
import { ApiBase } from '../base/api';
import type { PixivTagLocale } from '@/lib/store/siteFeature.svelte';

export type FollowLatestList = {
  page: Pick<FollowLatest['page'], 'ids' | 'isLastPage'>;
  thumbnails: {illust: Pick<FollowLatest['thumbnails']['illust'][number], 'id' | 'tags' | 'illustType' | 'isMasked' | 'pageCount'>[]};
};

class PixivApi extends ApiBase {
  async getJSON<T>(url: string, init?: RequestInit): Promise<T> {
    const data: PixivAjaxResponse<T> = await super.getJSON(url, init);
    if (data.error) throw new JsonDataError(data.message);
    return data.body;
  }

  async getArtworkHtml(illustId: string, lang: PixivTagLocale): Promise<string> {
    const res = await this.fetch(`/artworks/${illustId}?lang=${lang}`);
    if (!res.ok) throw new RequestError(res.url, res.status);
    return await res.text();
  }

  getArtworkDoc(illustId: string, lang: PixivTagLocale): Promise<Document> {
    return this.getDoc(`/artworks/${illustId}?lang=${lang}`);
  }

  getArtworkDetail(illustId: string, lang: PixivTagLocale): Promise<ArtworkDetail> {
    return this.getJSON<ArtworkDetail>(`/ajax/illust/${illustId}?lang=${lang}`);
  }

  getUnlistedArtworkDetail(unlistedId: string, lang: PixivTagLocale): Promise<ArtworkDetail> {
    return this.getJSON<ArtworkDetail>(`/ajax/illust/unlisted/${unlistedId}?lang=${lang}`);
  }

  addBookmark(
    illustId: string,
    token: string,
    tags: string[] = [],
    restrict: BookmarkRestrict = BookmarkRestrict.public
  ): Promise<AddBookmark> {
    return this.getJSON<AddBookmark>('/ajax/illusts/bookmarks/add', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json; charset=utf-8',
        'x-csrf-token': token
      },
      body: JSON.stringify({
        illust_id: illustId,
        restrict,
        comment: '',
        tags
      })
    });
  }

  removeBookmark(bookmarkId: string, token: string) {
    return this.getJSON('/ajax/illusts/bookmarks/delete', {
      method: 'POST',
      headers: {'x-csrf-token': token},
      body: new URLSearchParams({bookmark_id: bookmarkId})
    });
  }

  likeIllust(illustId: string, token: string) {
    return this.getJSON<LikeIllust>('/ajax/illusts/like', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json; charset=utf-8',
        'x-csrf-token': token
      },
      body: JSON.stringify({
        illust_id: illustId
      })
    });
  }

  async getFollowLatestWorks(page: number, mode: FollowLatestMode = 'all'): Promise<FollowLatestList> {
    const app = (globalThis as any).PFF;
    if (app?.api?.list) {
      // Use the same account-aware artwork list as the visible gallery. The
      // upstream generator still applies its page, tag and history filters.
      const batch = await app.api.list(page, mode);
      return {page: {ids: batch.ids.map(Number), isLastPage: !batch.hasNext}, thumbnails: {
        illust: batch.works.map((work: {id: string; tags: string[]; type: number; count: number; masked: boolean; unavailable: boolean}) =>
          ({id: work.id, tags: work.tags, illustType: work.type, pageCount: work.count, isMasked: work.masked || work.unavailable}))
      }};
    }
    const params = new URLSearchParams(location.search);
    params.set('p', String(page));
    params.set('mode', mode);
    return this.getJSON<FollowLatest>('/ajax/follow_latest/illust?' + params);
  }

  getUserAllProfile(userId: string): Promise<AllProfile> {
    return this.getJSON<AllProfile>('/ajax/user/' + userId + '/profile/all');
  }

  getUgoiraMeta(illustId: string): Promise<UgoiraMeta> {
    return this.getJSON<UgoiraMeta>('/ajax/illust/' + illustId + '/ugoira_meta');
  }

  getUserData(userId: string): Promise<UserData> {
    return this.getJSON<UserData>('/ajax/user/' + userId);
  }

  getSeriesData(seriesId: string, page: number): Promise<SeriesData> {
    return this.getJSON<SeriesData>(`/ajax/series/${seriesId}?p=${page}`);
  }
}

export const pixivApi = new PixivApi();
