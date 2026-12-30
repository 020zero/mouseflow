/* MouseFlow — right-button state machine (gestures, quick action wheel),
 * wheel combinations and button chords, all driven by settings.bindings. */
(function (root) {
  'use strict';
  const MF = root.MF;
  const A = MF.app;
  const run = (action, ctx) => MF.actions.run(action, ctx);

  let rb = null;               // current right-button press
  let left = null;             // current left press {x, y, moved}
  let suppressClick = false;   // swallow the click that ends a combo
  let lastWheel = 0;
  let menuOnPress = false;     // platform opens the context menu on press (macOS/Linux)
  let lastPlainRight = 0;
  let hintShown = false;

  /* =====================================================================
   * Gesture UI: trail + action preview
   * ===================================================================== */

  let canvas = null, g2d = null, hint = null;

  function accent() {
    return A.rootEl && A.rootEl.classList.contains('dark') ? 'rgba(236,236,238,.7)' : 'rgba(28,28,30,.55)';
  }

  function showGestureUi() {
    A.ui();
    if (A.settings.gestureTrail) {
      const dpr = root.devicePixelRatio || 1;
      canvas = A.el('canvas', 'trail');
      canvas.width = Math.round(innerWidth * dpr);
      canvas.height = Math.round(innerHeight * dpr);
      canvas.style.width = innerWidth + 'px';
      canvas.style.height = innerHeight + 'px';
      g2d = canvas.getContext('2d');
      g2d.scale(dpr, dpr);
      g2d.lineWidth = 2;
      g2d.lineCap = 'round';
      g2d.lineJoin = 'round';
      g2d.strokeStyle = accent();
      A.rootEl.appendChild(canvas);
    }
    hint = A.el('div', 'hint');
    A.rootEl.appendChild(hint);
  }

  function drawTo(x, y) {
    if (!g2d || !rb) return;
    const [px, py] = rb.last;
    g2d.beginPath();
    g2d.moveTo(px, py);
    g2d.lineTo(x, y);
    g2d.stroke();
  }

  function gestureDirection() {
    return MF.classifyDirection(rb.x - rb.x0, rb.y - rb.y0, A.settings.gestureThreshold);
  }

  function updateHint() {
    if (!hint || !rb) return;
    const dir = gestureDirection();
    const action = dir ? A.settings.gestureMap[dir] : 'none';
    hint.innerHTML = '';
    if (dir && action !== 'none') {
      hint.className = 'hint';
      hint.append(A.el('span', '', MF.icon(MF.ACTIONS[action].icon, 14)), document.createTextNode(MF.ACTIONS[action].label));
    } else {
      hint.className = 'hint none';
      if (dir) hint.append(A.el('span', '', MF.dirIcon(dir, 14)), document.createTextNode('No action'));
      else hint.textContent = 'Release to cancel';
    }
    const r = hint.getBoundingClientRect();
    const pos = MF.placeBox(rb.x + 18, rb.y + 18, r.width || 120, r.height || 24, innerWidth, innerHeight);
    hint.style.left = pos.x + 'px';
    hint.style.top = pos.y + 'px';
  }

  function hideGestureUi() {
    if (canvas) canvas.remove();
    if (hint) hint.remove();
    canvas = g2d = hint = null;
  }

  /* =====================================================================
   * Quick action wheel
   * ===================================================================== */

  const RADIAL_SIZE = 176, R_OUT = 86, R_IN = 30, DEAD = 22;
  let radial = null;           // {box, segs, icons, label, items, sel}

  function radialItems(ctx) {
    const s = ctx.snap || {};
    // Field under the cursor, or the field holding the current selection.
    const field = ctx.under || (s.text && s.editable);
    if (field && !s.sensitive) {
      return s.text
        ? ['copy', 'cut', 'paste', 'search', 'undo', 'redo', 'selectAll', 'history']
        : ['paste', 'pastePlain', 'undo', 'redo', 'selectAll', 'history'];
    }
    if (s.text) return ['copy', 'search', 'translate', 'append', 'copyClean', 'upper', 'selectAll', 'history'];
    if (ctx.link && ctx.image) return ['copyLink', 'openLinkNewTab', 'copyImageUrl', 'openImageNewTab', 'copyLinkText', 'history'];
    if (ctx.link) return ['copyLink', 'openLinkNewTab', 'copyLinkText', 'copyPageUrl', 'back', 'history'];
    if (ctx.image) return ['copyImageUrl', 'openImageNewTab', 'copyPageUrl', 'back', 'forward', 'history'];
    return ['back', 'forward', 'reload', 'copyPageUrl', 'reopenTab', 'duplicateTab', 'selectAll', 'history'];
  }

  function wedge(a0, a1, R, r, c) {
    const p = (ang, rad) => [(c + rad * Math.sin(ang)).toFixed(2), (c - rad * Math.cos(ang)).toFixed(2)];
    const [x0, y0] = p(a0, R), [x1, y1] = p(a1, R), [x2, y2] = p(a1, r), [x3, y3] = p(a0, r);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return `M${x0} ${y0}A${R} ${R} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 ${large} 0 ${x3} ${y3}Z`;
  }

  function openRadial() {
    if (!rb || rb.mode !== 'pending' || !A.active()) return;
    rb.mode = 'radial';
    A.ui();
    const items = radialItems(rb.ctx);
    const n = items.length, span = (Math.PI * 2) / n, c = RADIAL_SIZE / 2;
    const box = A.el('div', 'radial');
    const pt = (ang, r) => [(c + r * Math.sin(ang)).toFixed(2), (c - r * Math.cos(ang)).toFixed(2)];
    // One disc with hairline dividers; the chosen sector is filled.
    let svg = `<svg width="${RADIAL_SIZE}" height="${RADIAL_SIZE}" viewBox="0 0 ${RADIAL_SIZE} ${RADIAL_SIZE}" aria-hidden="true">`;
    svg += `<g class="ringShadow"><circle class="disc" cx="${c}" cy="${c}" r="${R_OUT}"/></g>`;
    items.forEach((_, i) => {
      const mid = i * span;
      svg += `<path class="seg" data-i="${i}" d="${wedge(mid - span / 2, mid + span / 2, R_OUT, R_IN, c)}"/>`;
    });
    items.forEach((_, i) => {
      const [x1, y1] = pt(i * span - span / 2, R_IN), [x2, y2] = pt(i * span - span / 2, R_OUT);
      svg += `<line class="div" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    });
    svg += `<circle class="edge" cx="${c}" cy="${c}" r="${R_OUT - 0.5}"/>`;
    svg += `<circle class="hub" cx="${c}" cy="${c}" r="${R_IN}"/>`;
    svg += '</svg>';
    box.innerHTML = svg;
    const icons = items.map((id, i) => {
      const mid = i * span, rr = (R_OUT + R_IN) / 2 + 1;
      const ic = A.el('div', 'ico', MF.icon(MF.ACTIONS[id].icon, 16));
      ic.style.cssText = `position:absolute;left:${c + rr * Math.sin(mid) - 8}px;top:${c - rr * Math.cos(mid) - 8}px`;
      ic.title = MF.ACTIONS[id].label;
      box.appendChild(ic);
      return ic;
    });
    const label = A.el('div', 'label none');
    label.textContent = 'Choose';
    box.appendChild(label);
    const cx = Math.max(c + 4, Math.min(rb.x0, innerWidth - c - 4));
    const cy = Math.max(c + 4, Math.min(rb.y0, innerHeight - c - 4));
    box.style.left = cx - c + 'px';
    box.style.top = cy - c + 'px';
    A.rootEl.appendChild(box);
    radial = { box, segs: Array.from(box.querySelectorAll('path.seg')), icons, label, items, sel: -1 };
    updateRadial();
  }

  function updateRadial() {
    if (!radial || !rb) return;
    // Direction is measured from the press point, so the menu works even when
    // it had to be shifted to stay on screen.
    const sel = MF.radialSector(rb.x - rb.x0, rb.y - rb.y0, radial.items.length, DEAD);
    if (sel === radial.sel) return;
    radial.sel = sel;
    radial.segs.forEach((p, i) => p.classList.toggle('on', i === sel));
    radial.icons.forEach((ic, i) => ic.classList.toggle('on', i === sel));
    radial.label.className = sel < 0 ? 'label none' : 'label';
    radial.label.textContent = sel < 0 ? 'Cancel' : MF.ACTIONS[radial.items[sel]].label;
  }

  function closeRadial() {
    if (radial) radial.box.remove();
    radial = null;
  }

  /* =====================================================================
   * Right-button state machine
   * ===================================================================== */

  function startRight(e) {
    const el = A.deepTarget(e);
    rb = {
      x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, last: [e.clientX, e.clientY],
      mode: 'pending', el, timer: null, released: false,
      ctx: MF.actions.context(e.clientX, e.clientY, el)
    };
    if (A.settings.radial) rb.timer = A.later(openRadial, A.settings.radialHoldMs);
  }

  function endRightUi() {
    if (rb) A.cancel(rb.timer);
    hideGestureUi();
    closeRadial();
  }

  /** Abort without executing (lost button state, blur, Escape). */
  function cancelRight(silent) {
    if (!rb) return;
    const wasActive = rb.mode === 'gesture' || rb.mode === 'radial';
    endRightUi();
    if (wasActive) {
      rb.mode = 'cancelled';
      if (!silent) A.toast('Cancelled', false, rb.x, rb.y);
    }
  }

  function onRightMove(e) {
    if (!(e.buttons & 2)) {          // released where we could not see it
      endRightUi();
      rb = null;
      return;
    }
    rb.x = e.clientX; rb.y = e.clientY;
    const s = A.settings;
    if (rb.mode === 'pending') {
      if (Math.hypot(rb.x - rb.x0, rb.y - rb.y0) >= s.gestureThreshold) {
        A.cancel(rb.timer);
        if (s.gestures) {
          rb.mode = 'gesture';
          showGestureUi();
          rb.last = [rb.x0, rb.y0];
        } else {
          rb.mode = 'inert';         // a right-drag with gestures off stays native
        }
      }
    }
    if (rb.mode === 'gesture') {
      drawTo(rb.x, rb.y);
      rb.last = [rb.x, rb.y];
      updateHint();
    } else if (rb.mode === 'radial') {
      updateRadial();
    }
  }

  function onRightUp(e) {
    const r = rb;
    rb = null;
    if (!r) return;
    A.cancel(r.timer);
    r.x = e.clientX; r.y = e.clientY;
    const ctx = Object.assign({}, r.ctx, { x: e.clientX, y: e.clientY });
    switch (r.mode) {
      case 'gesture': {
        const dir = MF.classifyDirection(r.x - r.x0, r.y - r.y0, A.settings.gestureThreshold);
        hideGestureUi();
        A.armContextSuppression();
        e.preventDefault();
        const action = dir ? A.settings.gestureMap[dir] : 'none';
        if (action && action !== 'none') run(action, ctx);
        break;
      }
      case 'radial': {
        const sel = radial ? radial.sel : -1;
        const items = radial ? radial.items : [];
        closeRadial();
        A.armContextSuppression();
        e.preventDefault();
        if (sel >= 0) run(items[sel], ctx);
        break;
      }
      case 'wheel':
      case 'rocker':
      case 'cancelled':
        A.armContextSuppression();
        e.preventDefault();
        break;
      default:
        // A plain right click: the native context menu is left alone.
        if (r.swallowedMenu) {
          lastPlainRight = performance.now();
          if (!hintShown) {
            hintShown = true;
            A.toast('Right-click twice for the browser menu', true, e.clientX, e.clientY);
          }
        }
    }
  }

  function onContextMenu(e) {
    if (!A.active()) return;
    if (A.suppressContext) {
      A.suppressContext = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (rb && !rb.released && (e.buttons & 2 || rb.mode === 'pending')) {
      // macOS/Linux: the menu is requested on press, before we know the intent.
      menuOnPress = true;
      const s = A.settings;
      const b = s.bindings;
      if (!s.gestures && !s.radial && b.rightWheelUp === 'none' && b.rightWheelDown === 'none' && b.rightHoldLeftClick === 'none') return;
      if (performance.now() - lastPlainRight < 500) {   // double right-click → native menu
        endRightUi();
        rb = null;
        return;
      }
      rb.swallowedMenu = true;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  /* =====================================================================
   * Wheel + rocker
   * ===================================================================== */

  function onWheel(e) {
    if (!A.active() || A.isOwnEvent(e)) return;
    const s = A.settings;
    const delta = e.deltaY || e.deltaX;
    if (!delta) return;
    // Which wheel binding applies depends on the buttons held. Plain scrolling has none.
    let base = null, isRight = false;
    if (e.buttons & 2) { base = 'rightWheel'; isRight = true; }
    else if (e.buttons & 4) base = 'middleWheel';
    else if ((e.buttons & 1) && left && !left.moved) base = 'leftWheel';
    if (!base) return;
    const id = base + (delta < 0 ? 'Up' : 'Down');
    const action = s.bindings[id];
    if (!action || action === 'none') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (isRight) {
      if (rb) {
        endRightUi();
        rb.mode = 'wheel';
      }
      A.armContextSuppression(8000);
    } else {
      suppressClick = true;
    }
    const now = performance.now();
    if (now - lastWheel < s.wheelCooldownMs) return;
    lastWheel = now;
    const el = A.deepTarget(e);
    const ctx = rb ? Object.assign({}, rb.ctx, { x: e.clientX, y: e.clientY }) : MF.actions.context(e.clientX, e.clientY, el);
    run(action, ctx);
  }

  function onDown(e) {
    if (!A.active() || !A.alive() || A.isOwnEvent(e)) return;
    const s = A.settings;
    if (e.button === 0) {
      suppressClick = false;
      if (rb) {
        if (rb.mode === 'gesture' || rb.mode === 'radial') {
          // Left click while gesturing cancels the gesture.
          cancelRight(false);
          e.preventDefault(); e.stopImmediatePropagation();
          suppressClick = true;
          return;
        }
        const chord = s.bindings.rightHoldLeftClick;
        if (chord !== 'none' && rb.mode === 'pending') {
          A.cancel(rb.timer);
          rb.mode = 'rocker';
          e.preventDefault(); e.stopImmediatePropagation();
          suppressClick = true;
          run(chord, Object.assign({}, rb.ctx, { x: e.clientX, y: e.clientY }));
          return;
        }
      }
      left = { x: e.clientX, y: e.clientY, moved: false };
      return;
    }
    if (e.button === 2) {
      const chord = s.bindings.leftHoldRightClick;
      if (chord !== 'none' && (e.buttons & 1) && left && !left.moved) {
        e.preventDefault(); e.stopImmediatePropagation();
        suppressClick = true;
        run(chord, MF.actions.context(e.clientX, e.clientY, A.deepTarget(e)));
        return;
      }
      if (rb) endRightUi();
      startRight(e);
    }
  }

  function onMove(e) {
    if (left && !left.moved && Math.hypot(e.clientX - left.x, e.clientY - left.y) > 4) left.moved = true;
    if (rb && A.active()) onRightMove(e);
  }

  function onUp(e) {
    if (!A.active()) return;
    if (e.button === 2) onRightUp(e);
    else if (e.button === 0) {
      left = null;
      if (suppressClick) A.later(() => { suppressClick = false; }, 0);
    }
  }

  function onDouble(e) {
    if (e.button !== 0 || !A.active() || A.isOwnEvent(e)) return;
    const action = A.settings.bindings.leftDouble;
    if (!action || action === 'none') return;
    const el = A.deepTarget(e);
    // Let the browser finish its word selection first, then act on the result.
    A.later(() => run(action, MF.actions.context(e.clientX, e.clientY, el)), 0);
  }

  function onClick(e) {
    if (suppressClick && e.button === 0) {
      suppressClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  function onKey(e) {
    // The options-page recorder receives the combination before any action runs.
    if (A.recordingShortcut || e.defaultPrevented || e.isComposing || e.keyCode === 229 ||
        (e.getModifierState && e.getModifierState('AltGraph'))) return;
    if (A.active() && A.alive() && !A.isOwnEvent(e) && A.settings.keyboardBindings.length) {
      const key = MF.keyboardShortcut(e);
      const binding = key && A.settings.keyboardBindings.find(b => MF.keyboardId(b) === MF.keyboardId(key));
      if (binding) {
        const el = A.deepTarget(e);
        if (MF.isSensitiveField(el)) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.repeat) return;
        const rect = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        const x = rect && rect.width ? Math.min(innerWidth - 20, Math.max(20, rect.left + rect.width / 2)) : innerWidth / 2;
        const y = rect && rect.height ? Math.min(innerHeight - 30, Math.max(20, rect.bottom)) : innerHeight / 2;
        run(binding.action, MF.actions.context(x, y, el));
        return;
      }
    }
    if (e.key === 'Escape' && rb && (rb.mode === 'gesture' || rb.mode === 'radial')) {
      e.preventDefault();
      cancelRight(false);
    }
  }

  function reset() {
    endRightUi();
    rb = null;
    left = null;
  }

  A.register({
    init() {
      A.on(window, 'mousedown', onDown);
      A.on(window, 'mousemove', onMove, { passive: true });
      A.on(window, 'mouseup', onUp);
      A.on(window, 'click', onClick);
      A.on(window, 'dblclick', onDouble);
      A.on(window, 'contextmenu', onContextMenu);
      A.on(window, 'wheel', onWheel, { passive: false });
      A.on(window, 'keydown', onKey);
      A.on(window, 'blur', reset, { capture: false });
      A.on(document, 'visibilitychange', () => {
        if (document.hidden) { reset(); A.suppressContext = false; }
      });
    },
    onSettings() { if (!A.active()) reset(); },
    teardown: reset,
    _state: () => ({ rb, menuOnPress })
  });
})(globalThis);
