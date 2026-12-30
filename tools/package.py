"""Build a deterministic unpacked-extension ZIP from explicit runtime files.

No third-party dependencies. Run from any directory: python tools/package.py
"""
import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent.parent
# Keep this list explicit: new development files must never enter a release by accident.
FILES = [
    'manifest.json', 'LICENSE', 'PRIVACY.md',
    'background/service-worker.js',
    'content/base.js', 'content/clipboard.js', 'content/actions.js',
    'content/mouse.js', 'content/main.js',
    'lib/defaults.js', 'lib/core.js',
    'offscreen/offscreen.html', 'offscreen/offscreen.js',
    'options/options.html', 'options/options.css', 'options/options.js',
    'popup/popup.html', 'popup/popup.css', 'popup/popup.js',
    'ui/icons.js', 'ui/page.css',
    'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png',
]


def main():
    manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
    version = manifest['version']
    if not version or any(c not in '0123456789.' for c in version):
        raise ValueError('Invalid extension version')
    referenced = [manifest['background']['service_worker'], manifest['options_page'],
                  manifest['action']['default_popup'], *manifest['icons'].values(),
                  *manifest['action']['default_icon'].values()]
    for script in manifest['content_scripts']:
        referenced.extend(script.get('js', []))
        referenced.extend(script.get('css', []))
    if not set(referenced).issubset(FILES):
        raise ValueError('Manifest references a file outside the release allowlist')
    for name in FILES:
        path = ROOT / name
        if not path.is_file() or path.is_symlink() or path.resolve() != path:
            raise ValueError(f'Missing or unsafe release file: {name}')
    out = ROOT / 'dist'
    out.mkdir(exist_ok=True)
    archive = out / f'mouseflow-{version}.zip'
    install = ('MouseFlow ' + version + '\n\nExtract this ZIP to a permanent folder.\n'
               'Open chrome://extensions or edge://extensions.\nEnable Developer mode.\n'
               'Choose Load unpacked and select the folder with manifest.json.\n'
               'Read PRIVACY.md before use. Source and full guide:\n'
               'https://github.com/020zero/mouseflow\n').encode('utf-8')
    payloads = {name: (ROOT / name).read_bytes() for name in FILES}
    payloads['INSTALL.txt'] = install
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name, data in sorted(payloads.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, data, compresslevel=9)
    with zipfile.ZipFile(archive) as zf:
        if set(zf.namelist()) != set(payloads) or zf.testzip() is not None:
            raise ValueError('Archive verification failed')
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    checksum = archive.with_suffix('.zip.sha256')
    checksum.write_text(f'{digest}  {archive.name}\n', encoding='utf-8')
    print(f'{archive.name}: {len(payloads)} files, {archive.stat().st_size:,} bytes')
    print(f'SHA-256: {digest}')


if __name__ == '__main__':
    main()
