<p align="center"><img src="icons/icon128.png" width="72" alt="MouseFlow mouse icon"></p>

<h1 align="center">MouseFlow</h1>

<p align="center">A faster browser workflow, built around the mouse you already own.</p>

<p align="center">
  <a href="LICENSE">MIT licensed</a> ·
  <a href="https://github.com/020zero/mouseflow/actions/workflows/ci.yml">Checks</a> ·
  <a href="PRIVACY.md">Privacy</a> ·
  <a href="docs/USER_GUIDE.md">User guide</a>
</p>

MouseFlow is a Manifest V3 extension for Chrome and Edge that brings smart copy,
middle-click paste, clipboard history, mouse gestures and a contextual action wheel
to a standard three-button mouse. No account, backend or telemetry.

![MouseFlow settings in dark mode](docs/images/settings-dark.png)

## What you can do

| Feature | How it works |
| --- | --- |
| Smart copy | Select text to copy it; use the selection toolbar for copy, search, translate and text transformations. |
| Middle-click paste | Paste at the caret in supported inputs, textareas and rich-text editors. Hold to open clipboard history. |
| Mouse gestures | Hold the right button, drag in a direction and release to navigate, copy, paste or manage tabs. |
| Quick action wheel | Hold right without moving, then choose an action suited to the page, selection, link or field. |
| Custom shortcuts | Assign mouse chords, wheel combinations and optional keyboard shortcuts to actions. |
| Your workspace | Pin clipboard entries, save snippets, choose a theme and exclude individual sites. |

<details>
<summary>See the action wheel and clipboard history</summary>

![Contextual action wheel on a sample page](docs/images/action-wheel.png)
![Clipboard history containing sample text](docs/images/clipboard-history.png)

Screenshots use bundled test pages and sample data.
</details>

## Install

Requires Chrome or Edge **116+**. There is no store listing for this release.

1. Download the extension ZIP from [Releases](https://github.com/020zero/mouseflow/releases), or clone this repository:
   ```sh
   git clone https://github.com/020zero/mouseflow.git
   ```
2. Extract the ZIP if needed. Keep the folder in a permanent location.
3. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
4. Choose **Load unpacked** and select the folder containing `manifest.json`.
5. Review settings and browser site access. Pin MouseFlow for quick access to its popup.

The extension tries to enable itself in existing tabs; reload a page if needed.
After updating the files, reload the extension from the extensions page.

## Privacy and permissions

Settings, clipboard history and snippets live in `chrome.storage.local`; MouseFlow
does not use browser sync or a remote database. Paste reads are not added to history.
Sensitive-field detection skips recognized password, payment and one-time-code
inputs, but it is heuristic and cannot identify every secret on a page.

**Clipboard history is not encrypted by MouseFlow.** Avoid copying secrets while
history capture is enabled, use exclusions and expiry settings, and clear saved
entries when needed. Settings exports also include saved snippets. Search sends
selected text to your default search provider;
Translate opens Google Translate with that text. Rich HTML can include remote
images that the destination page or editor may load when pasted.

MouseFlow requests clipboard access and access to all sites because its input
handlers run inside webpages. Review the full [privacy policy](PRIVACY.md) and
[permission table](docs/USER_GUIDE.md#permissions) before installing.

## Engineering

Built with vanilla JavaScript, HTML and CSS. There is no npm dependency tree,
framework runtime, remote script or build step required to load the extension.

- **Event-driven MV3 worker:** serialized history writes, tab actions and an on-demand offscreen clipboard bridge.
- **Input state machines:** gesture thresholds, hold timing, cancel paths and contextual actions.
- **Isolated UI:** overlays use a closed shadow root; reinjection tears down old listeners.
- **Clipboard pipeline:** plain and rich text handling, an HTML allowlist and editor paste integration.
- **Browser tests:** a Python standard-library CDP client drives trusted mouse input in a temporary profile.

Read the [architecture](docs/ARCHITECTURE.md) and [technical design notes](docs/TECHNICAL_PLAN.md).

## Develop and test

Use Node.js 20+ for repository checks and Python 3.10+ for packaging and browser tests.

```sh
node tools/check.mjs
python tests/e2e.py
python tests/e2e.py --browser edge
python tools/package.py
```

Browser tests need a recent Chrome/Edge with CDP `Extensions.loadUnpacked` support;
the extension's 116+ runtime minimum does not imply the test harness supports that
browser version. Tests use disposable browser profiles and sample pages, but they
do write to the system clipboard. Run them while you are not using the clipboard.

The packager writes an installable unpacked-extension ZIP and SHA-256 checksum
under `dist/`, using an explicit allowlist of runtime files. See
[CONTRIBUTING.md](CONTRIBUTING.md) for focused test runs and review expectations.

## Limitations

Browser internal pages, extension stores and the built-in PDF viewer restrict
extension input. Canvas editors such as Google Docs and Figma cannot use the
normal editable-HTML paste path. macOS/Linux context-menu behavior is implemented
but has not been verified on those systems. See the [full limitations](docs/USER_GUIDE.md#known-limitations).

## License and credits

[MIT](LICENSE) · Created and maintained by [020zero](https://github.com/020zero).
Icons are included as source SVG paths and a Python generator for the PNG mouse
icons. MouseFlow is an independent browser extension and is not affiliated with
the Mouseflow website analytics service.
