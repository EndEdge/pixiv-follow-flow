# Pixiv Following Feed

**[Download the latest Release](https://github.com/EndEdge/pixiv-follow-flow/releases/latest)** · [简体中文](README.zh-CN.md)

An unofficial Chrome extension for browsing Pixiv following updates, rankings, novels, and artist profiles in one continuous interface. Scroll through a continuous feed, browse artist profiles and comments, swipe through manga pages, and download original images with configurable naming and folders.

## Install

1. Under **Assets** in the [latest Release](https://github.com/EndEdge/pixiv-follow-flow/releases/latest), download `pixiv-follow-flow-<version>.zip` and extract it.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the extracted `extension` folder.
3. Sign in to Pixiv and click the extension icon or open the [flow entry](https://www.pixiv.net/bookmark_new_illust.php?pff-flow=1). Ordinary Pixiv URLs retain their original layout.

To update, keep the same extension folder, replace its contents with the new version, and reload the extension and Pixiv page. An already-open window may show a refresh notice after the extension reloads; refresh that window to use the new code. For a standalone window, open [the Chrome app installation page](https://www.pixiv.net/bookmark_new_illust.php?pff-install=1) with the extension enabled.

The feed and download settings follow Chrome’s display language. English and Simplified Chinese are available, with English as the fallback. Pixiv’s own UI and artwork text keep the languages provided by Pixiv.

## Navigation and rankings

The sidebar switches between Following, Rankings, and your profile. Settings open inside the page and offer a start-page choice: Following, Rankings, or the last list. Artwork details and artist profiles open in the main column. Back restores the previous list and gallery position. Original-page links open in a regular browser tab.

Following has Illustrations / Manga and Novels tabs, with age filters and continuous pagination for both. The selected tab is kept when refreshing or reopening the Following start page. Novels open in the same reader used by rankings.

Following and Rankings place their category tabs at the top. Their filters, date controls, and start-page selector share a compact toolbar. Following uses an All / R-18 segmented switch; the page selector opens a scrollable list with the current start page checked. Selecting a page starts there, rather than resuming an older reading position.

The refresh icon in the Following toolbar fetches new works without reloading the app. It also refreshes image metadata for edited works. The reading indicator keeps the original page and item positions when duplicate works are removed between pages.

Rankings cover all works, illustrations, ugoira, manga, and novels. Available daily, weekly, monthly, rookie, original, AI, male, female, and age-rating combinations follow the selected category. The calendar selects historical dates. Pagination pins the ranking date and deduplicates works without changing official ranks. Rank and movement appear in a compact area at the top right of each work. Novels include a language filter and an in-column reader with chapters, page breaks, ruby, jumps, and illustrations.

Downloads, naming templates, history, animation conversion, and batch filters reuse Pixiv-Downloader. A batch reads the current illustration list and filters. Image downloads continue when navigating between views. Novels have reading and social controls rather than image-download controls.

## Preview

Novel author links open the author's novels inside the app, including novel covers in the author hover preview. Artist pages switch between illustration, manga, and novel categories. Original-image previews support on-image arrows and keyboard navigation, keep page controls available while zoomed, and close when clicking outside the image.

Ugoira automatically plays when visible in Following, Rankings, artist lists, and artwork details. Opening it loads the original-quality animation in the image preview, with fit-to-screen and actual-size zoom. Closing the preview restores the list's playback state. Offscreen and hidden-page animations pause; manual pause and retry remain available.

Screenshots of the current extension in English. The artwork was generated for the demo; all artists, artwork details, and activity counts are fictional.

![Full-height following feed with the current sidebar, category tabs, compact toolbar, and three consecutive artwork posts](docs/screenshots/following-feed.jpg)

<details>
<summary>More screenshots: rankings, artist profiles, and individual-page downloads</summary>

**Rankings** — category tabs, rating and date filters, page selection, and official rank indicators.

![Full-height rankings feed showing all category tabs, the single-row filter toolbar, and rank changes beside each artist](docs/screenshots/rankings.jpg)

**Artist profiles** — profile information and the artist's works in the same continuous column.

![Artist profile with a cover, biography, artwork category tabs, and a continuous list of works](docs/screenshots/artist-profile.jpg)

**Multi-image works** — horizontal browsing and a download control on each image.

![Horizontal multi-image gallery with an individual-page download control, followed by the next post](docs/screenshots/manga-gallery.jpg)

</details>

## Permissions and data

The extension uses your existing Pixiv session to read your feed and artist profiles. Follow, like, and bookmark requests are sent to Pixiv when you use the corresponding controls or enable those download options. Settings, folder permissions and download history are stored locally in Chrome extension storage or Pixiv site storage. The project runs no backend or telemetry service.

- `storage` stores extension preferences.
- `downloads` saves originals, archives, and converted animations.
- `offscreen` processes media within the extension and creates files that Chrome can save.
- `declarativeNetRequestWithHostAccess` sets the Pixiv referrer on requests from the extension to Pixiv media hosts.

The extension uses Pixiv’s website interfaces. Changes to those interfaces can affect the feed or downloads.

## License

[MIT](LICENSE). The downloader is based on Pixiv-Downloader. See the [third-party notices](extension/THIRD-PARTY-NOTICES.txt) for licenses and attribution.

Use [this project's issue tracker](https://github.com/EndEdge/pixiv-follow-flow/issues) for extension feedback. Download settings include a Feedback & credits page linking to this project and acknowledging the upstream download engine.

## Build from source

Use Node.js 24 to rebuild the download module and third-party notices. The build writes its output to `extension/`.

```sh
git clone https://github.com/EndEdge/pixiv-follow-flow.git
cd pixiv-follow-flow/vendor/pixiv-downloader
npm ci --ignore-scripts --no-audit --no-fund
npm run build:extension
npm run check:extension
cd ../..
node --test tests/application.test.cjs tests/i18n.test.cjs tests/download-retry.test.cjs tests/logging.test.cjs
```

Extension messages live in `extension/_locales/`. Downloader messages live in `vendor/pixiv-downloader/src/locales/` and require a rebuild after editing.

The optional `tests/browser-application.cjs` check uses an isolated Chrome profile and fictional HTTPS responses. Set `PFF_CERT_DIR` to a directory with a local test certificate (`smoke-cert.pem`, `smoke-key.pem`). Install `playwright-core` in your development environment, or point `PFF_PLAYWRIGHT_MODULE` to it, and run `node tests/browser-application.cjs`. It checks native layouts, navigation, rankings, novels, original previews, native follow recommendations, and real temporary downloads. It never uses an existing Chrome profile.
