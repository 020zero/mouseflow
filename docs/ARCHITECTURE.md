# Architecture

MouseFlow runs directly from source as a Manifest V3 extension. There are no
runtime libraries to install or remote scripts to fetch.

```mermaid
flowchart LR
  Input[Mouse / keyboard / selection] --> Content[Content scripts]
  Content --> UI[Closed shadow DOM overlays]
  Content <-->|runtime messages| Worker[MV3 service worker]
  Content -->|settings| Storage[Local extension storage]
  Worker <--> Storage
  Options[Settings / popup] <--> Storage
  Worker <--> Offscreen[Offscreen clipboard bridge]
  Worker --> Tabs[Tabs / sessions / search APIs]
```

## Boundaries

- `lib/defaults.js` defines settings, supported inputs and action metadata.
- `lib/core.js` supplies gesture geometry, site matching, field heuristics,
  HTML filtering, settings validation and history reducers.
- `content/base.js` owns lifecycle, messaging, settings and the UI host.
- `content/clipboard.js` handles selection snapshots, copy/paste and history UI.
- `content/mouse.js` tracks button states, hold timers, gestures and shortcuts.
- `content/actions.js` dispatches actions to page editing or the service worker.
- `background/service-worker.js` serializes history mutations, prunes expired
  entries and performs privileged browser operations.
- `offscreen/` creates a DOM context for clipboard fallback when needed.

Content scripts use the browser's isolated extension world. A shadow root
contains overlays to isolate CSS; it is not a confidentiality boundary against
the site receiving pasted data. Settings changes are observed through storage
events. Re-injection tears down the old instance and its event listeners.

## Data and permissions

Storage is local to the browser profile. History records text, optional HTML,
timestamps, classification, pin state and a source hostname when supplied.
All frames on permitted sites can run content scripts. Sensitive-field checks
are heuristics, and clipboard data is not encrypted at rest by the extension.

Search and Translate open external services only through those actions. Pasting
hands the content to the target page. The HTML allowlist retains semantic markup,
including some remote image URLs; it does not promise offline rendering.
See [PRIVACY.md](../PRIVACY.md) for the user-facing policy.

## Verification and distribution

The browser-based unit suite covers core logic. The Python CDP harness loads
the extension into a disposable profile and uses trusted browser input against
local fixtures. CI has a source/package job and Windows Chrome/Edge browser jobs.
Browser versions and CDP support can affect the harness independently of the
extension's minimum runtime version.

`tools/package.py` builds a deterministic ZIP from an explicit runtime allowlist;
tests, source-control metadata, screenshots and development tools are excluded.
