# MouseFlow

A Manifest V3 Chrome extension for a standard three-button mouse (left, right,
middle/wheel). It makes copying, pasting, navigating and tab management faster
without touching the keyboard.

No account, backend or analytics. Clipboard history is stored locally. Search
and Translate send selected text to their providers when you invoke those actions.
Read the [privacy policy](../PRIVACY.md) for storage and data-sharing details.

---

## Install (unpacked)

1. Download or clone this folder (`mouseflow/`) somewhere permanent. Chrome
   loads it from that location, so don't delete or move it afterwards.
2. Open `chrome://extensions` (in Edge: `edge://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `mouseflow` folder (the one that
   contains `manifest.json`).
5. The settings page opens. Pin MouseFlow from the puzzle-piece menu if you want
   the toolbar popup.

Tabs that were already open get MouseFlow injected automatically. If a page
does not respond, reload it once.

To update after changing files, click the reload icon on the MouseFlow card in
`chrome://extensions`.

Requires Chrome or Edge 116 or newer.

---

## What it does

### Clipboard

| Action | How |
|---|---|
| **Auto copy** | Drag across text, or double-/triple-click a word or paragraph. A small “Copied” note appears by the cursor. A plain click never copies. Auto copy also works in ordinary text fields and supported editors by default. You can turn it off under Clipboard. If double-click is assigned to Paste, that action keeps the existing clipboard instead of copying the word selected by the double-click. |
| **Selection toolbar** | Shown just above the selection (below it when there is no room above): **Copy, Cut** (in fields), **Search, Translate, Append**. **⋯** opens a second row: copy without extra whitespace, UPPERCASE, lowercase, paste as plain text (in fields) and history. |
| **Middle-click paste** | Middle-click inside an input, textarea or rich-text editor to paste the system clipboard. If the field was not focused, the caret is placed where you clicked. |
| **Clipboard history** | Middle-click and **hold** (400 ms by default) inside a text field. Click an item to paste it. The panel has **Recent / Pinned / Snippets** tabs, search, pin and delete buttons, and a *Plain text* option. Outside text fields, open it from the quick wheel; clicking an item there copies it. |
| **Append** | Adds the selection to the newest clipboard entry (separator configurable), so several pieces of text end up in one entry. |
| **Formats** | Plain text, multi-line text, URLs and formatted HTML. Formatted text is reduced to safe semantic formatting (bold, italic, links, lists, headings, tables, code). Single-line inputs get line breaks turned into spaces. |
| **Snippets** | Saved reusable text, managed in Settings → History & snippets and inserted from the history panel. |

### Right button

| Action | How |
|---|---|
| **Normal right click** | Unchanged. The browser's context menu opens. |
| **Gestures** | Hold right, drag, release. A trail and a preview label (“Back”, “Copy” …) show what will happen. Nothing runs until you release. |
| **Cancel a gesture** | Move back to the starting point, click the left button, or press Esc, then release. |
| **Quick wheel** | Hold right **without moving** (450 ms). A ring of actions opens around the cursor. Move toward one and release. Release in the centre to cancel. |
| **Switch tabs** | Hold right and scroll: up = previous tab, down = next tab. |

Default gestures (all can be reassigned to any of 30+ actions):

```
 ↖ Copy        ↑ New tab        ↗ Paste
 ← Back                         → Forward
 ↙ Prev tab    ↓ Close tab      ↘ Next tab
```

The quick wheel adapts to what is under the cursor:

| Context | Actions |
|---|---|
| Text field with a selection | Copy, Cut, Paste, Search, Undo, Redo, Select all, History |
| Text field | Paste, Paste as plain text, Undo, Redo, Select all, History |
| Selected text | Copy, Search, Translate, Append, Copy without whitespace, UPPERCASE (copied), Select all, History |
| Link | Copy link, Open in background tab, Copy link text, Copy page URL, Back, History |
| Image | Copy image URL, Open image in new tab, Copy page URL, Back, Forward, History |
| Page | Back, Forward, Reload, Copy page URL, Reopen closed tab, Duplicate tab, Select all, History |

### Shortcuts (fully customisable)

Every mouse input below can run any action. Change them in **Settings → Shortcuts**: pick an input, then pick what it does (or *Nothing* to turn it off). Settings are saved immediately.

| Input | Default |
|---|---|
| Double-click (left) | Nothing |
| Click in a text field (middle) | Paste |
| Hold in a text field (middle, hold time set below) | Clipboard history |
| Middle held + wheel up / down | Nothing |
| Right held + wheel up / down | Previous tab / Next tab |
| Right held + left click | Nothing |
| Left held + wheel up / down | Nothing |
| Left held + right click | Nothing |

Examples:

- **Paste on double-click**: set *Double-click* to *Paste*. The browser still selects the word first, and paste replaces that selection.
- **Paste with the wheel**: set *Right held + wheel up* to *Paste*.
- **Back on left + right click** (the old rocker): set *Left held + right click* to *Back*.

Notes:

- Ordinary scrolling can't be remapped, because that would stop pages scrolling.
- Wheel and chord actions apply only while the button is held. Holding a button without the matching action keeps normal behaviour.
- A left double-click in a text field places the caret or selects a word, as usual. The action runs after that.
- Other middle-click behaviour is unchanged: opening links in a new tab and autoscroll still happen outside text fields.

| Action | How |
|---|---|
| **Copy a link** | Hold the middle button on a link (400 ms). A quick middle-click still opens the link in a new tab. |
| **Normal scrolling** | Unchanged. The wheel only does something extra while a bound button is held. |

### Changing the Paste shortcut

In **Settings > Mouse shortcuts**, use **Paste with** to move Paste to another
mouse input, such as left double-click or right-held + left click. The input
list below also lets you assign Paste to several inputs or choose another action.
Changes save immediately and remain after reopening settings. Gesture assignments
are managed separately in **Gestures**.

**Keyboard shortcuts** are optional. Click **Add shortcut**, choose an action,
and record a combination using Ctrl or Meta. Duplicate combinations and common
browser/editing shortcuts are rejected. Press Esc to cancel recording. Shortcuts
work on supported webpages, respect exclusions and the main enable switch, and
skip sensitive fields. The browser or operating system can reserve other keys
before an extension sees them.

### Other actions

Copy link, copy link text, copy image URL, copy page URL, reopen closed tab,
duplicate tab, reload, new tab, close tab, **close other tabs** (asks for
confirmation first; pinned tabs are kept), zoom in/out/reset, scroll to top or
bottom, undo, redo, select all, paste without formatting, remove extra
whitespace, UPPERCASE/lowercase. In a text field case conversion replaces the
selection; on read-only text it copies the converted text.

### Toolbar popup

Turn MouseFlow on or off, turn it off for the current site, copy the page URL,
reopen closed tab, duplicate, reload, close other tabs, reset zoom, and copy
recent clipboard entries.

### Settings page

- **Interactive mouse diagram**: hover or click a button to see everything bound to it.
- **Gesture grid**: one dropdown for each of the eight directions.
- **Clipboard management**: browse, search, pin, delete and copy history entries; clear unpinned entries or everything; expiry (1 h / 24 h / 7 days / 30 days / never); maximum size.
- **Snippets**: add, edit, delete.
- **Sensitivity**: gesture movement threshold, quick-wheel hold time, middle-button hold time, minimum selection length, wheel step delay.
- **Website exclusions**: MouseFlow is completely inactive on listed domains and their subdomains.
- **Feature toggles** for each part, light/dark/system theme, export/import settings, reset, delete all data.
- **Try it**: a practice area on the settings page itself.

---

## Preventing accidental actions

- A right press only becomes a gesture after it moves past the threshold (14 px by default, 6–60 px).
- The quick wheel needs the right button held still for 450 ms (250–1200 ms). Shorter presses are ordinary right clicks.
- Gestures and quick-wheel choices run on **release**, and can be cancelled before that.
- Auto copy needs a deliberate selection: a drag of at least 4 px or a double/triple click, and at least N characters (default 2).
- Wheel actions are rate-limited (90 ms by default) so free-spinning wheels don't skip several tabs.
- The middle button is taken over only inside supported editable fields, or on a link once a long press has fired.

---

## Privacy and security

- **No background telemetry.** There is no backend, account or analytics. Search,
  Translate and opening URLs use external services; rich HTML can include remote images.
- Everything is stored in `chrome.storage.local` in your browser profile. Sync storage is not used.
- **Sensitive-field heuristics:** recognized password fields (including observed
  show-password toggles), payment/OTP autocomplete values and sensitive names,
  IDs, aria-labels or placeholders are skipped. These checks do not identify all
  secrets, custom fields or sensitive text elsewhere on a page. Use exclusions
  or disable history capture for sensitive work.
- **Local storage is not encrypted by MouseFlow.** History and snippets may contain
  private text and source hostnames. Settings exports also include saved snippets.
  Review expiry settings and delete saved data as needed.
- **Clipboard reads are never stored.** When you middle-click to paste, MouseFlow reads the system clipboard but does not add it to history, because it could hold a password copied from a password manager.
- History expiry plus manual deletion (single entries, unpinned, or everything). Expired entries are removed by a single hourly alarm, at browser start, and whenever history is opened.
- Per-site exclusions, plus a one-click toggle in the popup.
- **Search** uses your default search engine (`chrome.search`). **Translate** opens Google Translate with the selected text. These actions may be invoked by the toolbar, gestures, wheel or configured shortcuts.

### Permissions

| Permission | Why |
|---|---|
| `storage` | Settings, history and snippets (local only). |
| `clipboardRead`, `clipboardWrite` | Paste and copy using browser clipboard commands. |
| `offscreen` | Clipboard fallback when a page cannot access the clipboard itself. |
| `sessions` | Reopen closed tab. |
| `search` | Search the selection with your default search engine. |
| `scripting` | Inject MouseFlow into tabs that were already open when it was installed or updated. |
| `alarms` | Hourly removal of expired history entries. |
| Access to all sites | Mouse input can only be observed by a script running in the page. |

Not requested: `tabs`, `history`, `webRequest`, `cookies`, `contextMenus`, or any remote server.

---

## Known limitations

These come from Chrome's extension platform. MouseFlow does not claim to work
around them.

- **Restricted pages.** Chrome does not let extensions run on `chrome://` pages, the Chrome Web Store, the New Tab page, the built-in PDF viewer or `view-source:`. MouseFlow does nothing there. If you switch tabs with *right button + wheel* and let go over such a page, its context menu opens.
- **macOS and Linux open the context menu on press**, before MouseFlow can tell whether you are starting a gesture. While gestures, the quick wheel or any bound right-button shortcut is on, MouseFlow holds that menu back; **right-click twice quickly** to open the browser menu (a one-time hint explains this). Windows and ChromeOS open the menu on release, so a single right click works normally there. MouseFlow detects which behaviour the platform has while it runs; the macOS/Linux path has not been tested on those systems.
- **Copies made in other applications are not recorded in history.** Chrome has no clipboard-change event, and MouseFlow does not poll. Middle-click paste still pastes whatever is on the system clipboard, including content from other apps.
- **Canvas-based editors** (Google Docs, Sheets and Slides, Figma, some code editors) draw their own text instead of using editable HTML, so middle-click paste, undo/redo and the history panel can't insert into them. Use the browser's own paste there, or add the site to exclusions.
- **Editors with their own undo history** (e.g. ProseMirror/Tiptap, Lexical) may ignore MouseFlow's Undo/Redo, which use the browser's undo stack. Paste does work in these editors: MouseFlow passes a paste event through the editor's own paste handling.
- **Pages that use the right button themselves** (maps, games, drawing apps) may react to a right-drag as well as MouseFlow. Exclude those sites.
- **Images:** MouseFlow copies an image's URL, not the image data.
- **Iframes:** gestures that start inside a frame draw their trail inside that frame only. MouseFlow's overlays are not visible over fullscreen video.
- **Middle-button hold outside text fields** cannot open the history panel, because Windows autoscroll has already started by then. Use the quick wheel's *Clipboard history*.
- **Linux primary-selection paste** on middle-click is suppressed inside fields so text isn't pasted twice. This was not tested on a Linux machine.

---

## Development

### Project layout

```
manifest.json
background/service-worker.js   tabs, zoom, sessions, search, history storage, offscreen bridge
offscreen/                     clipboard fallback document (reason: CLIPBOARD)
lib/defaults.js                settings schema, defaults, action catalogue
lib/core.js                    pure logic: directions, fields, sensitive-field rules, sanitiser, history
ui/icons.js, ui/page.css       monochrome SVG icons, shared page styles
content/base.js                lifecycle, settings, messaging, shadow-DOM UI, toast, confirm
content/clipboard.js           copy/paste engine, auto copy, toolbar, middle button, history panel
content/actions.js             single executor for all actions
content/mouse.js               right-button state machine, gestures, quick wheel, shortcut dispatch
content/main.js                boot
options/                       settings page
popup/                         toolbar popup
tests/                         unit tests, fixtures, CDP end-to-end runner
tools/make_icons.py            regenerates icons/ (standard library only)
docs/TECHNICAL_PLAN.md         API analysis and design
```

Design notes:

- All content-script listeners are registered in the capture phase with one
  `AbortController`. When the extension is updated, the old script removes all
  of them before the new one starts, so actions never run twice.
- `mousemove` does work only while a right-button interaction or a middle-button
  long press is in progress. Nothing polls.
- MouseFlow's UI lives in a closed shadow root, so page CSS can't affect it and
  its CSS can't affect the page.
- Clipboard writes use a one-shot `copy`-event hook (`execCommand('copy')`),
  then the async Clipboard API, then the offscreen document. Reads use a one-shot
  `paste`-event hook, then the offscreen document. No operating-system keystrokes
  are simulated.
- Inserting text uses `execCommand('insertText')` for inputs and textareas. This
  keeps the undo history and fires real `input` events, so React and Vue fields
  update. For `contenteditable`, MouseFlow first dispatches a `paste` event
  carrying a `DataTransfer` so rich editors handle it through their own paste
  pipeline, and falls back to `insertHTML`/`insertText` if no editor handles it.

### Tests

**Unit tests** cover direction classification, quick-wheel sectors, field
detection, sensitive-field rules, the HTML sanitiser, whitespace cleaning, site
matching, the history reducer and settings validation. Open
`chrome-extension://<id>/tests/unit.html`, or let the end-to-end runner do it.

**End-to-end tests** load the unpacked extension into a fresh, temporary
headless Chrome profile and drive it with trusted mouse input through the
DevTools protocol. They need only Python 3 (standard library):

```powershell
python tests/e2e.py
```

```powershell
python tests/e2e.py --browser edge
```

```powershell
python tests/e2e.py --headed -k gesture
```

Set `MF_SHOTS=<folder>` to save light and dark screenshots of the toolbar,
history panel, quick wheel, gesture preview, settings page and popup.

What the suite checks (test counts evolve; see the runner output and CI for current results):

- Auto copy on drag selection; a plain click doesn't copy; toolbar Search opens a tab.
- Middle-click paste into a textarea, an input (line breaks flattened, React-style `input` event fired, undoable), `contenteditable` (formatting kept, `<script>` removed) and an editor that handles its own paste (text inserted exactly once).
- Middle-hold opens the history panel without pasting; clicking an item pastes it; panel search filters.
- Card-number and password fields: never recorded, no toolbar, no history panel.
- Ctrl+C copies on pages are recorded.
- A normal right click, sub-threshold jitter and a short hold all reach the page as an un-prevented `contextmenu` (native menu kept).
- Back/forward gestures navigate, and the context menu is suppressed afterwards. The trail and preview appear; returning to the start cancels; a left click cancels.
- Copy (↖) and paste (↗) gestures; next, previous, new and close tab gestures.
- Right button + wheel switches tabs both ways, suppresses the context menu in the newly active tab, and a later plain right click is native again. Normal wheel scrolling still works.
- Quick wheel: paste in a field; context-specific actions for links, images and pages; release in the centre cancels; Copy link.
- A short middle-click on a link opens a new tab; a long press copies the link and opens no tab.
- Append and uppercase conversion.
- A bound left-held wheel action (for example zoom) swallows the click that follows, so links don't open.
- Site exclusion turns everything off live and back on without reloading.
- History expiry (pinned entries kept) and size limit.
- Re-injection: the old instance detaches and paste happens exactly once.
- Offscreen clipboard read/write including HTML.
- Close other tabs: Cancel keeps tabs, confirming closes them; reopen closed tab and duplicate.
- Settings page (diagram, gesture grid, saving) and popup render.
- Idle `mousemove` cost of about 1.5–2 µs per event.

The tests can't see the native context menu itself. They check that the
`contextmenu` event reaches the page un-prevented, which is what makes Chrome
show it. They also use DevTools input rather than physical hardware, and ran on
Windows only. macOS/Linux behaviour (menu on press) is implemented but was not
tested on those systems.

### Regenerating icons

```powershell
python tools/make_icons.py
```
