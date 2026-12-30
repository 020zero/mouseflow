/* MouseFlow — settings schema, defaults and action catalogue.
 * Classic script: attaches to globalThis.MF so it can be shared by the
 * content script, the service worker (module import), options and popup. */
(function (root) {
  'use strict';
  const MF = (root.MF = root.MF || {});

  /* Every action any input can trigger. `where` says where it runs:
   * page = content script, tab = service worker, ui = MouseFlow UI. */
  const ACTIONS = {
    none:           { label: 'No action',             icon: 'none',      where: 'none' },
    copy:           { label: 'Copy',                  icon: 'copy',      where: 'page' },
    cut:            { label: 'Cut',                   icon: 'cut',       where: 'page' },
    paste:          { label: 'Paste',                 icon: 'paste',     where: 'page' },
    pastePlain:     { label: 'Paste as plain text',   icon: 'pastePlain',where: 'page' },
    undo:           { label: 'Undo',                  icon: 'undo',      where: 'page' },
    redo:           { label: 'Redo',                  icon: 'redo',      where: 'page' },
    selectAll:      { label: 'Select all',            icon: 'selectAll', where: 'page' },
    history:        { label: 'Clipboard history',     icon: 'history',   where: 'page' },
    search:         { label: 'Search selection',      icon: 'search',    where: 'page' },
    translate:      { label: 'Translate selection',   icon: 'translate', where: 'page' },
    append:         { label: 'Append to clipboard',   icon: 'append',    where: 'page' },
    copyClean:      { label: 'Copy without extra whitespace', icon: 'clean', where: 'page' },
    upper:          { label: 'UPPERCASE',             icon: 'upper',     where: 'page' },
    lower:          { label: 'lowercase',             icon: 'lower',     where: 'page' },
    copyLink:       { label: 'Copy link',             icon: 'link',      where: 'page' },
    copyLinkText:   { label: 'Copy link text',        icon: 'text',      where: 'page' },
    openLinkNewTab: { label: 'Open link in new tab',  icon: 'external',  where: 'page' },
    copyImageUrl:   { label: 'Copy image URL',        icon: 'image',     where: 'page' },
    openImageNewTab:{ label: 'Open image in new tab', icon: 'external',  where: 'page' },
    copyPageUrl:    { label: 'Copy page URL',         icon: 'pageLink',  where: 'page' },
    scrollTop:      { label: 'Scroll to top',         icon: 'top',       where: 'page' },
    scrollBottom:   { label: 'Scroll to bottom',      icon: 'bottom',    where: 'page' },
    back:           { label: 'Back',                  icon: 'back',      where: 'tab' },
    forward:        { label: 'Forward',               icon: 'forward',   where: 'tab' },
    reload:         { label: 'Reload',                icon: 'reload',    where: 'tab' },
    newTab:         { label: 'New tab',               icon: 'newTab',    where: 'tab' },
    closeTab:       { label: 'Close tab',             icon: 'closeTab',  where: 'tab' },
    prevTab:        { label: 'Previous tab',          icon: 'prevTab',   where: 'tab' },
    nextTab:        { label: 'Next tab',              icon: 'nextTab',   where: 'tab' },
    reopenTab:      { label: 'Reopen closed tab',     icon: 'reopen',    where: 'tab' },
    duplicateTab:   { label: 'Duplicate tab',         icon: 'duplicate', where: 'tab' },
    closeOtherTabs: { label: 'Close other tabs',      icon: 'closeOthers', where: 'page' },
    zoomIn:         { label: 'Zoom in',               icon: 'zoomIn',    where: 'tab' },
    zoomOut:        { label: 'Zoom out',              icon: 'zoomOut',   where: 'tab' },
    zoomReset:      { label: 'Reset zoom',            icon: 'zoomReset', where: 'tab' }
  };

  /* Actions offered in the gesture / wheel pickers (in display order). */
  const ASSIGNABLE = [
    'none', 'copy', 'cut', 'paste', 'pastePlain', 'undo', 'redo', 'selectAll', 'history',
    'search', 'translate', 'append', 'copyClean', 'upper', 'lower',
    'copyLink', 'copyImageUrl', 'copyPageUrl',
    'back', 'forward', 'reload', 'newTab', 'closeTab', 'prevTab', 'nextTab',
    'reopenTab', 'duplicateTab', 'closeOtherTabs',
    'scrollTop', 'scrollBottom', 'zoomIn', 'zoomOut', 'zoomReset'
  ];

  /* Directions, clockwise from up. */
  const DIRECTIONS = ['U', 'UR', 'R', 'DR', 'D', 'DL', 'L', 'UL'];
  const DIRECTION_LABELS = {
    U: 'Up', UR: 'Up-right', R: 'Right', DR: 'Down-right',
    D: 'Down', DL: 'Down-left', L: 'Left', UL: 'Up-left'
  };
  const DIRECTION_ARROWS = { U: '↑', UR: '↗', R: '→', DR: '↘', D: '↓', DL: '↙', L: '←', UL: '↖' };

  /* Two-way wheel bindings: [wheel up, wheel down]. */
  const WHEEL_MODES = {
    none:        { label: 'Off',                         up: 'none',      down: 'none' },
    tabs:        { label: 'Switch tabs',                 up: 'prevTab',   down: 'nextTab' },
    zoom:        { label: 'Zoom in / out',               up: 'zoomIn',    down: 'zoomOut' },
    edges:       { label: 'Jump to top / bottom',        up: 'scrollTop', down: 'scrollBottom' },
    history:     { label: 'Back / forward',              up: 'back',      down: 'forward' }
  };

  /* Every mouse input that can run an action. `id` is stored in settings.bindings.
   * Plain scrolling is deliberately not listed: it would break page scrolling. */
  const BINDINGS = [
    { id: 'leftDouble',         group: 'Left button',  label: 'Double-click',                 hint: 'Runs after word selection. When assigned to Paste, the existing clipboard is kept.', def: 'none' },
    { id: 'leftWheelUp',        group: 'Left button',  label: 'Left held + wheel up',         hint: 'Only while the left button is still.', def: 'none' },
    { id: 'leftWheelDown',      group: 'Left button',  label: 'Left held + wheel down',       hint: '', def: 'none' },
    { id: 'leftHoldRightClick', group: 'Left button',  label: 'Left held + right click',      hint: '', def: 'none' },
    { id: 'middleClick',        group: 'Middle button', label: 'Click in a text field',       hint: 'Elsewhere middle-click keeps its normal behaviour.', def: 'paste' },
    { id: 'middleHold',         group: 'Middle button', label: 'Hold in a text field',        hint: 'Hold time is set under Shortcuts below.', def: 'history' },
    { id: 'middleWheelUp',      group: 'Middle button', label: 'Middle held + wheel up',      hint: '', def: 'none' },
    { id: 'middleWheelDown',    group: 'Middle button', label: 'Middle held + wheel down',    hint: '', def: 'none' },
    { id: 'rightWheelUp',       group: 'Right button', label: 'Right held + wheel up',        hint: 'Right click without moving still opens the browser menu.', def: 'prevTab' },
    { id: 'rightWheelDown',     group: 'Right button', label: 'Right held + wheel down',      hint: '', def: 'nextTab' },
    { id: 'rightHoldLeftClick', group: 'Right button', label: 'Right held + left click',      hint: '', def: 'none' }
  ];
  const DEFAULT_BINDINGS = Object.fromEntries(BINDINGS.map(b => [b.id, b.def]));
  const BINDING_IDS = new Set(BINDINGS.map(b => b.id));

  const EXPIRY = {
    never: { label: 'Never', ms: 0 },
    '1h':  { label: '1 hour', ms: 3600e3 },
    '1d':  { label: '24 hours', ms: 86400e3 },
    '7d':  { label: '7 days', ms: 7 * 86400e3 },
    '30d': { label: '30 days', ms: 30 * 86400e3 }
  };

  const DEFAULTS = {
    enabled: true,
    theme: 'system',            // system | light | dark
    feedback: true,             // toasts after actions

    // Clipboard
    autoCopy: true,
    autoCopyInEditable: true,
    minSelection: 2,            // characters
    selectionToolbar: true,
    trimOnCopy: false,          // collapse redundant whitespace on every copy
    appendSeparator: '\n',
    captureCopies: true,        // record page copies (Ctrl+C, menu) into history
    historyLimit: 50,
    historyExpiry: '7d',
    translateTo: 'en',

    // Middle button
    middleHoldMs: 400,
    pasteFormat: 'auto',        // auto (rich where supported) | plain
    linkLongPress: true,        // long middle press on a link copies it

    // Right button
    gestures: true,
    gestureTrail: true,
    gestureThreshold: 14,       // px before a press becomes a gesture
    gestureMap: {
      UL: 'copy', U: 'newTab', UR: 'paste',
      L: 'back', R: 'forward',
      DL: 'prevTab', D: 'closeTab', DR: 'nextTab'
    },
    radial: true,
    radialHoldMs: 450,

    // Wheel / button combos
    bindings: DEFAULT_BINDINGS,
    keyboardBindings: [],       // opt-in; existing browser shortcuts stay available
    wheelCooldownMs: 90,

    // Sites
    excludedSites: []
  };

  const LIMITS = {
    gestureThreshold: [6, 60],
    radialHoldMs: [250, 1200],
    middleHoldMs: [250, 1200],
    minSelection: [1, 50],
    wheelCooldownMs: [0, 500],
    historyLimit: [5, 500]
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /** Shortcut table. Settings saved before shortcuts existed are converted once. */
  function normalizeBindings(stored) {
    const out = clone(DEFAULT_BINDINGS);
    if (stored && stored.bindings && typeof stored.bindings === 'object') {
      for (const id of BINDING_IDS) {
        const v = stored.bindings[id];
        if (typeof v === 'string' && ACTIONS[v]) out[id] = v;
      }
      return out;
    }
    if (!stored || typeof stored !== 'object') return out;
    // Legacy keys (before shortcuts): middlePaste, middleHistory, rightWheel, leftWheel, rocker.
    if (stored.middlePaste === false) out.middleClick = 'none';
    if (stored.middleHistory === false) out.middleHold = 'none';
    const wheel = (mode, up, down) => {
      const m = WHEEL_MODES[mode];
      if (m) { out[up] = m.up; out[down] = m.down; }
    };
    if (typeof stored.rightWheel === 'string') wheel(stored.rightWheel, 'rightWheelUp', 'rightWheelDown');
    if (typeof stored.leftWheel === 'string') wheel(stored.leftWheel, 'leftWheelUp', 'leftWheelDown');
    if (stored.rocker === true) { out.leftHoldRightClick = 'back'; out.rightHoldLeftClick = 'forward'; }
    return out;
  }

  // Physical key codes make saved shortcuts independent of shifted character names.
  function keyboardShortcut(value) {
    if (!value || typeof value !== 'object') return null;
    const code = value.code;
    if (typeof code !== 'string' || !/^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2])|Arrow(Up|Down|Left|Right)|Space|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Backslash|Minus|Equal)$/.test(code)) return null;
    const k = { code, ctrl: value.ctrl === true || value.ctrlKey === true,
      alt: value.alt === true || value.altKey === true, shift: value.shift === true || value.shiftKey === true,
      meta: value.meta === true || value.metaKey === true };
    if (!k.ctrl && !k.meta) return null;
    // Keep ordinary editing and familiar browser commands available.
    if (!k.alt && /^(Key[ACDFHJLNOPRSTUVWXYZ]|F([1-9]|1[0-2]))$/.test(code)) return null;
    return k;
  }
  function keyboardId(k) { return [k.ctrl, k.alt, k.shift, k.meta, k.code].join(':'); }
  function keyboardLabel(k) {
    if (!k) return 'Record shortcut';
    const key = k.code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '');
    return [k.ctrl && 'Ctrl', k.alt && 'Alt', k.shift && 'Shift', k.meta && 'Meta', key].filter(Boolean).join(' + ');
  }
  function normalizeKeyboardBindings(values) {
    if (!Array.isArray(values)) return [];
    const out = [], seen = new Set();
    for (const value of values.slice(0, 50)) {
      if (!value || typeof value.action !== 'string' || !Object.hasOwn(ACTIONS, value.action) || value.action === 'none') continue;
      const k = keyboardShortcut(value);
      if (!k || seen.has(keyboardId(k))) continue;
      seen.add(keyboardId(k));
      out.push(Object.assign(k, { action: value.action }));
    }
    return out;
  }

  /* Merge stored settings over defaults, dropping unknown/invalid values. */
  function normalizeSettings(stored) {
    const s = clone(DEFAULTS);
    if (!stored || typeof stored !== 'object') return s;
    for (const k of Object.keys(DEFAULTS)) {
      if (!(k in stored)) continue;
      const v = stored[k], d = DEFAULTS[k];
      if (k === 'keyboardBindings') continue;
      if (k === 'bindings') continue;   // handled below
      if (k === 'gestureMap') {
        for (const dir of DIRECTIONS) {
          if (v && typeof v[dir] === 'string' && ACTIONS[v[dir]]) s.gestureMap[dir] = v[dir];
        }
      } else if (k === 'excludedSites') {
        if (Array.isArray(v)) s.excludedSites = v.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().toLowerCase());
      } else if (typeof v === typeof d) {
        s[k] = v;
      }
    }
    for (const [k, [lo, hi]] of Object.entries(LIMITS)) s[k] = Math.min(hi, Math.max(lo, Math.round(+s[k] || DEFAULTS[k])));
    s.bindings = normalizeBindings(stored);
    s.keyboardBindings = normalizeKeyboardBindings(stored.keyboardBindings);
    if (!EXPIRY[s.historyExpiry]) s.historyExpiry = DEFAULTS.historyExpiry;
    if (!['system', 'light', 'dark'].includes(s.theme)) s.theme = 'system';
    if (!['auto', 'plain'].includes(s.pasteFormat)) s.pasteFormat = 'auto';
    return s;
  }

  function settingsForInstall(stored, details) {
    const settings = normalizeSettings(stored);
    // Apply this user's requested text-field copy setup once when upgrading 1.0.0.
    // Later reloads and updates preserve any changes made with the settings toggles.
    if (details.reason === 'update' && details.previousVersion === '1.0.0') {
      settings.autoCopy = true;
      settings.autoCopyInEditable = true;
    }
    return settings;
  }

  Object.assign(MF, {
    ACTIONS, ASSIGNABLE, DIRECTIONS, DIRECTION_LABELS, DIRECTION_ARROWS,
    WHEEL_MODES, BINDINGS, DEFAULT_BINDINGS, EXPIRY, DEFAULTS, LIMITS, normalizeSettings,
    keyboardShortcut, keyboardId, keyboardLabel, normalizeKeyboardBindings, settingsForInstall
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
