/* MouseFlow — one executor for every action, shared by gestures, wheel,
 * quick wheel, toolbar and popup. */
(function (root) {
  'use strict';
  const MF = root.MF;
  const A = MF.app;
  const C = MF.clip;

  /** Collect everything an action may need, at the moment of the press. */
  function context(x, y, el) {
    const snap = C.snapshot();
    let ed = MF.getEditable(el) || snap.editable;
    const active = C.deepActive();
    if (!ed) ed = MF.getEditable(active);
    const link = el && el.closest ? el.closest('a[href]') : null;
    let image = null;
    if (el && el.tagName === 'IMG') image = el;
    else if (el && el.closest) image = el.closest('picture') ? el.closest('picture').querySelector('img') : null;
    const target = ed ? C.saveTarget(ed) : null;
    if (target && snap.editable && snap.editable.el === ed.el && ed.kind !== 'rich' && snap.start != null) {
      target.start = snap.start; target.end = snap.end;
    }
    return { x, y, el, snap, editable: ed, under: MF.getEditable(el), target, link, image };
  }

  function scrollableAncestor(el) {
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (n.nodeType !== 1) continue;
      const cs = getComputedStyle(n);
      if (/(auto|scroll|overlay)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return document.scrollingElement || document.documentElement;
  }

  const say = (ctx, text, ok) => A.toast(text, ok, ctx.x, ctx.y);
  const fail = (ctx, text) => { say(ctx, text, false); return false; };

  function needField(ctx) {
    if (ctx.target) return true;
    return fail(ctx, 'Not in a text field');
  }

  function selectedText(ctx) {
    return ctx.snap && ctx.snap.text ? ctx.snap.text : '';
  }

  const PAGE = {
    async copy(ctx) {
      const r = await C.copySnapshot(ctx.snap);
      return r.ok ? say(ctx, 'Copied', true) : fail(ctx, r.error);
    },
    async copyClean(ctx) {
      const r = await C.copySnapshot(ctx.snap, { clean: true });
      return r.ok ? say(ctx, 'Copied (whitespace cleaned)', true) : fail(ctx, r.error);
    },
    async cut(ctx) {
      if (!ctx.snap.text) return fail(ctx, 'Nothing selected');
      if (!ctx.target || !ctx.snap.editable) return fail(ctx, 'Cut works in text fields');
      const r = await C.copySnapshot(ctx.snap);
      if (!r.ok) return fail(ctx, r.error);
      C.restoreTarget(ctx.target);
      if (ctx.snap.range && ctx.target.kind === 'rich') {
        const s = root.getSelection(); s.removeAllRanges(); s.addRange(ctx.snap.range);
      }
      document.execCommand('delete');
      return say(ctx, 'Cut', true);
    },
    async paste(ctx, plain) {
      if (!needField(ctx)) return false;
      const r = await C.pasteInto(ctx.target, !!plain);
      return r.ok ? true : fail(ctx, r.error);
    },
    pastePlain(ctx) { return PAGE.paste(ctx, true); },
    undo(ctx) {
      if (!needField(ctx)) return false;
      C.restoreTarget(ctx.target);
      return document.execCommand('undo') || fail(ctx, 'Nothing to undo');
    },
    redo(ctx) {
      if (!needField(ctx)) return false;
      C.restoreTarget(ctx.target);
      return document.execCommand('redo') || fail(ctx, 'Nothing to redo');
    },
    selectAll(ctx) {
      if (ctx.target) {
        C.restoreTarget(ctx.target);
        if (ctx.target.kind !== 'rich') { ctx.target.el.select(); return true; }
        const r = document.createRange(); r.selectNodeContents(ctx.target.el);
        const s = root.getSelection(); s.removeAllRanges(); s.addRange(r);
        return true;
      }
      document.execCommand('selectAll');
      return true;
    },
    history(ctx) {
      C.openPanel(ctx.x, ctx.y, ctx.target);
      return true;
    },
    async search(ctx) {
      const text = selectedText(ctx).trim();
      if (!text) return fail(ctx, 'Nothing selected');
      const r = await A.send({ type: 'tab', action: 'search', text });
      return r.ok || fail(ctx, r.error);
    },
    async translate(ctx) {
      const text = selectedText(ctx).trim();
      if (!text) return fail(ctx, 'Nothing selected');
      const r = await A.send({ type: 'tab', action: 'translate', text });
      return r.ok || fail(ctx, r.error);
    },
    async append(ctx) {
      const r = await C.appendSnapshot(ctx.snap);
      return r.ok ? say(ctx, r.appended ? 'Appended to clipboard' : 'Copied', true) : fail(ctx, r.error);
    },
    upper(ctx) { return caseChange(ctx, t => t.toLocaleUpperCase(), 'UPPERCASE'); },
    lower(ctx) { return caseChange(ctx, t => t.toLocaleLowerCase(), 'lowercase'); },
    async copyLink(ctx) {
      if (!ctx.link) return fail(ctx, 'No link here');
      return C.copyText(ctx.link.href, 'Link copied');
    },
    async copyLinkText(ctx) {
      if (!ctx.link) return fail(ctx, 'No link here');
      const t = (ctx.link.innerText || ctx.link.textContent || '').trim();
      return t ? C.copyText(t, 'Link text copied') : fail(ctx, 'Link has no text');
    },
    async openLinkNewTab(ctx) {
      if (!ctx.link) return fail(ctx, 'No link here');
      const r = await A.send({ type: 'tab', action: 'openUrl', url: ctx.link.href, background: true });
      return r.ok ? say(ctx, 'Opened in background tab', true) : fail(ctx, r.error);
    },
    async copyImageUrl(ctx) {
      const src = ctx.image && (ctx.image.currentSrc || ctx.image.src);
      if (!src) return fail(ctx, 'No image here');
      if (/^data:/i.test(src)) return fail(ctx, 'Embedded image has no URL');
      return C.copyText(src, 'Image URL copied');
    },
    async openImageNewTab(ctx) {
      const src = ctx.image && (ctx.image.currentSrc || ctx.image.src);
      if (!src) return fail(ctx, 'No image here');
      const r = await A.send({ type: 'tab', action: 'openUrl', url: src, background: true });
      return r.ok ? say(ctx, 'Opened in background tab', true) : fail(ctx, r.error);
    },
    async copyPageUrl(ctx) {
      let url = '';
      try { url = window.top.location.href; } catch (_) { url = ''; }   // cross-origin frame
      if (!url) { const r = await A.send({ type: 'tab', action: 'pageUrl' }); url = r.ok ? r.url : location.href; }
      return C.copyText(url, 'Page URL copied');
    },
    scrollTop(ctx) {
      scrollableAncestor(ctx.el).scrollTo({ top: 0, behavior: 'auto' });
      return true;
    },
    scrollBottom(ctx) {
      const s = scrollableAncestor(ctx.el);
      s.scrollTo({ top: s.scrollHeight, behavior: 'auto' });
      return true;
    },
    async closeOtherTabs(ctx) {
      const yes = await A.confirm('Close all other tabs in this window? Pinned tabs are kept.', 'Close tabs', ctx.x, ctx.y);
      if (!yes) return false;
      const r = await A.send({ type: 'tab', action: 'closeOtherTabs' });
      return r.ok ? say(ctx, 'Closed ' + r.detail, true) : fail(ctx, r.error);
    }
  };

  async function caseChange(ctx, fn, label) {
    const text = selectedText(ctx);
    if (!text) return fail(ctx, 'Nothing selected');
    if (ctx.snap.sensitive) return fail(ctx, 'Protected field');
    if (ctx.target && ctx.snap.editable) {
      if (ctx.snap.range && ctx.target.kind === 'rich') ctx.target.range = ctx.snap.range;
      const ok = C.replaceSelection(ctx.target, fn(text));
      return ok ? say(ctx, 'Converted to ' + label, true) : fail(ctx, 'This field rejected the change');
    }
    // Read-only text: copy the converted text instead.
    const r = await C.copySnapshot(ctx.snap, { transform: fn });
    return r.ok ? say(ctx, 'Copied as ' + label, true) : fail(ctx, r.error);
  }

  const QUIET_TAB = new Set(['back', 'forward', 'reload', 'newTab', 'closeTab', 'prevTab', 'nextTab', 'duplicateTab']);

  async function run(action, ctx) {
    const def = MF.ACTIONS[action];
    if (!def || action === 'none') return false;
    try {
      if (def.where === 'tab') {
        const r = await A.send({ type: 'tab', action });
        if (!r.ok) return fail(ctx, r.error || 'Not available here');
        if (!QUIET_TAB.has(action)) say(ctx, r.detail ? def.label + ' · ' + r.detail : def.label, true);
        return true;
      }
      const fn = PAGE[action];
      return fn ? await fn(ctx) : fail(ctx, 'Not available');
    } catch (e) {
      return fail(ctx, def.label + ' failed');
    }
  }

  MF.actions = { run, context };
})(globalThis);
