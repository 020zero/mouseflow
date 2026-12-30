/* MouseFlow — unit tests for pure logic. Open tests/unit.html as an extension
 * page (chrome-extension://<id>/tests/unit.html) or any static server. */
(function () {
  'use strict';
  const MF = globalThis.MF;
  const results = { pass: 0, fail: 0, failures: [] };
  const lines = [];
  function test(name, fn) {
    try { fn(); results.pass++; lines.push('✓ ' + name); }
    catch (e) { results.fail++; results.failures.push(name + ': ' + e.message); lines.push('✗ ' + name + ' — ' + e.message); }
  }
  function eq(a, b, msg) {
    const sa = JSON.stringify(a), sb = JSON.stringify(b);
    if (sa !== sb) throw new Error((msg || '') + ' expected ' + sb + ' got ' + sa);
  }
  function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }
  const box = document.getElementById('sandbox');
  const make = html => { box.innerHTML = html; return box.firstElementChild; };

  test('classifyDirection: 8 directions', () => {
    const d = 60;
    eq(MF.classifyDirection(0, -d, 14), 'U');
    eq(MF.classifyDirection(d, -d, 14), 'UR');
    eq(MF.classifyDirection(d, 0, 14), 'R');
    eq(MF.classifyDirection(d, d, 14), 'DR');
    eq(MF.classifyDirection(0, d, 14), 'D');
    eq(MF.classifyDirection(-d, d, 14), 'DL');
    eq(MF.classifyDirection(-d, 0, 14), 'L');
    eq(MF.classifyDirection(-d, -d, 14), 'UL');
  });
  test('classifyDirection: below threshold is null (cancel)', () => {
    eq(MF.classifyDirection(5, 5, 14), null);
    eq(MF.classifyDirection(0, 0, 14), null);
  });
  test('classifyDirection: sector boundaries are 45° wide', () => {
    eq(MF.classifyDirection(100, -30, 14), 'R');    // ~73° from up
    eq(MF.classifyDirection(100, -50, 14), 'UR');   // ~63° from up
    eq(MF.classifyDirection(-30, 100, 14), 'D');
  });
  test('radialSector: dead zone and sectors', () => {
    eq(MF.radialSector(3, 3, 8, 22), -1);
    eq(MF.radialSector(0, -50, 8, 22), 0);
    eq(MF.radialSector(50, 0, 8, 22), 2);
    eq(MF.radialSector(-50, 0, 4, 22), 3);   // 4 items: left is the last sector
  });
  test('placeBox keeps boxes in the viewport', () => {
    eq(MF.placeBox(990, 790, 100, 50, 1000, 800, 8), { x: 892, y: 742 });
    eq(MF.placeBox(-20, -20, 100, 50, 1000, 800, 8), { x: 8, y: 8 });
  });
  test('getEditable: supported fields', () => {
    ok(MF.getEditable(make('<input type="text">')).kind === 'input');
    ok(MF.getEditable(make('<input>')).kind === 'input');
    ok(MF.getEditable(make('<input type="email">')).kind === 'input');
    ok(MF.getEditable(make('<textarea></textarea>')).kind === 'textarea');
    eq(MF.getEditable(make('<input type="checkbox">')), null);
    eq(MF.getEditable(make('<textarea readonly></textarea>')), null);
    eq(MF.getEditable(make('<input disabled>')), null);
    eq(MF.getEditable(make('<p>hi</p>')), null);
  });
  test('getEditable: contenteditable resolves to editing host', () => {
    box.hidden = false;
    const host = make('<div contenteditable="true"><p><b id="inner">x</b></p></div>');
    const r = MF.getEditable(host.querySelector('#inner').firstChild);
    box.hidden = true;
    ok(r && r.kind === 'rich' && r.el === host, 'host');
  });
  test('isSensitiveField', () => {
    ok(MF.isSensitiveField(make('<input type="password">')));
    ok(MF.isSensitiveField(make('<input autocomplete="cc-number">')));
    ok(MF.isSensitiveField(make('<input autocomplete="one-time-code">')));
    ok(MF.isSensitiveField(make('<input name="otp_code">')));
    ok(MF.isSensitiveField(make('<input id="cardNumber">')));
    ok(MF.isSensitiveField(make('<input aria-label="CVV">')));
    ok(!MF.isSensitiveField(make('<input name="email">')));
    ok(!MF.isSensitiveField(make('<input name="company">')));
    ok(!MF.isSensitiveField(make('<textarea name="comment"></textarea>')));
    const pw = make('<input type="password">');
    MF.wasPassword.add(pw);
    pw.type = 'text';
    ok(MF.isSensitiveField(pw), 'show-password toggled field');
  });
  test('supportsSelectionApi', () => {
    ok(MF.supportsSelectionApi(make('<input>')));
    ok(!MF.supportsSelectionApi(make('<input type="email">')));
    ok(MF.supportsSelectionApi(make('<textarea></textarea>')));
  });
  test('cleanWhitespace', () => {
    eq(MF.cleanWhitespace('  a \t b  \r\n\n\n\n c\u00a0 d \u200b'), 'a b\n\nc d');
    eq(MF.cleanWhitespace('line  one \n   line two'), 'line one\nline two');
  });
  test('classifyText', () => {
    eq(MF.classifyText('https://example.com/x?y=1'), 'url');
    eq(MF.classifyText(' mailto:a@b.c '), 'url');
    eq(MF.classifyText('a\nb'), 'multiline');
    eq(MF.classifyText('hi', '<b>hi</b>'), 'rich');
    eq(MF.classifyText('hello world'), 'text');
  });
  test('sanitizeHtml strips scripts, handlers and unsafe URLs', () => {
    const out = MF.sanitizeHtml('<p onclick="x()">a<script>alert(1)</script><b>b</b>' +
      '<a href="javascript:alert(1)">c</a><a href="https://e.com" target="_blank">d</a>' +
      '<custom-el><i>e</i></custom-el><img src="x" onerror="y"><iframe src="https://e.com"></iframe><style>*{}</style></p>');
    ok(!/script|onclick|onerror|javascript|iframe|style|target/i.test(out), out);
    ok(out.includes('<b>b</b>'), 'bold kept');
    ok(out.includes('<a href="https://e.com">d</a>'), 'safe link kept');
    ok(out.includes('<a>c</a>'), 'unsafe href removed');
    ok(out.includes('<i>e</i>'), 'unknown unwrapped');
  });
  test('hostMatches / normalizeSitePattern', () => {
    ok(MF.hostMatches('example.com', ['example.com']));
    ok(MF.hostMatches('docs.example.com', ['example.com']));
    ok(MF.hostMatches('www.example.com', ['https://www.example.com/path']));
    ok(MF.hostMatches('a.example.com', ['*.example.com']));
    ok(!MF.hostMatches('badexample.com', ['example.com']));
    ok(!MF.hostMatches('example.com', []));
    eq(MF.normalizeSitePattern(' HTTPS://Www.Example.com:8080/x?y '), 'example.com');
  });
  test('historyAdd: newest first, dedupe, keeps pin', () => {
    let l = [];
    l = MF.historyAdd(l, { text: 'a' }, 10, 1);
    l = MF.historyAdd(l, { text: 'b' }, 10, 2);
    l[1].pinned = true;                           // pin "a"
    l = MF.historyAdd(l, { text: 'a' }, 10, 3);
    eq(l.map(x => x.text), ['a', 'b']);
    ok(l[0].pinned, 'pin survives re-copy');
    eq(l[0].created, 3);
  });
  test('historyAdd: limit applies to unpinned only, ignores blank', () => {
    let l = [];
    l = MF.historyAdd(l, { text: 'p' }, 2, 1); l[0].pinned = true;
    for (const t of ['1', '2', '3']) l = MF.historyAdd(l, { text: t }, 2, 5);
    eq(l.map(x => x.text), ['3', '2', 'p']);
    eq(MF.historyAdd(l, { text: '   ' }, 2).length, 3);
  });
  test('historyAdd: kinds', () => {
    const l = MF.historyAdd([], { text: 'https://a.b/c' }, 5);
    eq(l[0].kind, 'url');
  });
  test('historyPrune: expiry keeps pinned', () => {
    const l = [{ text: 'old', created: 0 }, { text: 'pin', created: 0, pinned: true }, { text: 'new', created: 900 }];
    eq(MF.historyPrune(l, 500, 1000).map(x => x.text), ['pin', 'new']);
    eq(MF.historyPrune(l, 0, 1000).length, 3);
  });
  test('normalizeSettings: defaults, clamping, invalid values', () => {
    const s = MF.normalizeSettings({ gestureThreshold: 1000, middleHoldMs: 'x', gestureMap: { U: 'reload', D: 'bogus' },
      bindings: { rightWheelUp: 'nope', leftDouble: 'paste', middleClick: 42 }, excludedSites: [' Example.com ', 3, ''], autoCopy: 'yes', unknown: 1 });
    eq(s.gestureThreshold, 60);
    eq(s.middleHoldMs, MF.DEFAULTS.middleHoldMs);
    eq(s.gestureMap.U, 'reload');
    eq(s.gestureMap.D, MF.DEFAULTS.gestureMap.D);
    eq(s.bindings.rightWheelUp, 'prevTab');
    eq(s.bindings.leftDouble, 'paste');
    eq(s.bindings.middleClick, 'paste');
    eq(s.excludedSites, ['example.com']);
    eq(s.autoCopy, true);
    ok(!('unknown' in s));
  });
  test('legacy settings migrate to shortcuts', () => {
    const s = MF.normalizeSettings({ rightWheel: 'zoom', leftWheel: 'history', middlePaste: false, middleHistory: false, rocker: true });
    eq(s.bindings.rightWheelUp, 'zoomIn');
    eq(s.bindings.rightWheelDown, 'zoomOut');
    eq(s.bindings.leftWheelUp, 'back');
    eq(s.bindings.middleClick, 'none');
    eq(s.bindings.middleHold, 'none');
    eq(s.bindings.leftHoldRightClick, 'back');
    eq(s.bindings.rightHoldLeftClick, 'forward');
    ok(!('rocker' in s) && !('rightWheel' in s));
  });
  test('every shortcut input has a default that is assignable', () => {
    for (const b of MF.BINDINGS) ok(MF.ASSIGNABLE.includes(MF.DEFAULT_BINDINGS[b.id]), b.id);
  });
  test('defaults: gesture map matches the specification', () => {
    eq(MF.DEFAULTS.gestureMap, { UL: 'copy', U: 'newTab', UR: 'paste', L: 'back', R: 'forward', DL: 'prevTab', D: 'closeTab', DR: 'nextTab' });
  });
  test('every assignable action exists and has an icon', () => {
    for (const a of MF.ASSIGNABLE) ok(MF.ACTIONS[a] && MF.ACTIONS[a].icon, a);
  });

  test('keyboard shortcuts validate modifiers and reserve native editing', () => {
    eq(MF.keyboardShortcut({ code: 'KeyV' }), null);
    eq(MF.keyboardShortcut({ code: 'KeyV', ctrl: true }), null);
    eq(MF.keyboardShortcut({ code: 'KeyT', meta: true }), null);
    eq(MF.keyboardShortcut({ code: 'Escape', ctrl: true, alt: true }), null);
    const k = MF.keyboardShortcut({ code: 'KeyV', ctrlKey: true, altKey: true });
    ok(k && k.ctrl && k.alt && !k.shift);
    eq(MF.keyboardLabel(k), 'Ctrl + Alt + V');
  });
  test('keyboard import rejects invalid actions and duplicate combinations', () => {
    const k = { code: 'KeyV', ctrl: true, alt: true, action: 'pastePlain' };
    const s = MF.normalizeSettings({ keyboardBindings: [k, Object.assign({}, k, {action:'history'}),
      Object.assign({}, k, {code:'KeyB', action:'bogus'}), null] });
    eq(s.keyboardBindings.length, 1);
    eq(s.keyboardBindings[0].action, 'pastePlain');
    eq(MF.normalizeSettings({keyboardBindings:{}}).keyboardBindings, []);
    eq(MF.normalizeSettings(null).keyboardBindings, []);
  });

  document.getElementById('summary').innerHTML = `<b class="${results.fail ? 'f' : 'p'}">${results.pass} passed, ${results.fail} failed</b>`;
  document.getElementById('out').textContent = lines.join('\n');
  window.__results = results;
})();
