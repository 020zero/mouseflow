# MouseFlow — Technical analysis and implementation plan

This document was written before the code. It records which Chrome Extension
API constraints shape the design, and how each requested feature is mapped onto
supported browser mechanisms. Where a requirement cannot be met exactly, the
limitation is stated here and in the README instead of being faked.

## 1. Chrome Extension API limitations that drive the design

| Constraint | Consequence for MouseFlow |
|---|---|
| Content scripts never run on `chrome://`, `edge://`, `chrome-extension://` pages of other extensions, the Chrome Web Store, the New Tab page or the PDF viewer. | Gestures, wheel shortcuts, toolbars and paste are unavailable on those pages. A gesture that *ends* a tab switch on such a page cannot suppress its context menu. Documented. |
| A page cannot open Chrome's native context menu programmatically. | A right-click is only ever *suppressed* after MouseFlow is sure it was a gesture/wheel/radial interaction. A press-and-release without movement or hold is left untouched so the native menu appears. |
| Windows and ChromeOS fire `contextmenu` on **release**; macOS and Linux fire it on **press**. | On Windows the design is exact. On macOS/Linux the menu event arrives before MouseFlow knows whether a gesture will follow, so MouseFlow suppresses it on press (only while gestures or the quick wheel are enabled) and lets a **double right-click** open the native menu. This is detected at runtime, not guessed from the user agent. |
| Mouse buttons, wheel and selection are only observable inside web pages (content scripts). There is no API for global mouse hooks. | All input handling is in a content script injected into every frame (`all_frames`). No background polling. |
| `navigator.clipboard` requires a secure context and a focused document; there is no clipboard *change* event. | Writing uses a synchronous `copy`-event hook (`execCommand('copy')`, allowed by `clipboardWrite`), then the async Clipboard API, then an offscreen document. History is built from copies that happen in pages (MouseFlow's own and the user's normal Ctrl+C / menu copies). Copies made in other applications are **not** recorded, because detecting them would require polling the clipboard. |
| Reading the clipboard requires `clipboardRead`; service workers have no DOM. | Paste reads through a `paste`-event hook in the content script (`execCommand('paste')`), falling back to an MV3 offscreen document (`reason: CLIPBOARD`). Reads are never written to history (a password manager may have put a password there). |
| Untrusted (synthetic) events cannot trigger native paste, and OS keystrokes cannot be simulated. | Insertion uses editing commands: `execCommand('insertText')` for `<input>`/`<textarea>` (keeps undo history and fires real `input` events React/Vue listen to); for `contenteditable`, a synthetic `paste` `ClipboardEvent` carrying a `DataTransfer` is dispatched first so rich editors (ProseMirror/Tiptap, Quill, Lexical, Slate, Draft.js, CKEditor 5) handle it through their own paste pipeline; if no editor claims it, `insertHTML`/`insertText` is used. Canvas-rendered editors (Google Docs, Figma, VS Code web, Monaco in some modes) do not expose an editable DOM and are not supported. |
| Undo/redo of custom editors are kept in JavaScript, not in the browser's undo stack. | Undo/Redo use `execCommand('undo'|'redo')`, which works for inputs, textareas and plain `contenteditable`. Editors with their own history may ignore it. Documented. |
| Middle-button `mousedown` starts autoscroll on Windows and primary-paste on Linux; `auxclick` opens links in a new tab. | MouseFlow cancels the middle-button default **only** inside supported editable fields (and on a link only after a long press has fired). Middle-click on links and autoscroll elsewhere remain native. A *hold* outside editable fields cannot be used for the history panel because autoscroll has already started by the time a hold is recognised; the history is reachable from the quick wheel instead. |
| Closing other tabs, tab switching, zoom, back/forward, reopening tabs and search need extension APIs. | Done in the service worker with `chrome.tabs`, `chrome.sessions` and `chrome.search` (uses the user's default search engine). The `tabs` permission is not needed. |
| MV3 service workers are terminated when idle. | The worker keeps no state in memory; history/snippets/settings live in `chrome.storage.local` and writes go through a serialising queue. |

## 2. Permissions (and why)

| Permission | Used for |
|---|---|
| `storage` | Settings, clipboard history, snippets — `chrome.storage.local` only, never browser sync. Search/Translate and paste have separate data-sharing implications; see PRIVACY.md. |
| `clipboardRead` | Middle-click paste / gesture paste reading the system clipboard. |
| `clipboardWrite` | Copy without a user gesture (e.g. after an async step). |
| `offscreen` | Clipboard fallback when the page cannot do it (insecure origin, unfocused document). |
| `sessions` | Reopen closed tab. |
| `search` | Search selected text with the user's default engine. |
| `scripting` | Inject the content script into tabs that were already open when MouseFlow is installed or updated. |
| `alarms` | One hourly alarm that removes expired clipboard history (no polling of pages or clipboard). |
| host `<all_urls>` | The content script must run on pages to observe the mouse. |

Not requested as named API permissions: `tabs`, `history`, `webRequest`,
`contextMenus`, `identity`. The manifest does request broad host access through
`<all_urls>` so content scripts can run across permitted sites.

## 3. Architecture

```
manifest.json (MV3)
background/service-worker.js   event-driven router: tabs, zoom, sessions, search,
                               history/snippet storage (single writer), offscreen bridge
offscreen/offscreen.{html,js}  clipboard read/write fallback, closed after 30 s idle
lib/defaults.js                settings schema, defaults, action catalogue
lib/core.js                    pure logic: direction classification, field detection,
                               sensitive-field rules, HTML sanitiser, text transforms,
                               host matching, history reducer (unit-tested)
ui/icons.js                    monochrome inline SVG icon set
content/
  base.js        settings, messaging, teardown, shadow-DOM UI root, toast
  clipboard.js   copy/paste engine, selection toolbar, auto copy, history panel,
                 middle-click paste/hold, link long-press
  actions.js     single action executor used by gestures, wheel, toolbar, radial
  mouse.js       right-button state machine: gesture, quick wheel, wheel, rocker
  main.js        boot / re-injection hand-over
options/         settings page (mouse diagram, gestures, clipboard manager…)
popup/           toolbar popup (site toggle, quick actions, recent clips)
tests/           in-browser unit tests, fixtures, CDP end-to-end runner
```

All listeners are registered on `window` in the capture phase with an
`AbortController` signal so an orphaned script (after an extension update) can
detach itself completely. `mousemove` work is skipped unless a right-button
interaction is in progress.

### Right-button state machine (content/mouse.js)

```
idle --right down--> pending (start hold timer if quick wheel enabled)
pending --move ≥ threshold--> gesture   (hold timer cancelled)
pending --hold timer--> radial          (movement now selects a sector)
pending --wheel--> wheel                (each notch = one action, cooldown)
pending --left down (rocker on)--> rocker (forward)
gesture --left down / Esc--> cancelled
any --release--> execute (gesture: direction of the net vector, cancelled if the
                 pointer returned inside the threshold; radial: highlighted sector)
                 and swallow the following contextmenu
pending --release--> nothing; native context menu appears
```

## 4. Build phases

1. Smart copy (selection detection, auto copy, toolbar), middle-click paste,
   clipboard history storage + panel.
2. Directional gestures with trail and preview; wheel tab switching.
3. Quick action wheel with context adaptation; rocker and optional wheel combos.
4. Productivity actions (copy link/image/page URL, tabs, text transforms,
   append, snippets, pinned items, search).
5. Settings page and popup.
6. Tests: in-browser unit tests for pure logic and a CDP end-to-end runner that
   loads the unpacked extension in Chromium and drives real (trusted) mouse
   input against fixture pages.

## 5. Test matrix

Gesture conflicts (gesture vs. quick wheel vs. plain right-click vs. page
custom menus), accidental activation (sub-threshold jitter, short holds),
clipboard permissions (secure vs. insecure origins, offscreen fallback),
editable fields (input, textarea, contenteditable, React-style controlled input,
rich editor paste handler), sensitive fields (password, `autocomplete=cc-*`,
one-time codes), browser navigation (back/forward), tab management (next/prev,
close, wheel switching, context-menu suppression in the newly activated tab),
middle-click on links (short = native new tab, long = copy), normal wheel
scrolling, site exclusions, and teardown on re-injection.
