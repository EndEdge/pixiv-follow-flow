# Pixiv Following Feed

**[Download the latest Release](https://github.com/EndEdge/pixiv-follow-flow/releases/latest)** · [简体中文](README.md)

An unofficial Chrome extension for browsing new illustrations and manga from artists you follow on Pixiv. Scroll through a continuous feed, browse artist profiles and comments, swipe through manga pages, and download original images with configurable naming and folders.

## Install

1. Under **Assets** in the [latest Release](https://github.com/EndEdge/pixiv-follow-flow/releases/latest), download `pixiv-follow-flow-<version>.zip` and extract it.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the extracted `extension` folder.
3. Sign in to Pixiv and open [New works by users you follow](https://www.pixiv.net/bookmark_new_illust.php).

To update, keep the same extension folder, replace its contents with the new version, and reload the extension and Pixiv page. For a standalone window, open [the Chrome app installation page](https://www.pixiv.net/bookmark_new_illust.php?pff-install=1) with the extension enabled.

The feed and download settings follow Chrome’s display language. English and Simplified Chinese are available, with English as the fallback. Pixiv’s own UI and artwork text keep the languages provided by Pixiv.

## Preview

Screenshots of the extension in Simplified Chinese. The artwork was generated for the demo. The artists, artwork details, and activity counts are fictional.

![Full-height following feed with three consecutive posts showing illustrations, a horizontal manga gallery, and artwork controls](docs/screenshots/following-feed.jpg)

![Manga gallery with side-by-side artwork and a per-page download control](docs/screenshots/manga-gallery.jpg)

## Permissions and data

The extension uses your existing Pixiv session to read your feed and artist profiles. Follow, like, and bookmark requests are sent to Pixiv when you use the corresponding controls or enable those download options. Settings, folder permissions and download history are stored locally in Chrome extension storage or Pixiv site storage. The project runs no backend or telemetry service.

- `storage` stores extension preferences.
- `downloads` saves originals, archives, and converted animations.
- `offscreen` processes media within the extension and creates files that Chrome can save.
- `declarativeNetRequestWithHostAccess` sets the Pixiv referrer on requests from the extension to Pixiv media hosts.

The extension uses Pixiv’s website interfaces. Changes to those interfaces can affect the feed or downloads.

## License

[MIT](LICENSE). The downloader is based on Pixiv-Downloader. See the [third-party notices](extension/THIRD-PARTY-NOTICES.txt) for licenses and attribution.

## Build from source

Use Node.js 24 to rebuild the download module and third-party notices. The build writes its output to `extension/`.

```sh
git clone https://github.com/EndEdge/pixiv-follow-flow.git
cd pixiv-follow-flow/vendor/pixiv-downloader
npm ci --ignore-scripts --no-audit --no-fund
npm run build:extension
cd ../..
node --test tests/i18n.test.cjs
```

Extension messages live in `extension/_locales/`. Downloader messages live in `vendor/pixiv-downloader/src/locales/` and require a rebuild after editing.
