/* MouseFlow — clipboard engine, smart copy, selection toolbar, middle-click
 * paste and the clipboard history panel. */
(function (root) {
  'use strict';
  const MF = root.MF;
  const A = MF.app;
  const C = (MF.clip = {});

  /* =====================================================================
   * Selection & targets
   * ===================================================================== */

  /** document.activeElement, descending into open shadow roots. */
  C.deepActive = () => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  };

  function rangeHtml(range) {
    try {
      const frag = range.cloneContents();
      if (!frag.querySelector || !frag.querySelector('*')) return '';
      const div = document.createElement('div');
      div.appendChild(frag);
      return div.innerHTML;
    } catch (_) { return ''; }
  }

  /** Snapshot of the current selection: {text, html, editable, sensitive, rect, range}. */
  C.snapshot = () => {
    const active = C.deepActive();
    const ed = MF.getEditable(active);
    if (ed && ed.kind !== 'rich') {
      const el = ed.el;
      if (!MF.supportsSelectionApi(el)) return { text: '', html: '', editable: ed, sensitive: MF.isSensitiveField(el) };
      const s = el.selectionStart, e = el.selectionEnd;
      return {
        text: s != null && e > s ? el.value.slice(s, e) : '',
        html: '', editable: ed, sensitive: MF.isSensitiveField(el),
        start: s, end: e, rect: el.getBoundingClientRect()
      };
    }
    const sel = root.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      return { text: '', html: '', editable: ed, sensitive: false };
    }
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const rich = MF.getEditable(node);
    return {
      text: sel.toString(),
      html: rangeHtml(range),
      editable: rich && rich.kind === 'rich' ? rich : ed,
      sensitive: false,
      range: range.cloneRange(),
      rect: range.getBoundingClientRect()
    };
  };

  /** Remember an editable target and its caret so focus can move away and back. */
  C.saveTarget = ed => {
    if (!ed) return null;
    const t = { el: ed.el, kind: ed.kind };
    if (ed.kind !== 'rich') {
      if (MF.supportsSelectionApi(ed.el)) { t.start = ed.el.selectionStart; t.end = ed.el.selectionEnd; }
    } else {
      const sel = root.getSelection();
      if (sel && sel.rangeCount && ed.el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        t.range = sel.getRangeAt(0).cloneRange();
      }
    }
    return t;
  };

  C.restoreTarget = t => {
    if (!t || !t.el.isConnected) return false;
    t.el.focus({ preventScroll: true });
    if (t.kind !== 'rich') {
      if (t.start != null && MF.supportsSelectionApi(t.el)) {
        try { t.el.setSelectionRange(t.start, t.end); } catch (_) {}
      }
    } else if (t.range) {
      const sel = root.getSelection();
      sel.removeAllRanges();
      sel.addRange(t.range);
    }
    return true;
  };

  /** Put the caret at the point (x, y) inside a field the user clicked into. */
  C.caretFromPoint = (ed, x, y) => {
    const el = ed.el;
    if (ed.kind === 'rich') {
      let range = null;
      if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(x, y);
      if (range && el.contains(range.startContainer)) {
        const sel = root.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      return;
    }
    if (!MF.supportsSelectionApi(el)) return;
    let offset = el.value.length;
    try {
      const pos = document.caretPositionFromPoint && document.caretPositionFromPoint(x, y);
      if (pos && (pos.offsetNode === el || el.contains(pos.offsetNode))) offset = pos.offset;
    } catch (_) {}
    try { el.setSelectionRange(offset, offset); } catch (_) {}
  };

  /* =====================================================================
   * Clipboard I/O — supported mechanisms only, in order of preference.
   * ===================================================================== */

  /** Synchronous write through a one-shot copy-event hook (clipboardWrite). */
  function writeViaCopyEvent(text, html) {
    let fired = false;
    const hook = e => {
      fired = true;
      e.stopImmediatePropagation();
      e.preventDefault();
      e.clipboardData.setData('text/plain', text);
      if (html) e.clipboardData.setData('text/html', html);
    };
    window.addEventListener('copy', hook, true);
    A.selfCopy = true;
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    A.selfCopy = false;
    window.removeEventListener('copy', hook, true);
    return ok && fired;
  }

  /** Write text (and optional HTML) to the system clipboard. */
  C.write = async (text, html) => {
    text = String(text == null ? '' : text);
    if (writeViaCopyEvent(text, html)) return true;
    try {
      if (navigator.clipboard && root.isSecureContext && document.hasFocus()) {
        if (html && root.ClipboardItem) {
          await navigator.clipboard.write([new ClipboardItem({
            'text/plain': new Blob([text], { type: 'text/plain' }),
            'text/html': new Blob([html], { type: 'text/html' })
          })]);
        } else {
          await navigator.clipboard.writeText(text);
        }
        return true;
      }
    } catch (_) { /* fall through */ }
    const r = await A.send({ type: 'clip:write', text, html });
    return !!(r && r.ok);
  };

  /** Synchronous read through a one-shot paste-event hook (clipboardRead). */
  function readViaPasteEvent() {
    let data = null;
    const hook = e => {
      e.stopImmediatePropagation();
      e.preventDefault();
      data = { text: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html') };
    };
    window.addEventListener('paste', hook, true);
    A.selfPaste = true;
    try { document.execCommand('paste'); } catch (_) {}
    A.selfPaste = false;
    window.removeEventListener('paste', hook, true);
    return data;
  }

  /** Read {text, html} from the system clipboard, or null. Never stored in history. */
  C.read = async () => {
    const d = readViaPasteEvent();
    if (d && (d.text || d.html)) return d;
    const r = await A.send({ type: 'clip:read' });
    if (r && r.ok) return { text: r.text || '', html: r.html || '' };
    return d;   // possibly an empty clipboard
  };

  /* =====================================================================
   * Insertion into editable fields
   * ===================================================================== */

  function fireInput(el, text) {
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text }));
  }

  /** Insert text/HTML at the saved caret of `t`. Returns true on success. */
  C.insert = (t, data, plain) => {
    if (!t || !C.restoreTarget(t)) return false;
    let text = String(data.text || '');
    const html = !plain && A.settings.pasteFormat !== 'plain' ? data.html || '' : '';
    if (t.kind !== 'rich') {
      if (t.kind === 'input') text = text.replace(/\r?\n+/g, ' ');
      if (!text) return false;
      let ok = false;
      try { ok = document.execCommand('insertText', false, text); } catch (_) {}
      if (!ok && MF.supportsSelectionApi(t.el)) {
        const s = t.el.selectionStart, e = t.el.selectionEnd;
        t.el.setRangeText(text, s, e, 'end');
        fireInput(t.el, text);
        ok = true;
      }
      return ok;
    }
    if (!text && !html) return false;
    // Rich editors: offer a paste event first so the editor's own pipeline runs.
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    if (html) dt.setData('text/html', html);
    const sel = root.getSelection();
    let at = sel && sel.anchorNode ? sel.anchorNode : t.el;
    if (at.nodeType === 3) at = at.parentElement;
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
    A.selfPaste = true;
    try { at.dispatchEvent(ev); } finally { A.selfPaste = false; }
    if (ev.defaultPrevented) return true;
    try {
      if (html) {
        const clean = MF.sanitizeHtml(html);
        if (clean && document.execCommand('insertHTML', false, clean)) return true;
      }
      return document.execCommand('insertText', false, text);
    } catch (_) { return false; }
  };

  /** Replace the selection inside an editable target with text (used by case conversion). */
  C.replaceSelection = (t, text) => {
    if (!C.restoreTarget(t)) return false;
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (_) {}
    if (!ok && t.kind !== 'rich' && MF.supportsSelectionApi(t.el)) {
      t.el.setRangeText(text, t.start, t.end, 'select');
      fireInput(t.el, text);
      ok = true;
    } else if (ok && t.kind !== 'rich' && t.start != null) {
      try { t.el.setSelectionRange(t.start, t.start + text.length); } catch (_) {}
    }
    return ok;
  };

  /* =====================================================================
   * High-level copy helpers
   * ===================================================================== */

  function source() { try { return location.hostname; } catch (_) { return ''; } }

  C.record = (text, html) => {
    if (!text || !String(text).trim()) return;
    A.send({ type: 'history:add', item: { text, html: html || '', source: source() } });
  };

  /** Copy a snapshot; records history unless the field is sensitive. */
  C.copySnapshot = async (snap, opts) => {
    opts = opts || {};
    if (!snap || !snap.text) return { ok: false, error: 'Nothing selected' };
    if (snap.sensitive) return { ok: false, error: 'Protected field' };
    let text = snap.text, html = snap.html;
    if (opts.clean || A.settings.trimOnCopy) { text = MF.cleanWhitespace(text); html = ''; }
    if (opts.transform) { text = opts.transform(text); html = ''; }
    const ok = await C.write(text, html);
    if (ok) C.record(text, html);
    return ok ? { ok: true, text } : { ok: false, error: 'Clipboard unavailable' };
  };

  C.copyText = async (text, label) => {
    const ok = await C.write(text, '');
    if (ok) C.record(text, '');
    A.toast(ok ? (label || 'Copied') : 'Copy failed', ok);
    return ok;
  };

  /** Append the selection to the newest clipboard entry. */
  C.appendSnapshot = async snap => {
    if (!snap || !snap.text) return { ok: false, error: 'Nothing selected' };
    if (snap.sensitive) return { ok: false, error: 'Protected field' };
    const r = await A.send({ type: 'history:get' });
    const top = r && r.ok && r.history && r.history.find(x => !x.pinned);
    const addition = A.settings.trimOnCopy ? MF.cleanWhitespace(snap.text) : snap.text;
    const text = top ? top.text + A.settings.appendSeparator + addition : addition;
    const ok = await C.write(text, '');
    if (!ok) return { ok: false, error: 'Clipboard unavailable' };
    const res = top ? await A.send({ type: 'history:op', op: 'appendTop', text, source: source() }) : null;
    if (!res || !res.ok) C.record(text, '');
    return { ok: true, appended: !!top };
  };

  /** Paste the system clipboard into a target. */
  C.pasteInto = async (t, plain) => {
    if (!t) return { ok: false, error: 'Not in a text field' };
    const data = await C.read();
    if (!data || (!data.text && !data.html)) return { ok: false, error: 'Clipboard is empty or blocked' };
    if (!data.text && data.html) {
      const d = new DOMParser().parseFromString(data.html, 'text/html');
      data.text = d.body ? d.body.innerText || d.body.textContent || '' : '';
    }
    return C.insert(t, data, plain) ? { ok: true } : { ok: false, error: 'This field rejected the paste' };
  };

  /* =====================================================================
   * Selection toolbar + auto copy
   * ===================================================================== */

  let bar = null, barSnap = null, barMore = false;
  let leftDown = null;          // {x, y} of the last primary press

  function hideBar() {
    if (bar) { bar.remove(); bar = null; barSnap = null; barMore = false; }
  }
  C.hideBar = hideBar;

  function barButton(action, title, withLabel) {
    const b = A.el('button', '', MF.icon(MF.ACTIONS[action].icon));
    b.title = title || MF.ACTIONS[action].label;
    b.setAttribute('aria-label', b.title);
    if (withLabel) b.appendChild(document.createTextNode(withLabel));
    b.dataset.action = action;
    return b;
  }

  function buildBar(snap) {
    // One compact row of icons; "More" extends the same row instead of opening a menu.
    const box = A.el('div', 'panel bar');
    box.append(barButton('copy'));
    if (snap.editable && !snap.sensitive) box.append(barButton('cut'));
    box.append(barButton('search'), barButton('translate'), barButton('append'));
    if (barMore) {
      box.append(A.el('span', 'sep'), barButton('copyClean', 'Copy without extra whitespace'), barButton('upper'), barButton('lower'));
      if (snap.editable) box.append(barButton('pastePlain'));
      box.append(barButton('history'));
    }
    const more = A.el('button', barMore ? 'on' : '', MF.icon('more'));
    more.title = barMore ? 'Fewer actions' : 'More actions'; more.dataset.action = '_more';
    more.setAttribute('aria-label', more.title);
    box.append(A.el('span', 'sep'), more);
    // Keep focus and selection in the page while clicking the toolbar.
    box.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
    box.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      e.stopPropagation();
      const act = b.dataset.action;
      if (act === '_more') {
        barMore = !barMore;
        const s = barSnap, rect = bar.getBoundingClientRect();
        bar.remove();
        bar = buildBar(s); barSnap = s;
        A.rootEl.appendChild(bar);
        bar.style.left = rect.left + 'px'; bar.style.top = rect.top + 'px';
        return;
      }
      const snapNow = barSnap;
      const target = snapNow.editable ? Object.assign(C.saveTarget(snapNow.editable) || {}, { start: snapNow.start, end: snapNow.end, range: snapNow.range }) : null;
      hideBar();
      MF.actions.run(act, { x: e.clientX, y: e.clientY, snap: snapNow, target, editable: snapNow.editable });
    });
    return box;
  }

  function showBar(snap, mx, my) {
    hideBar();
    A.ui();
    bar = buildBar(snap);
    barSnap = snap;
    bar.style.visibility = 'hidden';
    A.rootEl.appendChild(bar);
    const w = bar.offsetWidth, h = bar.offsetHeight;
    // Prefer just above the selection (input: above the field) so the text stays visible.
    let top = snap.rect ? snap.rect.top - h - 8 : my - h - 14;
    if (snap.editable && snap.editable.kind !== 'rich' && snap.rect) top = snap.rect.top - h - 6;
    if (top < 6) top = (snap.rect ? snap.rect.bottom : my) + 8;
    const pos = MF.placeBox(mx - w / 2, top, w, h, innerWidth, innerHeight, 6);
    bar.style.left = pos.x + 'px';
    bar.style.top = pos.y + 'px';
    bar.style.visibility = '';
  }

  function onLeftUp(e) {
    if (e.button !== 0 || !leftDown || A.isOwnEvent(e)) { leftDown = null; return; }
    const moved = Math.hypot(e.clientX - leftDown.x, e.clientY - leftDown.y);
    const multi = e.detail >= 2;
    leftDown = null;
    if (moved < 4 && !multi) return;                  // a plain click is not a deliberate selection
    // A custom double-click action owns this interaction. In particular, Paste
    // must read the existing clipboard, not the word the browser just selected.
    if (multi && A.settings.bindings.leftDouble !== 'none') return;
    const mx = e.clientX, my = e.clientY;
    // Let the browser finish updating the selection first.
    A.later(async () => {
      if (!A.active()) return;
      const snap = C.snapshot();
      const text = snap.text || '';
      if (text.trim().length < A.settings.minSelection) return;
      if (A.settings.autoCopy && !snap.sensitive && (!snap.editable || A.settings.autoCopyInEditable)) {
        const r = await C.copySnapshot(snap);
        if (r.ok) A.toast('Copied', true, mx, my);
        else A.toast(r.error || 'Copy failed', false, mx, my);
      }
      if (A.settings.selectionToolbar && !snap.sensitive) showBar(snap, mx, my);
    }, 0);
  }

  /* =====================================================================
   * Native copy capture (Ctrl+C, context-menu Copy) → history
   * ===================================================================== */

  function onNativeCopy(e) {
    if (A.selfCopy || !A.active() || !A.settings.captureCopies) return;
    const target = C.deepActive();
    if (MF.isSensitiveField(target) || MF.isSensitiveField(A.deepTarget(e))) return;
    let text = '', html = '';
    try {
      text = e.clipboardData.getData('text/plain');
      html = e.clipboardData.getData('text/html');
    } catch (_) {}
    if (!text && !e.defaultPrevented) {
      const s = C.snapshot();
      if (s.sensitive) return;
      text = s.text; html = s.html;
    }
    if (text) C.record(text, html);
  }

  /* =====================================================================
   * Middle button: paste, hold for history, long-press link copy
   * ===================================================================== */

  let mid = null;             // active middle press
  let blockPasteUntil = 0;    // Linux primary-selection paste guard
  let swallowAux = false;

  function onMiddleDown(e) {
    if (e.button !== 1 || A.isOwnEvent(e)) return;
    if (C.panelOpen()) closePanel();
    const target = A.deepTarget(e);
    const ed = MF.getEditable(target);
    const s = A.settings;
    const b = s.bindings;
    if (ed && (b.middleClick !== 'none' || b.middleHold !== 'none')) {
      // Inside a field: cancel autoscroll / primary paste and take over.
      e.preventDefault();
      e.stopPropagation();
      const focused = C.deepActive();
      const wasFocused = focused === ed.el || (ed.kind === 'rich' && ed.el.contains(focused));
      if (!wasFocused) {
        ed.el.focus({ preventScroll: true });
        C.caretFromPoint(ed, e.clientX, e.clientY);
      }
      mid = { x: e.clientX, y: e.clientY, kind: 'field', target: C.saveTarget(ed), ed, timer: null };
      if (b.middleHold !== 'none') {
        mid.timer = A.later(() => {
          if (!mid || mid.kind !== 'field') return;
          mid.kind = 'held';
          // Password fields never get the history panel, whatever is bound.
          if (b.middleHold === 'history' && MF.isSensitiveField(ed.el)) return;
          MF.actions.run(b.middleHold, Object.assign(MF.actions.context(mid.x, mid.y, ed.el), { target: mid.target }));
        }, s.middleHoldMs);
      }
      return;
    }
    const link = s.linkLongPress && target.closest && target.closest('a[href]');
    if (link && /^(https?|ftp|mailto|file):/i.test(link.href)) {
      mid = { x: e.clientX, y: e.clientY, kind: 'link', link, timer: null };
      mid.timer = A.later(async () => {
        if (!mid || mid.kind !== 'link') return;
        mid.kind = 'linkDone';
        swallowAux = true;
        await C.copyText(link.href, 'Link copied');
      }, s.middleHoldMs);
    }
  }

  function onMiddleMove(e) {
    if (!mid || mid.kind !== 'link') return;
    if (Math.hypot(e.clientX - mid.x, e.clientY - mid.y) > 8) { A.cancel(mid.timer); mid = null; }
  }

  async function onMiddleUp(e) {
    if (e.button !== 1 || !mid) return;
    const m = mid; mid = null;
    A.cancel(m.timer);
    if (m.kind === 'field') {
      e.preventDefault();
      e.stopPropagation();
      blockPasteUntil = performance.now() + 150;
      const action = A.settings.bindings.middleClick;
      if (action === 'none') return;
      const ctx = Object.assign(MF.actions.context(e.clientX, e.clientY, m.ed.el), { target: m.target });
      await MF.actions.run(action, ctx);
    } else if (m.kind === 'held') {
      e.preventDefault();
      e.stopPropagation();
      blockPasteUntil = performance.now() + 150;
    } else if (m.kind === 'linkDone') {
      e.preventDefault();
    }
  }

  function onAuxClick(e) {
    if (e.button !== 1) return;
    if (swallowAux) {
      swallowAux = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (performance.now() < blockPasteUntil) e.preventDefault();
  }

  function onPasteGuard(e) {
    // Linux pastes the primary selection on middle release; we already pasted.
    if (!A.selfPaste && e.isTrusted && performance.now() < blockPasteUntil) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  /* =====================================================================
   * Clipboard history panel
   * ===================================================================== */

  let panel = null;
  let panelState = null;      // {target, tab, q, data, plain, outside}

  C.panelOpen = () => !!panel;

  function closePanel() {
    if (!panel) return;
    panel.remove();
    panel = null;
    if (panelState && panelState.outside) panelState.outside.abort();
    const t = panelState && panelState.target;
    panelState = null;
    if (t && t.el.isConnected) C.restoreTarget(t);
  }
  C.closePanel = closePanel;

  async function openPanel(x, y, target) {
    closePanel();
    if (!A.active()) return;
    const r = await A.send({ type: 'history:get' });
    if (!r || !r.ok) { A.toast(r && r.error || 'History unavailable', false, x, y); return; }
    A.ui();
    panelState = { target, tab: 'recent', q: '', data: r, plain: A.settings.pasteFormat === 'plain', x, y };
    panel = A.el('div', 'panel hist');
    panel.addEventListener('mousedown', e => {
      e.stopPropagation();
      if (!e.target.closest('.q')) e.preventDefault();      // keep the page caret
    });
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('input', e => {
      if (e.target.classList.contains('q')) { panelState.q = e.target.value; renderList(); }
    });
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closePanel(); } }, true);
    renderPanel();
    A.rootEl.appendChild(panel);
    const pos = MF.placeBox(x + 6, y + 6, panel.offsetWidth, panel.offsetHeight, innerWidth, innerHeight);
    panel.style.left = pos.x + 'px';
    panel.style.top = pos.y + 'px';
    const outside = (panelState.outside = new AbortController());
    setTimeout(() => {
      window.addEventListener('mousedown', e => { if (!A.isOwnEvent(e)) closePanel(); }, { capture: true, signal: outside.signal });
      window.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); }, { capture: true, signal: outside.signal });
      window.addEventListener('blur', () => closePanel(), { signal: outside.signal });
    }, 0);
  }
  C.openPanel = openPanel;

  function renderPanel() {
    const st = panelState;
    panel.innerHTML = '';
    // Search row
    const top = A.el('div', 'top');
    const q = A.el('input', 'q'); q.type = 'search'; q.placeholder = 'Search clipboard'; q.value = st.q;
    q.setAttribute('aria-label', 'Search clipboard history');
    const plain = A.el('button', st.plain ? 'on' : '', MF.icon('pastePlain', 14));
    plain.dataset.act = 'plain'; plain.title = 'Paste as plain text'; plain.setAttribute('aria-pressed', String(st.plain));
    const close = A.el('button', '', MF.icon('close', 13)); close.dataset.act = 'close'; close.title = 'Close';
    top.append(A.el('span', '', MF.icon('search', 13)), q, plain, close);
    // Filters
    const tabs = A.el('div', 'tabs');
    for (const [id, label] of [['recent', 'Recent'], ['pinned', 'Pinned'], ['snippets', 'Snippets']]) {
      const b = A.el('button', st.tab === id ? 'on' : ''); b.textContent = label; b.dataset.tab = id;
      tabs.append(b);
    }
    tabs.append(A.el('span', 'grow'));
    if (!st.target) { const n = A.el('span', 'note'); n.textContent = 'Click to copy'; tabs.append(n); }
    const manage = A.el('button', '', MF.icon('settings', 12)); manage.dataset.act = 'manage'; manage.title = 'Manage history';
    tabs.append(manage);
    panel.append(top, tabs, A.el('ul'));
    renderList();
  }

  function renderList() {
    const st = panelState;
    const list = panel.querySelector('ul');
    list.innerHTML = '';
    const q = st.q.trim().toLowerCase();
    let items;
    if (st.tab === 'snippets') {
      items = (st.data.snippets || []).map(s => ({ id: s.id, text: s.text, title: s.title, snippet: true }));
    } else {
      items = st.data.history || [];
      if (st.tab === 'pinned') items = items.filter(x => x.pinned);
      else items = [...items.filter(x => x.pinned), ...items.filter(x => !x.pinned)];
    }
    if (q) items = items.filter(x => (x.text + ' ' + (x.title || '')).toLowerCase().includes(q));
    if (!items.length) {
      const e = A.el('li', 'empty');
      e.textContent = q ? 'No matches' : st.tab === 'snippets' ? 'No snippets — add them in Settings'
        : st.tab === 'pinned' ? 'Nothing pinned' : 'Nothing copied yet';
      list.append(e);
      return;
    }
    const now = Date.now();
    for (const it of items.slice(0, 200)) {
      const li = A.el('li');
      li.dataset.id = it.id;
      li.dataset.kind = it.snippet ? 'snippet' : 'history';
      if (!it.snippet && it.pinned) li.append(A.el('span', 'k', MF.icon('pinned', 12)));
      if (it.snippet) li.append(A.el('span', 'k', MF.icon('snippet', 12)));
      const t = A.el('span', 't');
      t.textContent = it.snippet && it.title ? it.title + ' — ' + it.text.slice(0, 200) : it.text.replace(/\n{2,}/g, '\n').slice(0, 400);
      t.title = it.text.slice(0, 1000);
      li.append(t);
      if (!it.snippet) {
        const m = A.el('span', 'm'); m.textContent = MF.relativeTime(it.created, now);
        const acts = A.el('span', 'acts');
        const pin = A.el('button', '', MF.icon(it.pinned ? 'pinned' : 'pin', 13)); pin.dataset.act = 'pin'; pin.title = it.pinned ? 'Unpin' : 'Pin';
        const del = A.el('button', '', MF.icon('trash', 13)); del.dataset.act = 'delete'; del.title = 'Delete';
        acts.append(pin, del);
        li.append(m, acts);
      }
      list.append(li);
    }
  }

  async function onPanelClick(e) {
    const st = panelState;
    if (!st) return;
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) { st.tab = tabBtn.dataset.tab; renderPanel(); return; }
    const act = e.target.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'close') return closePanel();
      if (a === 'plain') {
        st.plain = !st.plain;
        act.classList.toggle('on', st.plain);
        act.setAttribute('aria-pressed', String(st.plain));
        return;
      }
      if (a === 'manage') { closePanel(); A.send({ type: 'openOptions', section: 'clipboard' }); return; }
      const li = act.closest('li');
      if (li && (a === 'pin' || a === 'delete')) {
        const r = await A.send({ type: 'history:op', op: a, id: li.dataset.id });
        if (r && r.ok && panelState) { panelState.data.history = r.history; renderList(); }
        return;
      }
    }
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const pool = li.dataset.kind === 'snippet' ? st.data.snippets : st.data.history;
    const item = (pool || []).find(x => x.id === li.dataset.id);
    if (!item) return;
    const target = st.target, plain = st.plain, x = e.clientX, y = e.clientY;
    panelState.target = null;        // closePanel must not steal focus back
    closePanel();
    if (target) {
      const ok = C.insert(target, { text: item.text, html: item.html || '' }, plain);
      // Pasting an older item also makes it the current clipboard entry.
      if (ok) { await C.write(item.text, plain ? '' : item.html); if (!item.snippet) C.record(item.text, item.html); }
      A.toast(ok ? 'Pasted' : 'This field rejected the paste', ok, x, y);
    } else {
      const ok = await C.write(item.text, plain ? '' : item.html);
      if (ok && !item.snippet) C.record(item.text, item.html);
      A.toast(ok ? 'Copied — middle-click a field to paste' : 'Copy failed', ok, x, y);
    }
  }

  /* =====================================================================
   * Wiring
   * ===================================================================== */

  C.leftDownAt = (x, y) => { leftDown = { x, y }; };

  A.register({
    init() {
      A.on(window, 'mousedown', e => {
        if (!A.active()) return;
        A.pointer.x = e.clientX; A.pointer.y = e.clientY;
        if (!A.isOwnEvent(e)) hideBar();
        if (e.button === 0 && !A.isOwnEvent(e)) leftDown = { x: e.clientX, y: e.clientY };
        if (e.button === 1) onMiddleDown(e);
      });
      A.on(window, 'mousemove', e => { if (mid) onMiddleMove(e); }, { passive: true });
      A.on(window, 'mouseup', e => {
        if (!A.active()) return;
        A.pointer.x = e.clientX; A.pointer.y = e.clientY;
        if (e.button === 1) onMiddleUp(e);
        else if (e.button === 0) onLeftUp(e);
      });
      A.on(window, 'auxclick', onAuxClick);
      A.on(window, 'paste', onPasteGuard);
      A.on(window, 'copy', onNativeCopy, { capture: false });
      A.on(window, 'cut', onNativeCopy, { capture: false });
      A.on(window, 'keydown', e => { if (bar && e.key !== 'Shift') hideBar(); });
      A.on(window, 'scroll', () => { if (bar) hideBar(); }, { passive: true });
      A.on(window, 'blur', () => { hideBar(); }, { capture: false });
      A.on(document, 'selectionchange', () => {
        if (!bar) return;
        const s = root.getSelection();
        const a = C.deepActive();
        const inField = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
        if (!inField && (!s || s.isCollapsed)) hideBar();
      });
      // Remember password-typed inputs even after "show password" toggles them to text.
      A.on(window, 'focusin', e => {
        const t = A.deepTarget(e);
        if (t && t.tagName === 'INPUT' && (t.getAttribute('type') || '').toLowerCase() === 'password') MF.wasPassword.add(t);
      });
    },
    onSettings() { if (!A.active()) { hideBar(); closePanel(); } },
    teardown() { hideBar(); closePanel(); }
  });
})(globalThis);
