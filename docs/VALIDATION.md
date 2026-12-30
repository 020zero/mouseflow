# Validation of the initial public-source preparation

Validated locally on Windows with Chrome 159 and Edge 159:

- The full CDP runner reports **49 passed, 0 failed** on each browser.
- The runner includes **24 unit tests** covering core helpers and privacy guards.
- The screenshot helper captured sample UI on Chrome; it was skipped on Edge.
- `node tools/check.mjs` passes JavaScript syntax, manifest references,
  documentation links and high-confidence publication-hygiene checks.
- `python tools/package.py` creates a ZIP with **26 allowlisted files**,
  checks the archive integrity and writes a SHA-256 checksum.

The screenshots in the README are actual extension UI captured with synthetic
data. The original Downloads build was used as input; publication preparation
was done in a separate directory.

No obvious embedded credentials or personal local paths were identified in the
source review. This is not a complete secret scan or independent security audit.
Clipboard handling still relies on broad site access and sensitive-field
heuristics; history is not encrypted by the extension. See the privacy policy.

macOS/Linux behavior remains unverified. The workflow configuration is included;
its hosted results are separate from these local results and appear under the
repository's Actions tab after publication.
