// Repository hygiene and syntax checks. No package install required.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fail = message => { console.error(message); process.exitCode = 1; };
const skip = new Set(['.git', 'node_modules', 'dist', '__pycache__', 'work']);
function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (skip.has(entry.name)) continue;
    if (entry.isSymbolicLink()) { fail(`Unexpected symlink: ${relative(root, path)}`); continue; }
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}
const files = [...walk(root)];
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
if (manifest.manifest_version !== 3) fail('Expected Manifest V3');
if (manifest.key || manifest.update_url) fail('Do not publish a private extension key or custom update URL');
const refs = [manifest.background.service_worker, manifest.options_page,
  manifest.action.default_popup, ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  ...manifest.content_scripts.flatMap(s => [...(s.js || []), ...(s.css || [])])];
for (const ref of refs) {
  const path = resolve(root, ref);
  if (!path.startsWith(root + sep) || !existsSync(path)) fail(`Invalid manifest reference: ${ref}`);
}
for (const name of ['README.md', 'LICENSE', 'PRIVACY.md', 'SECURITY.md', 'CONTRIBUTING.md']) {
  if (!existsSync(join(root, name))) fail(`Missing project document: ${name}`);
}

// High-confidence patterns only. This is a hygiene check, not a complete secret scanner.
const credentialPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{50,}\b/,
  /\bAKIA[A-Z0-9]{16}\b/,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}\b/
];
let scripts = 0;
for (const path of files) {
  const rel = relative(root, path).replaceAll('\\', '/');
  if (/(?:^|\/)(?:\.env(?:\..*)?|credentials[^/]*\.json)$|\.(?:pem|key|p12|pfx|crx|sqlite|db|har)$/i.test(rel)) {
    fail(`Sensitive/local file must not be published: ${rel}`);
  }
  if (/\.(?:js|mjs)$/.test(path)) {
    scripts++;
    const result = spawnSync(process.execPath, ['--check', path], { encoding: 'utf8' });
    if (result.status !== 0) fail(`Syntax error in ${rel}: ${result.stderr || result.error}`);
  }
  if (!/\.(?:js|mjs|json|html|css|md|py|ya?ml)$/.test(path)) continue;
  const content = readFileSync(path, 'utf8');
  if (credentialPatterns.some(pattern => pattern.test(content))) fail(`Possible credential in ${rel}; inspect locally`);
  if (/[A-Z]:\\Users\\[^\\\r\n]+\\/i.test(content)) fail(`Personal Windows path in ${rel}`);
  if (path.endsWith('.md')) {
    for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
      const target = match[1].split('#')[0];
      if (!target || /^(?:https?:|mailto:)/i.test(target)) continue;
      const local = resolve(dirname(path), target);
      if (!local.startsWith(root + sep) || !existsSync(local)) fail(`Broken local link in ${rel}: ${target}`);
    }
  }
}
if (!process.exitCode) console.log(`Passed: ${scripts} JavaScript syntax checks, manifest references, document links and publication hygiene.`);
