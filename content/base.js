/* MouseFlow — content script base: lifecycle, settings, messaging, UI root. */
(function (root) {
  'use strict';
  const MF = root.MF;

  // A previous copy of the script (extension updated/reloaded) detaches first.
  if (MF.app && typeof MF.app.teardown === 'function') {
    try { MF.app.teardown(); } catch (_) { /* already gone */ }
  }

  const ctl = new AbortController();
  const timers = new Set();
  const A = (MF.app = {
    settings: MF.normalizeSettings(null),
    loaded: false,
    excluded: false,
    torn: false,
    suppressContext: false,     // swallow the next contextmenu
    selfCopy: false,
    selfPaste: false,
    pointer: { x: 0, y: 0 },
    modules: []
  });

  /* ---------- lifecycle ---------- */

  A.on = (target, type, fn, opts) => {
    const o = Object.assign({ capture: true }, opts || {}, { signal: ctl.signal });
    target.addEventListener(type, fn, o);
  };

  A.later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  A.cancel = id => { if (id != null) { clearTimeout(id); timers.delete(id); } };

  A.alive = () => {
    if (A.torn) return false;
    let ok = false;
    try { ok = !!(chrome.runtime && chrome.runtime.id); } catch (_) { ok = false; }
    if (!ok) A.teardown();
    return ok;
  };

  A.teardown = () => {
    if (A.torn) return;
    A.torn = true;
    ctl.abort();
    timers.forEach(clearTimeout);
    timers.clear();
    for (const m of A.modules) { try { m.teardown && m.teardown(); } catch (_) {} }
    if (A.host) A.host.remove();
    try { chrome.storage.onChanged.removeListener(onStorage); } catch (_) {}
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch (_) {}
  };

  /** Whether MouseFlow should react to input on this page right now. */
  // XML/SVG documents cannot host the shadow-DOM UI, so MouseFlow stays out of them.
  const htmlDoc = typeof HTMLDocument !== 'undefined' && document instanceof HTMLDocument;
  A.active = () => htmlDoc && A.loaded && A.settings.enabled && !A.excluded && !A.torn;

  /* ---------- messaging ---------- */

  A.send = async msg => {
    if (!A.alive()) return { ok: false, error: 'MouseFlow was updated — reload the page' };
    try {
      const r = await chrome.runtime.sendMessage(msg);
      return r || { ok: false, error: 'No response' };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  };

  function onMessage(msg) {
    if (!msg || A.torn) return;
    if (msg.type === 'suppressContextMenu') A.armContextSuppression(8000);
  }

  /** Swallow the context menu that follows the current right-button release. */
  A.armContextSuppression = maxMs => {
    A.suppressContext = true;
    A.cancel(A._suppressTimer);
    A._suppressTimer = A.later(() => { A.suppressContext = false; }, maxMs || 1500);
  };

  /* ---------- settings ---------- */

  function applySettings(raw) {
    A.settings = MF.normalizeSettings(raw);
    let host = '';
    try { host = location.hostname; } catch (_) {}
    A.excluded = MF.hostMatches(host, A.settings.excludedSites);
    A.loaded = true;
    applyTheme();
    for (const m of A.modules) { try { m.onSettings && m.onSettings(A.settings); } catch (_) {} }
  }

  function onStorage(changes, area) {
    if (A.torn) return;
    if (area === 'local' && changes.settings) applySettings(changes.settings.newValue);
  }

  A.init = async () => {
    try {
      chrome.storage.onChanged.addListener(onStorage);
      chrome.runtime.onMessage.addListener(onMessage);
      const { settings } = await chrome.storage.local.get('settings');
      applySettings(settings);
    } catch (_) {
      A.teardown();
    }
  };

  /* ---------- UI root (closed shadow DOM) ---------- */

  const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.mf-root{--bg:#fff;--fg:#1c1c1e;--muted:#8a8a8e;--line:rgba(0,0,0,.08);--hover:rgba(0,0,0,.05);--active:rgba(0,0,0,.08);
  --sel:#ededef;--inv-bg:#1c1c1e;--inv-fg:#f5f5f7;--accent:#2f6fde;--err:#ff8a80;
  --ring:0 0 0 1px rgba(0,0,0,.07),0 8px 24px -4px rgba(0,0,0,.14),0 2px 6px rgba(0,0,0,.05);
  font:12px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg);-webkit-font-smoothing:antialiased}
.mf-root.dark{--bg:#252527;--fg:#ececee;--muted:#8e8e93;--line:rgba(255,255,255,.08);--hover:rgba(255,255,255,.06);
  --active:rgba(255,255,255,.1);--sel:#38383b;--inv-bg:#f2f2f4;--inv-fg:#1c1c1e;--accent:#7aa7ff;--err:#c62828;
  --ring:0 0 0 1px rgba(255,255,255,.08),0 8px 24px -4px rgba(0,0,0,.6),0 2px 6px rgba(0,0,0,.3)}
.mf-i{display:block;flex:none}
.panel{position:fixed;pointer-events:auto;background:var(--bg);color:var(--fg);border-radius:8px;box-shadow:var(--ring)}
button{all:unset;cursor:default;display:inline-flex;align-items:center;justify-content:center;gap:6px;
  color:inherit;border-radius:5px;font:inherit}
button:hover{background:var(--hover)}button:active{background:var(--active)}
button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}

/* toast + gesture hint: small inverse pills */
.toast,.hint{position:fixed;pointer-events:none;display:flex;align-items:center;gap:5px;height:24px;padding:0 9px 0 7px;
  background:var(--inv-bg);color:var(--inv-fg);border-radius:6px;white-space:nowrap;font-weight:500;
  box-shadow:0 4px 12px rgba(0,0,0,.18)}
.toast{transition:opacity .12s ease}
.toast.err .mf-i{color:var(--err)}.toast.hide{opacity:0}
.hint.none{opacity:.72}

/* selection toolbar */
.bar{display:flex;align-items:center;gap:1px;padding:3px}
.bar button{width:26px;height:26px;color:var(--fg)}
.bar button.on{background:var(--active)}
.bar .sep{width:1px;height:14px;background:var(--line);margin:0 3px}

/* history panel */
.hist{width:300px;display:flex;flex-direction:column;max-height:360px;overflow:hidden}
.hist .top{display:flex;align-items:center;gap:2px;padding:4px 4px 4px 10px;border-bottom:1px solid var(--line)}
.hist .top .mf-i{color:var(--muted)}
.hist .q{all:unset;flex:1;min-width:0;height:26px;padding:0 6px;font:inherit;color:var(--fg)}
.hist .q::placeholder{color:var(--muted)}
.hist .q::-webkit-search-cancel-button{display:none}
.hist .top button{width:24px;height:24px;color:var(--muted)}
.hist .top button:hover{color:var(--fg)}
.hist .top button.on{color:var(--fg);background:var(--active)}
.hist .tabs{display:flex;align-items:center;gap:12px;padding:6px 10px 2px;font-size:11px}
.hist .tabs button{all:unset;color:var(--muted);cursor:default;padding:1px 0}
.hist .tabs button:hover{color:var(--fg)}
.hist .tabs button.on{color:var(--fg);font-weight:600}
.hist .tabs .grow{flex:1}
.hist .tabs .note{color:var(--muted)}
.hist ul{list-style:none;margin:0;padding:2px 4px 4px;overflow:auto;flex:1;scrollbar-width:thin}
.hist li{display:flex;align-items:flex-start;gap:6px;padding:6px;border-radius:5px;min-height:30px}
.hist li:hover{background:var(--hover)}
.hist li .t{flex:1;min-width:0;white-space:pre-wrap;word-break:break-word;display:-webkit-box;-webkit-line-clamp:2;
  -webkit-box-orient:vertical;overflow:hidden}
.hist li .m{color:var(--muted);font-size:11px;flex:none;line-height:17px}
.hist li .acts{display:none;flex:none;margin:-2px -2px -2px 0}
.hist li:hover .acts{display:flex}.hist li:hover .m{display:none}
.hist li .acts button{width:20px;height:20px;color:var(--muted)}
.hist li .acts button:hover{color:var(--fg)}
.hist li .k{flex:none;color:var(--muted);line-height:17px;padding-top:2px}
.hist .empty{display:block;padding:22px 10px;color:var(--muted);text-align:center;min-height:0}
.hist .empty:hover{background:none}

/* confirm */
.confirm{padding:12px;width:240px}
.confirm p{margin:0 0 12px}
.confirm .acts{display:flex;justify-content:flex-end;gap:4px}
.confirm button{height:26px;padding:0 10px}
.confirm button.danger{background:var(--inv-bg);color:var(--inv-fg)}
.confirm button.danger:hover{opacity:.88}

/* gesture */
canvas.trail{position:fixed;left:0;top:0;pointer-events:none}

/* radial */
.radial{position:fixed;pointer-events:none;width:176px;height:176px}
.radial svg{display:block;overflow:visible}
.radial .disc{fill:var(--bg)}
.radial .ringShadow{filter:drop-shadow(0 6px 14px rgba(0,0,0,.16))}
.radial .seg{fill:transparent}
.radial .seg.on{fill:var(--sel)}
.radial .div{stroke:var(--line);stroke-width:1}
.radial .hub{fill:var(--bg);stroke:var(--line);stroke-width:1}
.radial .edge{fill:none;stroke:var(--line);stroke-width:1}
.radial .ico{color:var(--muted)}
.radial .ico.on{color:var(--fg)}
.radial .label{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:52px;text-align:center;
  font-size:10.5px;line-height:1.2;color:var(--fg);font-weight:500}
.radial .label.none{color:var(--muted);font-weight:400}
`;
  A.ui = () => {
    if (A.host && A.host.isConnected) return A.shadow;
    if (!A.host) {
      A.host = document.createElement('mouseflow-ui');
      A.host.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
      A.shadow = A.host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = CSS;
      A.rootEl = document.createElement('div');
      A.rootEl.className = 'mf-root';
      A.shadow.append(style, A.rootEl);
      applyTheme();
    }
    (document.documentElement || document.body).appendChild(A.host);
    return A.shadow;
  };

  A.isOwnUi = node => !!(A.host && node && (node === A.host || A.host.contains(node)));

  /** Deepest event target, piercing open shadow roots. */
  A.deepTarget = e => {
    const p = e.composedPath && e.composedPath();
    return (p && p[0] && p[0].nodeType ? p[0] : e.target);
  };

  A.isOwnEvent = e => A.host && e.composedPath && e.composedPath().includes(A.host);

  function applyTheme() {
    if (!A.rootEl) return;
    const t = A.settings.theme;
    const dark = t === 'dark' || (t === 'system' && root.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    A.rootEl.classList.toggle('dark', !!dark);
  }
  if (root.matchMedia) {
    try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme, { signal: ctl.signal }); } catch (_) {}
  }

  A.el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };

  /* ---------- toast ---------- */

  let toastEl = null, toastTimer = null;
  A.toast = (text, ok, x, y) => {
    if (!A.settings.feedback && ok !== false) return;
    A.ui();
    if (!toastEl) { toastEl = A.el('div', 'toast'); }
    toastEl.className = 'toast ' + (ok === false ? 'err' : 'ok');
    toastEl.innerHTML = MF.icon(ok === false ? 'alert' : 'check', 13);
    toastEl.appendChild(document.createTextNode(text));
    A.rootEl.appendChild(toastEl);
    const px = x != null ? x : A.pointer.x, py = y != null ? y : A.pointer.y;
    const r = toastEl.getBoundingClientRect();
    const pos = MF.placeBox(px + 14, py + 16, r.width, r.height, innerWidth, innerHeight);
    toastEl.style.left = pos.x + 'px';
    toastEl.style.top = pos.y + 'px';
    A.cancel(toastTimer);
    toastTimer = A.later(() => {
      toastEl.classList.add('hide');
      toastTimer = A.later(() => toastEl && toastEl.remove(), 160);
    }, ok === false ? 1900 : 1100);
  };

  /* ---------- confirm popover (mouse-only) ---------- */

  A.confirm = (message, okLabel, x, y) => new Promise(resolve => {
    A.ui();
    const box = A.el('div', 'panel confirm');
    const p = A.el('p'); p.textContent = message;
    const acts = A.el('div', 'acts');
    const no = A.el('button'); no.textContent = 'Cancel';
    const yes = A.el('button', 'danger'); yes.textContent = okLabel;
    acts.append(no, yes); box.append(p, acts);
    A.rootEl.appendChild(box);
    const r = box.getBoundingClientRect();
    const pos = MF.placeBox((x != null ? x : A.pointer.x) - r.width / 2, (y != null ? y : A.pointer.y) + 12, r.width, r.height, innerWidth, innerHeight);
    box.style.left = pos.x + 'px'; box.style.top = pos.y + 'px';
    const done = v => { outside.abort(); box.remove(); resolve(v); };
    const outside = new AbortController();
    no.addEventListener('click', () => done(false));
    yes.addEventListener('click', () => done(true));
    setTimeout(() => {
      window.addEventListener('mousedown', e => { if (!A.isOwnEvent(e)) done(false); }, { capture: true, signal: outside.signal });
      window.addEventListener('keydown', e => { if (e.key === 'Escape') done(false); }, { capture: true, signal: outside.signal });
    }, 0);
  });

  A.register = m => { A.modules.push(m); };
})(globalThis);
