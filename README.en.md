# Pixiv Following Feed

[简体中文](README.md)

An unofficial Chrome extension for browsing new illustrations and manga from artists you follow on Pixiv. Scroll through a continuous feed, browse artist profiles and comments, swipe through manga pages, and download original images with configurable naming and folders.

## Install

1. Clone the repository or choose **Code → Download ZIP** on GitHub and extract the source.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the `extension` folder.
3. Sign in to Pixiv and open [New works by users you follow](https://www.pixiv.net/bookmark_new_illust.php).

To update, keep the same extension folder, replace its contents with the new version, and reload the extension and Pixiv page. For a standalone window, open [the Chrome app installation page](https://www.pixiv.net/bookmark_new_illust.php?pff-install=1) with the extension enabled.

The feed and download settings follow Chrome’s display language. English and Simplified Chinese are available, with English as the fallback. Pixiv’s own UI and artwork text keep the languages provided by Pixiv.

## Build

Use Node.js 24. The committed `extension/` directory is ready to load. Rebuild the download module and its notices with the following commands.

```sh
cd vendor/pixiv-downloader
npm ci --ignore-scripts --no-audit --no-fund
npm run build:extension
cd ../..
node --test tests/i18n.test.cjs
```

Extension messages live in `extension/_locales/`. Downloader messages live in `vendor/pixiv-downloader/src/locales/` and require a rebuild after editing.

## Permissions and data

The extension uses your existing Pixiv session to read your feed and artist profiles. Follow, like, and bookmark requests are sent to Pixiv when you use the corresponding controls or enable those download options. Settings, folder permissions and download history are stored locally in Chrome extension storage or Pixiv site storage. The project runs no backend or telemetry service.

- `storage` stores extension preferences.
- `downloads` saves originals, archives, and converted animations.
- `offscreen` processes media within the extension and creates files that Chrome can save.
- `declarativeNetRequestWithHostAccess` sets the Pixiv referrer on requests from the extension to Pixiv media hosts.

The extension uses Pixiv’s website interfaces. Changes to those interfaces can affect the feed or downloads.

## License

[MIT](LICENSE). The downloader is based on Pixiv-Downloader. See the [third-party notices](extension/THIRD-PARTY-NOTICES.txt) for licenses and attribution.
