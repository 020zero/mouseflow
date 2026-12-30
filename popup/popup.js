/* MouseFlow — toolbar popup. */
(async function () {
  'use strict';
  const MF = globalThis.MF;
  const $ = s => document.querySelector(s);
  const { settings } = await chrome.storage.local.get('settings');
  let S = MF.normalizeSettings(settings);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = '';
  try { const u = new URL(tab.url); if (/^(https?|file):$/.test(u.protocol)) host = u.hostname; } catch (_) {}

  const dark = S.theme === 'dark' || (S.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  $('#logo').innerHTML = MF.icon('mouse', 16);
  $('#gear').innerHTML = MF.icon('settings', 14);

  function status(text) {
    $('#status').textContent = text;
    clearTimeout(status.t);
    status.t = setTimeout(() => { $('#status').textContent = ''; }, 1600);
  }

  async function save(patch) {
    S = MF.normalizeSettings(Object.assign({}, S, patch));
    await chrome.storage.local.set({ settings: S });
    render();
  }

  function render() {
    $('#enabled').checked = S.enabled;
    const excluded = host && MF.hostMatches(host, S.excludedSites);
    if (!host) {
      $('#host').textContent = 'This page';
      $('#siteState').textContent = 'Browser pages cannot be controlled by extensions';
      $('#siteOn').checked = false; $('#siteOn').disabled = true;
    } else {
      $('#host').textContent = host;
      $('#siteState').textContent = !S.enabled ? 'MouseFlow is turned off' : excluded ? 'Excluded — MouseFlow is inactive here' : 'Active on this site';
      $('#siteOn').checked = !excluded; $('#siteOn').disabled = !S.enabled;
    }
  }

  $('#enabled').addEventListener('change', e => save({ enabled: e.target.checked }));
  $('#siteOn').addEventListener('change', e => {
    const base = host.replace(/^www\./, '');
    const list = S.excludedSites.filter(p => !MF.hostMatches(host, [p]));
    save({ excludedSites: e.target.checked ? list : [...list, base] });
    status(e.target.checked ? 'Reload the page if it was open' : 'Excluded');
  });
  $('#openSettings').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });

  $('#openShortcuts').addEventListener('click', async e => {
    e.preventDefault();
    await chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#shortcuts') });
    window.close();
  });

  const ACTIONS = [
    ['copyPageUrl', async () => { await navigator.clipboard.writeText(tab.url); record(tab.url); return 'Page URL copied'; }],
    ['reopenTab', () => tabAction('reopenTab')],
    ['duplicateTab', () => tabAction('duplicateTab')],
    ['reload', () => tabAction('reload')],
    ['closeOtherTabs', async () => {
      if (!confirm('Close all other tabs in this window? Pinned tabs are kept.')) return '';
      return tabAction('closeOtherTabs');
    }],
    ['zoomReset', () => tabAction('zoomReset')]
  ];
  async function tabAction(action) {
    const r = await chrome.runtime.sendMessage({ type: 'tab', action, tabId: tab.id });
    return r && r.ok ? (MF.ACTIONS[action].label + (r.detail ? ' · ' + r.detail : '')) : (r && r.error) || 'Failed';
  }
  function record(text) { chrome.runtime.sendMessage({ type: 'history:add', item: { text, source: host } }); }

  const grid = $('#actions');
  for (const [id, fn] of ACTIONS) {
    const b = document.createElement('button');
    b.innerHTML = MF.icon(MF.ACTIONS[id].icon, 14);
    b.append(MF.ACTIONS[id].label);
    if (id === 'copyPageUrl' && !tab.url) b.disabled = true;
    b.addEventListener('click', async () => { const msg = await fn(); if (msg) status(msg); });
    grid.append(b);
  }

  const r = await chrome.runtime.sendMessage({ type: 'history:get' });
  const list = $('#recent');
  const items = r && r.ok ? r.history.slice(0, 8) : [];
  if (!items.length) list.innerHTML = '<li class="empty">Nothing copied yet</li>';
  for (const it of items) {
    const li = document.createElement('li');
    li.textContent = (it.pinned ? '• ' : '') + it.text.replace(/\s+/g, ' ').slice(0, 120);
    li.title = it.text.slice(0, 500);
    li.addEventListener('click', async () => { await navigator.clipboard.writeText(it.text); record(it.text); status('Copied'); });
    list.append(li);
  }
  render();
})();
