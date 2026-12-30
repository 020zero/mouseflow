# Privacy policy

Applies to the source release of MouseFlow 1.0.1 in this repository.

## Data stored on your device

MouseFlow stores settings, copied text, optional formatted HTML, clipboard-entry
metadata (including the source hostname where supplied), pinned entries and saved
snippets in your browser profile using `chrome.storage.local`. It does not use
`chrome.storage.sync`, an account, analytics, telemetry or a backend.

History capture is enabled by default. You can turn it off, set its entry limit
and expiry, delete entries, clear history and exclude sites in Settings. Pinned
entries are exempt from automatic expiry and the unpinned-entry limit. Snippets
remain until you delete them. Settings exports contain preferences and saved
snippets, but not clipboard history. Review exports before sharing: snippets can
contain private text, and exclusions can identify sites you visit.

Stored data is not encrypted by MouseFlow. Local storage is not a password vault.
Anyone with access to the browser profile may be able to read it. Removing the
extension removes its extension storage from that profile; copies you exported
or made in backups are outside the extension's control.

## Clipboard and page access

Content scripts observe mouse, keyboard, selection and copy events on permitted
webpages. They implement the toolbar, history panel, gestures and paste actions.
MouseFlow reads the system clipboard when a paste action needs it; those reads
are not added to history. It records supported copies made in webpages and does
not poll the clipboard for copies made by other applications.

Recognized password, payment, OTP and similarly labelled fields are excluded
using field attributes and naming heuristics. These protections are incomplete:
unlabelled secrets, ordinary page text and custom editors may not be recognized.
Use site exclusions and disable capture for sensitive workflows. The enable
switch and site exclusions control behavior; browser site-access settings control
where the browser permits scripts to run.

## When information can leave your device

There are no background analytics or upload requests in the shipped extension.
Some actions intentionally use external services or webpage features:

- **Search** sends the selected text (up to 2,000 characters) to your browser's
  default search provider in a new tab.
- **Translate** opens Google Translate with the selected text (up to 5,000
  characters) and target language in the URL.
- **Open link/image** opens the chosen URL normally, subject to the browser and
  destination website's behavior.
- **Paste** gives the clipboard content to the target website/editor. Rich HTML
  may retain allowed remote image URLs; the editor or page can request those URLs.

These services and destination pages have their own privacy policies. Search and
Translate URLs can remain in browser history. Copying something locally is not
an instruction to search or translate it.

## Permissions

`storage` saves local data; `clipboardRead`/`clipboardWrite` and `offscreen`
provide clipboard access; `sessions` reopens closed tabs; `search` searches text;
`scripting` enables the extension in already-open tabs; `alarms` prunes history.
`<all_urls>` allows the mouse handlers to work across supported sites and frames.
File URLs and incognito access additionally depend on the browser's user controls.

## Questions

Use [GitHub Issues](https://github.com/020zero/mouseflow/issues) for general
questions without private data. See [SECURITY.md](SECURITY.md) for private
vulnerability reporting. This policy describes the repository's code, not an
independent security audit or a guarantee about modified third-party builds.
