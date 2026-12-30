/* MouseFlow — settings page. */
(function () {
  'use strict';
  const MF = globalThis.MF;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  let S = MF.normalizeSettings(null);
  let history = [], snippets = [];
  let zone = 'right';
  let editingSnippet = null;
  let recordingKey = -1;
  let pendingKeyAction = null;

  const LANGS = [['en', 'English'], ['ar', 'Arabic'], ['zh-CN', 'Chinese (Simplified)'], ['zh-TW', 'Chinese (Traditional)'],
    ['nl', 'Dutch'], ['fr', 'French'], ['de', 'German'], ['hi', 'Hindi'], ['id', 'Indonesian'], ['it', 'Italian'],
    ['ja', 'Japanese'], ['ko', 'Korean'], ['pl', 'Polish'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['es', 'Spanish'],
    ['sv', 'Swedish'], ['th', 'Thai'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['vi', 'Vietnamese']];

  /* ---------- helpers ---------- */

  function flash(text) {
    const f = $('#flash');
    f.textContent = text;
    f.classList.add('show');
    clearTimeout(flash.t);
    flash.t = setTimeout(() => f.classList.remove('show'), 1400);
  }

  async function save(patch) {
    S = MF.normalizeSettings(Object.assign({}, S, patch));
    $('#saveState').textContent = 'Saving...';
    try {
      await chrome.storage.local.set({ settings: S });
      $('#saveState').textContent = 'All changes saved';
      render();
    } catch (err) {
      $('#saveState').textContent = 'Could not save';
      flash('Could not save settings. Try again.');
      throw err;
    }
  }

  const send = msg => chrome.runtime.sendMessage(msg);
  const label = a => (MF.ACTIONS[a] || MF.ACTIONS.none).label;
  const esc = MF.escapeHtml;

  function applyTheme() {
    const dark = S.theme === 'dark' || (S.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  }

  /* ---------- generic bindings ---------- */

  function bindControls() {
    for (const sel of $$('select[data-binding]')) {
      sel.addEventListener('change', () => {
        save({ bindings: Object.assign({}, S.bindings, { [sel.dataset.binding]: sel.value }) })
          .then(() => flash('Mouse shortcut saved'));
      });
    }
    $('#pasteBinding').addEventListener('change', e => {
      const bindings = Object.assign({}, S.bindings);
      // Moving Paste clears its previous mouse assignment; gestures are separate.
      for (const id of Object.keys(bindings)) if (bindings[id] === 'paste') bindings[id] = 'none';
      if (e.target.value !== 'none') bindings[e.target.value] = 'paste';
      save({ bindings }).then(() => flash('Paste shortcut saved'));
    });
    $('#bindFilter').addEventListener('input', e => {
      filterBindings();
    });
    $('#bindReset').addEventListener('click', () => save({ bindings: Object.assign({}, MF.DEFAULT_BINDINGS) }).then(() => flash('Shortcuts restored')));
    for (const el of $$('[data-key]')) {
      const key = el.dataset.key;
      const text = el.closest('.row')?.querySelector('.text');
      if (text) el.setAttribute('aria-label', text.firstChild.textContent.trim());
      const handler = () => {
        let v;
        if (el.type === 'checkbox') v = el.checked;
        else if (el.type === 'range' || el.type === 'number') v = Number(el.value);
        else v = el.value;
        save({ [key]: v });
      };
      el.addEventListener(el.type === 'range' ? 'change' : 'change', handler);
      if (el.type === 'range') el.addEventListener('input', () => {
        const out = $(`[data-val="${key}"]`);
        if (out) out.textContent = el.value + (out.dataset.unit || '');
      });
    }
  }

  function renderControls() {
    for (const el of $$('[data-key]')) {
      const v = S[el.dataset.key];
      if (el.type === 'checkbox') el.checked = !!v;
      else if (document.activeElement !== el) el.value = v;
    }
    for (const out of $$('[data-val]')) out.textContent = S[out.dataset.val] + (out.dataset.unit || '');
    // Dependent controls
    $('[data-key="autoCopyInEditable"]').disabled = !S.autoCopy;
    $('[data-key="gestureTrail"]').disabled = !S.gestures;
    $('[data-key="gestureThreshold"]').disabled = !S.gestures;
    $('[data-key="middleHoldMs"]').disabled = S.bindings.middleHold === 'none' && !S.linkLongPress;
    for (const sel of $$('select[data-binding]')) sel.value = S.bindings[sel.dataset.binding];
    for (const row of $$('.bindRow')) {
      row.classList.toggle('changed', S.bindings[row.dataset.binding] !== MF.DEFAULT_BINDINGS[row.dataset.binding]);
    }
    const pasteInputs = MF.BINDINGS.filter(b => S.bindings[b.id] === 'paste');
    $('#pasteBinding').value = pasteInputs.length === 1 ? pasteInputs[0].id : pasteInputs.length ? 'custom' : 'none';
    $('#pasteSummary').textContent = pasteInputs.length
      ? 'Paste: ' + pasteInputs.map(b => b.group + ' - ' + b.label).join(', ')
      : 'Paste is not assigned to a mouse input.';
    filterBindings();
    $('[data-key="radialHoldMs"]').disabled = !S.radial;
    $$('.compass select').forEach(s => { s.disabled = !S.gestures; });
  }

  function fillSelects() {
    $('#langSelect').innerHTML = LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join('');
    $('#expirySelect').innerHTML = Object.entries(MF.EXPIRY).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
    renderBindings();
  }

  /* ---------- shortcuts ---------- */

  function filterBindings() {
    const q = $('#bindFilter').value.trim().toLowerCase();
    let count = 0;
    for (const row of $$('.bindRow')) {
      const action = label(S.bindings[row.dataset.binding]).toLowerCase();
      const match = !q || (row.dataset.search + ' ' + action).includes(q);
      row.classList.toggle('hide', !match);
      if (match) count++;
    }
    for (const group of $$('.bindGroup')) group.hidden = !$('.bindRow:not(.hide)', group);
    $('#bindEmpty').hidden = count > 0;
    $('#bindingCount').textContent = MF.BINDINGS.filter(b => S.bindings[b.id] !== 'none').length + ' active';
  }

  function renderBindings() {
    const opts = MF.ASSIGNABLE.map(a => `<option value="${a}">${esc(a === 'none' ? 'Nothing' : label(a))}</option>`).join('');
    $('#pasteBinding').innerHTML = '<option value="custom" disabled>Multiple inputs (edit below)</option><option value="none">No mouse shortcut</option>' +
      MF.BINDINGS.map(b => `<option value="${b.id}">${esc(b.group + ' - ' + b.label)}</option>`).join('');
    const groups = [];
    for (const b of MF.BINDINGS) {
      let g = groups.find(x => x.name === b.group);
      if (!g) { g = { name: b.group, items: [] }; groups.push(g); }
      g.items.push(b);
    }
    $('#bindings').innerHTML = groups.map(g => `<div class="bindGroup"><h3>${esc(g.name)}</h3><div class="group">` +
      g.items.map(b => `<div class="bindRow" data-binding="${b.id}" data-search="${esc((b.label + ' ' + g.name).toLowerCase())}">
        <div class="text">${esc(b.label)}${b.hint ? `<small>${esc(b.hint)}</small>` : ''}</div>
        <select data-binding="${b.id}" aria-label="${esc(g.name + ': ' + b.label)}">${opts}</select>
      </div>`).join('') + `</div></div>`).join('');
  }

  /* ---------- keyboard shortcuts ---------- */

  function renderKeys() {
    if (MF.app) MF.app.recordingShortcut = recordingKey >= 0;
    const focused = document.activeElement;
    const focusIndex = focused?.closest('.keyRow')?.dataset.index;
    const focusClass = focused?.className;
    const opts = MF.ASSIGNABLE.filter(a => a !== 'none').map(a => `<option value="${a}">${esc(label(a))}</option>`).join('');
    const rows = S.keyboardBindings.map(b => ({ action: b.action, binding: b }));
    if (pendingKeyAction) rows.push({ action: pendingKeyAction, binding: null });
    $('#keyEmpty').hidden = rows.length > 0;
    $('#addKey').disabled = !!pendingKeyAction || rows.length >= 50;
    $('#keyBindings').innerHTML = rows.map((row, i) => `<div class="keyRow" data-index="${i}">
      <select class="keyAction" aria-label="Keyboard shortcut action ${i + 1}">${opts}</select>
      <button class="keyRecord ${recordingKey === i ? 'recording' : ''}" aria-label="Record keyboard shortcut ${i + 1}">${recordingKey === i ? 'Press keys... (Esc to cancel)' : esc(MF.keyboardLabel(row.binding))}</button>
      <button class="keyDelete plain danger" aria-label="Remove keyboard shortcut ${i + 1}">Remove</button></div>`).join('');
    rows.forEach((row, i) => $(`.keyRow[data-index="${i}"] select`).value = row.action);
    if (focusIndex != null && typeof focusClass === 'string') {
      const row = $(`.keyRow[data-index="${focusIndex}"]`);
      if (row) Array.from(row.children).find(el => el.className === focusClass)?.focus({ preventScroll: true });
    }
  }

  function wireKeys() {
    $('#addKey').addEventListener('click', () => {
      pendingKeyAction = 'history';
      recordingKey = S.keyboardBindings.length;
      $('#keyMessage').textContent = 'Press your combination now, or Esc to cancel.';
      renderKeys();
      $('.keyRecord.recording')?.focus();
    });
    $('#keyBindings').addEventListener('change', e => {
      if (!e.target.matches('.keyAction')) return;
      const i = +e.target.closest('.keyRow').dataset.index;
      if (i === S.keyboardBindings.length) pendingKeyAction = e.target.value;
      else save({ keyboardBindings: S.keyboardBindings.map((b, n) => n === i ? Object.assign({}, b, { action: e.target.value }) : b) });
    });
    $('#keyBindings').addEventListener('click', e => {
      const row = e.target.closest('.keyRow');
      if (!row) return;
      const i = +row.dataset.index;
      if (e.target.closest('.keyRecord')) {
        recordingKey = recordingKey === i ? -1 : i;
        $('#keyMessage').textContent = recordingKey < 0 ? 'Recording cancelled.' : 'Press your combination now, or Esc to cancel.';
        renderKeys();
        $(`.keyRow[data-index="${i}"] .keyRecord`)?.focus();
      }
      if (e.target.closest('.keyDelete')) {
        recordingKey = -1;
        if (i === S.keyboardBindings.length) { pendingKeyAction = null; renderKeys(); }
        else save({ keyboardBindings: S.keyboardBindings.filter((b, n) => n !== i) });
      }
    });
    window.addEventListener('keydown', e => {
      if (recordingKey < 0) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        recordingKey = -1;
        $('#keyMessage').textContent = 'Recording cancelled.';
        renderKeys();
        return;
      }
      if (e.repeat || e.isComposing || e.keyCode === 229 ||
          ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      const key = MF.keyboardShortcut(e);
      if (!key || (e.getModifierState && e.getModifierState('AltGraph'))) {
        $('#keyMessage').textContent = 'Use Ctrl or Meta with a key. This combination may be reserved; try Ctrl + Alt with a letter.';
        return;
      }
      if (S.keyboardBindings.some((b, i) => i !== recordingKey && MF.keyboardId(b) === MF.keyboardId(key))) {
        $('#keyMessage').textContent = 'That combination is already assigned. Choose another combination.';
        return;
      }
      const bindings = S.keyboardBindings.slice();
      const action = recordingKey === bindings.length ? pendingKeyAction : bindings[recordingKey].action;
      bindings[recordingKey] = Object.assign(key, { action });
      recordingKey = -1; pendingKeyAction = null;
      save({ keyboardBindings: bindings }).then(() => {
        $('#keyMessage').textContent = MF.keyboardLabel(key) + ' saved for ' + label(action) + '.';
        flash('Keyboard shortcut saved');
      });
    }, true);
    // Leaving the keyboard editor never leaves a global recorder running.
    document.addEventListener('focusin', e => {
      if (recordingKey >= 0 && !e.target.closest('#keyboard')) {
        recordingKey = -1; renderKeys();
        $('#keyMessage').textContent = 'Recording cancelled.';
      }
    });
  }

  /* ---------- mouse diagram ---------- */

  function wheelText(prefix) {
    const up = S.bindings[prefix + 'Up'], down = S.bindings[prefix + 'Down'];
    if (up === 'none' && down === 'none') return '<span class="off">Nothing</span>';
    const name = a => (a === 'none' ? 'Nothing' : esc(label(a)));
    return `Up: ${name(up)} · Down: ${name(down)}`;
  }
  const onoff = (v, text) => v ? text : `<span class="off">Off</span>`;

  const bound = id => S.bindings[id] === 'none' ? '<span class="off">Nothing</span>' : esc(label(S.bindings[id]));

  function renderZone() {
    $$('#mouseSvg .zone').forEach(z => z.classList.toggle('on', z.dataset.zone === zone));
    let title, rows;
    if (zone === 'left') {
      title = 'Left button';
      rows = [
        ['Drag over text / double-click', onoff(S.autoCopy || S.selectionToolbar,
          [S.autoCopy && 'Auto copy', S.selectionToolbar && 'selection toolbar'].filter(Boolean).join(' + ')), 'clipboard'],
        ['Double-click', bound('leftDouble'), 'shortcuts'],
        ['Hold + wheel', wheelText('leftWheel'), 'shortcuts'],
        ['Hold + right click', bound('leftHoldRightClick'), 'shortcuts'],
        ['Click', 'Browser default', null]
      ];
    } else if (zone === 'middle') {
      title = 'Middle button & wheel';
      rows = [
        ['Click in a text field', bound('middleClick'), 'shortcuts'],
        [`Hold ${S.middleHoldMs} ms in a text field`, bound('middleHold'), 'shortcuts'],
        [`Hold ${S.middleHoldMs} ms on a link`, onoff(S.linkLongPress, 'Copy link'), 'shortcuts'],
        ['Hold + wheel', wheelText('middleWheel'), 'shortcuts'],
        ['Click on a link / elsewhere', 'Browser default (new tab / autoscroll)', null],
        ['Wheel', 'Normal scrolling', null]
      ];
    } else {
      title = 'Right button';
      rows = [
        ['Click', 'Browser context menu', null],
        ['Drag in 8 directions', onoff(S.gestures, '<ul class="dirs">' + MF.DIRECTIONS.map(d => `<li>${MF.dirIcon(d, 14)}${esc(label(S.gestureMap[d]))}</li>`).join('') + '</ul>'), 'gestures'],
        [`Hold still ${S.radialHoldMs} ms`, onoff(S.radial, 'Quick wheel'), 'radial'],
        ['Hold + wheel', wheelText('rightWheel'), 'shortcuts'],
        ['Hold + left click', bound('rightHoldLeftClick'), 'shortcuts']
      ];
    }
    $('#zoneInfo').innerHTML = `<h3>${title}</h3><table>${rows.map(([a, b, link]) =>
      `<tr><td>${esc(a)}</td><td>${b}${link ? ` <a href="#${link}">Change</a>` : ''}</td></tr>`).join('')}</table>`;
  }

  /* ---------- gestures ---------- */

  function renderCompass() {
    const order = ['UL', 'U', 'UR', 'L', null, 'R', 'DL', 'D', 'DR'];
    const opts = MF.ASSIGNABLE.map(a => `<option value="${a}">${esc(label(a))}</option>`).join('');
    $('#compass').innerHTML = order.map(d => d
      ? `<div class="cell"><div class="d"><span class="arrow">${MF.dirIcon(d, 15)}</span>${MF.DIRECTION_LABELS[d]}</div>
         <select data-dir="${d}" aria-label="${MF.DIRECTION_LABELS[d]} gesture">${opts}</select></div>`
      : `<div class="cell center">Hold right button<br>and drag</div>`).join('');
    for (const sel of $$('#compass select')) {
      sel.addEventListener('change', () => save({ gestureMap: Object.assign({}, S.gestureMap, { [sel.dataset.dir]: sel.value }) }));
    }
  }
  function syncCompass() { for (const sel of $$('#compass select')) sel.value = S.gestureMap[sel.dataset.dir]; }

  function renderRadialTable() {
    const rows = [
      ['Text field with selection', ['copy', 'cut', 'paste', 'search', 'undo', 'redo', 'selectAll', 'history']],
      ['Text field', ['paste', 'pastePlain', 'undo', 'redo', 'selectAll', 'history']],
      ['Selected text', ['copy', 'search', 'translate', 'append', 'copyClean', 'upper', 'selectAll', 'history']],
      ['Link', ['copyLink', 'openLinkNewTab', 'copyLinkText', 'copyPageUrl', 'back', 'history']],
      ['Image', ['copyImageUrl', 'openImageNewTab', 'copyPageUrl', 'back', 'forward', 'history']],
      ['Page', ['back', 'forward', 'reload', 'copyPageUrl', 'reopenTab', 'duplicateTab', 'selectAll', 'history']]
    ];
    $('#radialCtx').innerHTML = rows.map(([w, a]) => `<tr><td>${w}</td><td>${a.map(label).map(esc).join(' · ')}</td></tr>`).join('');
  }

  /* ---------- history & snippets ---------- */

  async function loadHistory() {
    const r = await send({ type: 'history:get' });
    if (r && r.ok) { history = r.history; snippets = r.snippets || []; }
    renderHistory();
    renderSnippets();
  }

  function renderHistory() {
    const q = $('#histQ').value.trim().toLowerCase();
    const list = $('#histList');
    list.dataset.empty = q ? 'No matches' : 'Nothing copied yet';
    const items = [...history.filter(x => x.pinned), ...history.filter(x => !x.pinned)]
      .filter(x => !q || x.text.toLowerCase().includes(q));
    const now = Date.now();
    list.innerHTML = items.map(x => `<li data-id="${x.id}" class="${x.pinned ? 'pinned' : ''}">
      <span class="t">${esc(x.text.slice(0, 600))}</span>
      <span class="m">${esc(x.source || '')}<br>${MF.relativeTime(x.created, now)} · ${x.kind}</span>
      <span class="acts">
        <button class="copy" title="Copy" aria-label="Copy">${MF.icon('copy')}</button>
        <button class="pin" title="${x.pinned ? 'Unpin' : 'Pin'}" aria-label="${x.pinned ? 'Unpin' : 'Pin'}">${MF.icon(x.pinned ? 'pinned' : 'pin')}</button>
        <button class="del" title="Delete" aria-label="Delete">${MF.icon('trash')}</button>
      </span></li>`).join('');
  }

  async function historyOp(op, extra) {
    const r = await send(Object.assign({ type: 'history:op', op }, extra));
    if (r && r.ok) { history = r.history; renderHistory(); }
  }

  function renderSnippets() {
    const list = $('#snipList');
    list.dataset.empty = 'No snippets yet';
    list.innerHTML = snippets.map(s => `<li data-id="${s.id}">
      <span class="t">${s.title ? `<b>${esc(s.title)}</b><br>` : ''}${esc(s.text.slice(0, 600))}</span>
      <span class="acts">
        <button class="copy" title="Copy" aria-label="Copy">${MF.icon('copy')}</button>
        <button class="edit" title="Edit" aria-label="Edit">${MF.icon('text')}</button>
        <button class="del" title="Delete" aria-label="Delete">${MF.icon('trash')}</button>
      </span></li>`).join('');
  }

  async function saveSnippets() {
    await chrome.storage.local.set({ snippets });
    renderSnippets();
  }

  function resetSnippetForm() {
    editingSnippet = null;
    $('#snipTitle').value = '';
    $('#snipText').value = '';
    $('#snipSave').textContent = 'Add snippet';
    $('#snipCancel').hidden = true;
  }

  /* ---------- sites ---------- */

  function renderSites() {
    const list = $('#siteList');
    list.dataset.empty = 'No excluded websites';
    list.innerHTML = S.excludedSites.map(s => `<li><span class="t">${esc(s)}</span>
      <span class="acts"><button class="del" data-site="${esc(s)}" title="Remove" aria-label="Remove ${esc(s)}">${MF.icon('trash')}</button></span></li>`).join('');
  }

  /* ---------- render ---------- */

  function render() {
    applyTheme();
    renderControls();
    renderKeys();
    syncCompass();
    renderZone();
    renderSites();
  }

  /* ---------- events ---------- */

  function wire() {
    bindControls();
    wireKeys();

    $$('#mouseSvg .zone').forEach(z => {
      const pick = () => { zone = z.dataset.zone; renderZone(); };
      z.addEventListener('click', pick);
      z.addEventListener('mouseenter', pick);
      z.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });

    $('#resetGestures').addEventListener('click', () => save({ gestureMap: Object.assign({}, MF.DEFAULTS.gestureMap) }).then(() => flash('Default gestures restored')));

    $('#histQ').addEventListener('input', renderHistory);
    $('#histList').addEventListener('click', async e => {
      const b = e.target.closest('button'); const li = e.target.closest('li');
      if (!b || !li) return;
      const item = history.find(x => x.id === li.dataset.id);
      if (!item) return;
      if (b.classList.contains('copy')) { await navigator.clipboard.writeText(item.text); flash('Copied'); }
      if (b.classList.contains('pin')) historyOp('pin', { id: item.id });
      if (b.classList.contains('del')) historyOp('delete', { id: item.id });
    });
    $('#clearUnpinned').addEventListener('click', () => historyOp('clear', { keepPinned: true }).then(() => flash('Unpinned entries deleted')));
    $('#clearAll').addEventListener('click', () => {
      if (confirm('Delete the entire clipboard history, including pinned entries? This cannot be undone.')) historyOp('clear', {}).then(() => flash('History deleted'));
    });

    $('#snipForm').addEventListener('submit', async e => {
      e.preventDefault();
      const text = $('#snipText').value;
      if (!text.trim()) return;
      const title = $('#snipTitle').value.trim();
      if (editingSnippet) snippets = snippets.map(s => s.id === editingSnippet ? Object.assign({}, s, { title, text }) : s);
      else snippets = [{ id: MF.makeId(), title, text, created: Date.now() }, ...snippets];
      await saveSnippets();
      flash(editingSnippet ? 'Snippet updated' : 'Snippet added');
      resetSnippetForm();
    });
    $('#snipCancel').addEventListener('click', resetSnippetForm);
    $('#snipList').addEventListener('click', async e => {
      const b = e.target.closest('button'); const li = e.target.closest('li');
      if (!b || !li) return;
      const s = snippets.find(x => x.id === li.dataset.id);
      if (!s) return;
      if (b.classList.contains('copy')) { await navigator.clipboard.writeText(s.text); flash('Copied'); }
      if (b.classList.contains('edit')) {
        editingSnippet = s.id;
        $('#snipTitle').value = s.title || '';
        $('#snipText').value = s.text;
        $('#snipSave').textContent = 'Save snippet';
        $('#snipCancel').hidden = false;
        $('#snipText').focus();
      }
      if (b.classList.contains('del')) { snippets = snippets.filter(x => x.id !== s.id); await saveSnippets(); flash('Snippet deleted'); }
    });

    $('#siteForm').addEventListener('submit', e => {
      e.preventDefault();
      const v = MF.normalizeSitePattern($('#siteInput').value);
      if (!v || !/^[a-z0-9.-]+$/.test(v)) { flash('Enter a domain such as example.com'); return; }
      if (!S.excludedSites.includes(v)) save({ excludedSites: [...S.excludedSites, v] });
      $('#siteInput').value = '';
    });
    $('#siteList').addEventListener('click', e => {
      const b = e.target.closest('button[data-site]');
      if (b) save({ excludedSites: S.excludedSites.filter(s => s !== b.dataset.site) });
    });

    $('#exportBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ mouseflow: 1, settings: S, snippets }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'mouseflow-settings.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $('#importBtn').addEventListener('click', () => $('#importFile').click());
    $('#importFile').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || data.mouseflow !== 1) throw new Error('Not a MouseFlow file');
        await save(MF.normalizeSettings(data.settings));
        if (Array.isArray(data.snippets)) {
          snippets = data.snippets.filter(s => s && typeof s.text === 'string')
            .map(s => ({ id: String(s.id || MF.makeId()), title: String(s.title || ''), text: s.text, created: +s.created || Date.now() }));
          await saveSnippets();
        }
        flash('Settings imported');
      } catch (err) {
        flash('Import failed: ' + err.message);
      }
      e.target.value = '';
    });
    $('#resetAll').addEventListener('click', () => {
      if (confirm('Restore all settings to their defaults? History and snippets are kept.')) save(MF.normalizeSettings(null)).then(() => flash('Settings reset'));
    });
    $('#wipeAll').addEventListener('click', async () => {
      if (!confirm('Delete all MouseFlow data — settings, clipboard history and snippets? This cannot be undone.')) return;
      await chrome.storage.local.clear();
      S = MF.normalizeSettings(null);
      await chrome.storage.local.set({ settings: S });
      history = []; snippets = [];
      render(); renderHistory(); renderSnippets();
      flash('All data deleted');
    });

    // Sidebar: highlight the section in view.
    const links = $$('.side a');
    const io = new IntersectionObserver(entries => {
      for (const en of entries) {
        if (en.isIntersecting) links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id));
      }
    }, { rootMargin: '-10% 0px -80% 0px' });
    $$('main section').forEach(s => io.observe(s));

    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch.settings && ch.settings.newValue) { S = MF.normalizeSettings(ch.settings.newValue); if (recordingKey > S.keyboardBindings.length) recordingKey = -1; render(); }
      if (ch.history) { history = ch.history.newValue || []; renderHistory(); }
      if (ch.snippets) { snippets = ch.snippets.newValue || []; renderSnippets(); }
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  }

  async function init() {
    $('#brandIcon').innerHTML = MF.icon('mouse', 18);
    const { settings } = await chrome.storage.local.get('settings');
    S = MF.normalizeSettings(settings);
    fillSelects();
    renderCompass();
    renderRadialTable();
    renderBindings();
    wire();
    render();
    loadHistory();
  }

  init();
})();
