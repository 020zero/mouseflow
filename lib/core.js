/* MouseFlow — pure logic shared by every context. No chrome.* calls here so it
 * can be unit-tested in a plain page. Attaches to globalThis.MF. */
(function (root) {
  'use strict';
  const MF = (root.MF = root.MF || {});

  /* ---------- Geometry ---------- */

  // 8 sectors clockwise from up: U UR R DR D DL L UL.
  const SECTOR_DIRS = ['U', 'UR', 'R', 'DR', 'D', 'DL', 'L', 'UL'];

  /** Direction of a net movement, or null when shorter than threshold. */
  function classifyDirection(dx, dy, threshold) {
    if (Math.hypot(dx, dy) < threshold) return null;
    return SECTOR_DIRS[angleSector(dx, dy, 8)];
  }

  /** Index of the pie sector (0 = straight up, clockwise) for a vector. */
  function angleSector(dx, dy, count) {
    // Screen y grows downward; measure clockwise from "up".
    let a = Math.atan2(dx, -dy);              // 0 at up, +90° at right
    if (a < 0) a += Math.PI * 2;
    const size = (Math.PI * 2) / count;
    return Math.floor((a + size / 2) / size) % count;
  }

  /** Radial menu sector or -1 inside the dead zone. */
  function radialSector(dx, dy, count, deadZone) {
    if (Math.hypot(dx, dy) < deadZone) return -1;
    return angleSector(dx, dy, count);
  }

  /** Keep a box of size w×h near (x,y) inside the viewport. */
  function placeBox(x, y, w, h, vw, vh, margin) {
    const m = margin == null ? 8 : margin;
    return {
      x: Math.max(m, Math.min(x, vw - w - m)),
      y: Math.max(m, Math.min(y, vh - h - m))
    };
  }

  /* ---------- Fields ---------- */

  const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'url', 'tel', 'email', 'password', 'number']);
  const SELECTION_API_TYPES = new Set(['', 'text', 'search', 'url', 'tel', 'password']);

  /** Returns {el, kind} for a supported editable target, else null.
   *  kind: 'input' | 'textarea' | 'rich' (contenteditable host). */
  function getEditable(node) {
    let el = node && node.nodeType === 3 ? node.parentElement : node;
    if (!el || el.nodeType !== 1) return null;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') {
      return el.disabled || el.readOnly ? null : { el, kind: 'textarea' };
    }
    if (tag === 'INPUT') {
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (!TEXT_INPUT_TYPES.has(type) || el.disabled || el.readOnly) return null;
      return { el, kind: 'input' };
    }
    if (el.isContentEditable) {
      // Walk up to the editing host so we operate on the whole editor.
      let host = el;
      while (host.parentElement && host.parentElement.isContentEditable) host = host.parentElement;
      return { el: host, kind: 'rich' };
    }
    return null;
  }

  /** Whether an input supports selectionStart/End and setRangeText. */
  function supportsSelectionApi(el) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName !== 'INPUT') return false;
    return SELECTION_API_TYPES.has((el.getAttribute('type') || '').toLowerCase());
  }

  // Inputs seen as type=password, kept even if a "show password" toggle changes the type.
  MF.wasPassword = MF.wasPassword || new WeakSet();

  const SENSITIVE_AUTOCOMPLETE = /\b(current-password|new-password|one-time-code|cc-[a-z-]+|transaction-amount)\b/i;
  // (?<![a-z]) / (?![a-z]) act as word boundaries that also treat "_" and digits as separators (otp_code, pin1).
  const SENSITIVE_NAME = /(pass(word|wd|code|phrase)?(?![a-z])|passwd|pwd|(?<![a-z])pin(?![a-z])|(?<![a-z])otp(?![a-z])|one.?time|2fa|mfa|totp|cvv|cvc|(?<![a-z])csc(?![a-z])|card.?num|cc.?num|credit.?card|security.?code|(?<![a-z])ssn(?![a-z])|social.?sec|(?<![a-z])iban(?![a-z])|routing|account.?num|secret|api.?key|private.?key|recovery.?(code|key|phrase)|seed.?phrase|mnemonic)/i;

  /** True for fields whose content must never be captured. */
  function isSensitiveField(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'INPUT') {
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (type === 'password' || type === 'hidden') return true;
      // A field that a "show password" toggle switched to text keeps its marker.
      if (MF.wasPassword.has(el)) return true;
    }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const ac = el.getAttribute('autocomplete') || '';
      if (SENSITIVE_AUTOCOMPLETE.test(ac)) return true;
      const hints = [el.name, el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')]
        .filter(Boolean).join(' ');
      if (SENSITIVE_NAME.test(hints)) return true;
    }
    return false;
  }

  /* ---------- Text ---------- */

  /** Remove redundant whitespace while keeping paragraph structure. */
  function cleanWhitespace(text) {
    return String(text)
      .replace(/\r\n?/g, '\n')
      .replace(/[   ]/g, ' ')
      .replace(/[​‌‍﻿]/g, '')
      .replace(/[ \t\f\v]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const URL_RE = /^(https?|ftp|file):\/\/[^\s]+$|^mailto:[^\s]+$/i;

  function classifyText(text, html) {
    const t = String(text || '').trim();
    if (URL_RE.test(t)) return 'url';
    if (html) return 'rich';
    if (/\n/.test(t)) return 'multiline';
    return 'text';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------- HTML sanitiser (allow-list) ---------- */

  const KEEP_TAGS = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'INS', 'SUB', 'SUP',
    'MARK', 'SMALL', 'P', 'BR', 'DIV', 'SPAN', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'KBD',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'HR', 'IMG',
    'DL', 'DT', 'DD', 'FIGURE', 'FIGCAPTION']);
  const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'TEMPLATE',
    'NOSCRIPT', 'META', 'LINK', 'BASE', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA',
    'OPTION', 'AUDIO', 'VIDEO', 'SOURCE', 'TRACK', 'CANVAS', 'DIALOG', 'TITLE', 'HEAD']);
  const KEEP_ATTRS = { A: ['href', 'title'], IMG: ['src', 'alt', 'title', 'width', 'height'],
    TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'], OL: ['start'] };
  const SAFE_URL = /^(https?:|mailto:|tel:|#|\/(?!\/))/i;

  /** Returns safe HTML using only semantic formatting. Requires DOMParser. */
  function sanitizeHtml(html) {
    if (!html || typeof DOMParser === 'undefined') return '';
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    const out = doc.createElement('div');
    const walk = (src, dst) => {
      for (const node of Array.from(src.childNodes)) {
        if (node.nodeType === 3) { dst.appendChild(doc.createTextNode(node.nodeValue)); continue; }
        if (node.nodeType !== 1) continue;
        const tag = node.tagName.toUpperCase();
        if (DROP_TAGS.has(tag)) continue;
        if (!KEEP_TAGS.has(tag)) { walk(node, dst); continue; }   // unwrap unknown
        const el = doc.createElement(tag.toLowerCase());
        for (const name of KEEP_ATTRS[tag] || []) {
          const v = node.getAttribute(name);
          if (v == null) continue;
          if ((name === 'href' || name === 'src') && !SAFE_URL.test(v.trim())) continue;
          el.setAttribute(name, v);
        }
        if (tag === 'IMG' && !el.getAttribute('src')) continue;
        walk(node, el);
        dst.appendChild(el);
      }
    };
    walk(doc.body, out);
    return out.innerHTML;
  }

  /* ---------- Sites ---------- */

  /** Normalise "https://www.example.com/x" or "*.example.com" to "example.com". */
  function normalizeSitePattern(p) {
    let s = String(p || '').trim().toLowerCase();
    s = s.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '');
    s = s.replace(/^\*\./, '').replace(/^www\./, '');
    return s;
  }

  function hostMatches(host, patterns) {
    const h = String(host || '').toLowerCase().replace(/^www\./, '');
    if (!h) return false;
    return (patterns || []).some(p => {
      const n = normalizeSitePattern(p);
      return n && (h === n || h.endsWith('.' + n));
    });
  }

  /* ---------- History reducer ---------- */

  const MAX_TEXT = 100000;
  const MAX_HTML = 200000;

  function makeId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /** Pure: returns a new list with `item` at the top (deduplicated). */
  function historyAdd(list, item, limit, now) {
    const text = String(item.text || '');
    if (!text.trim() || text.length > MAX_TEXT) return list.slice();
    const html = item.html && item.html.length <= MAX_HTML ? item.html : '';
    const existing = list.find(x => x.text === text);
    const entry = {
      id: existing ? existing.id : makeId(),
      text,
      html: html || (existing && existing.html) || '',
      kind: classifyText(text, html),
      source: item.source || (existing && existing.source) || '',
      created: now || Date.now(),
      pinned: existing ? !!existing.pinned : false
    };
    const rest = list.filter(x => x.text !== text);
    const out = [entry, ...rest];
    // The limit applies to unpinned entries; pinned ones are kept.
    let unpinned = 0;
    return out.filter(x => x.pinned || ++unpinned <= limit);
  }

  function historyPrune(list, expiryMs, now) {
    if (!expiryMs) return list.slice();
    const t = now || Date.now();
    return list.filter(x => x.pinned || t - x.created < expiryMs);
  }

  function relativeTime(ts, now) {
    const s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  Object.assign(MF, {
    classifyDirection, angleSector, radialSector, placeBox,
    getEditable, supportsSelectionApi, isSensitiveField,
    cleanWhitespace, classifyText, escapeHtml, sanitizeHtml,
    normalizeSitePattern, hostMatches,
    historyAdd, historyPrune, relativeTime, makeId
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
