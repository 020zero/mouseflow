# Contributing

Bug reports, documentation improvements and focused pull requests are welcome.
By submitting a contribution, you agree it can be distributed under the project's
[MIT license](LICENSE). Include attribution and license information for any new
third-party code or assets.

## Local setup

Clone the repository and load its root as an unpacked extension. Runtime files
have no package-install or compilation step. Use Node.js 20+ and Python 3.10+
for the development tools; Python dependencies are standard-library only.

```sh
node tools/check.mjs
python tests/e2e.py
python tests/e2e.py --browser edge
python tests/e2e.py --headed -k gesture
python tools/package.py
```

The browser harness uses CDP `Extensions.loadUnpacked`; use a recent browser
that exposes this method and the `--enable-unsafe-extension-debugging` flag.
Tests launch a fresh temporary profile and localhost fixture server. They
change the system clipboard, so run them outside an active clipboard workflow.
`--headed` opens a visible browser intentionally. With no flag it is headless.
Set `MF_SHOTS` to a local folder to capture screenshots containing fixture data.

The unit page can also run at `chrome-extension://<id>/tests/unit.html` in a
development checkout. Release ZIPs intentionally omit tests and development tools.

## Changes and reports

- Keep changes small and describe the user-visible behavior and validation.
- Follow the surrounding plain-JavaScript style; avoid runtime dependencies.
- For clipboard, gesture or settings behavior, update the relevant existing tests.
- Keep documentation consistent with permissions, actual storage and network behavior.
- Do not include credentials, clipboard dumps, private URLs, browser profiles or
  screenshots containing personal data. Use minimal synthetic test cases.
- Use the private process in [SECURITY.md](SECURITY.md) for vulnerabilities.

## Release checklist

Update the manifest version and changelog when shipping behavior changes. Run
repository checks and the browser suite, inspect `dist/` ZIP contents, and attach
only the generated ZIP/checksum to a GitHub release. Document untested platforms
and known failures accurately. Creating a GitHub release is a maintainer action;
CI does not publish artifacts automatically.
