/* MouseFlow — service worker. Event-driven only: no timers or polling besides
 * one hourly alarm that removes expired clipboard history. */
import '../lib/defaults.js';
import '../lib/core.js';

const MF = globalThis.MF;
const CONTENT_FILES = ['lib/defaults.js', 'lib/core.js', 'ui/icons.js',
  'content/base.js', 'content/clipboard.js', 'content/actions.js', 'content/mouse.js', 'content/main.js'];

/* ---------- Storage helpers (single writer, serialised) ---------- */

let queue = Promise.resolve();
function serial(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return MF.normalizeSettings(settings);
}

async function readHistory() {
  const { history = [] } = await chrome.storage.local.get('history');
  return Array.isArray(history) ? history : [];
}

function expiryMs(settings) {
  return (MF.EXPIRY[settings.historyExpiry] || MF.EXPIRY.never).ms;
}

function pruneHistory() {
  return serial(async () => {
    const s = await getSettings();
    const list = await readHistory();
    let next = MF.historyPrune(list, expiryMs(s));
    let unpinned = 0;
    next = next.filter(x => x.pinned || ++unpinned <= s.historyLimit);
    if (next.length !== list.length) await chrome.storage.local.set({ history: next });
    return next;
  });
}

function historyAdd(item) {
  return serial(async () => {
    const s = await getSettings();
    const list = MF.historyPrune(await readHistory(), expiryMs(s));
    const next = MF.historyAdd(list, item, s.historyLimit);
    await chrome.storage.local.set({ history: next });
    return next[0] || null;
  });
}

function historyOp(msg) {
  return serial(async () => {
    let list = await readHistory();
    switch (msg.op) {
      case 'pin':
        list = list.map(x => x.id === msg.id ? { ...x, pinned: !x.pinned } : x);
        break;
      case 'delete':
        list = list.filter(x => x.id !== msg.id);
        break;
      case 'clear':
        list = msg.keepPinned ? list.filter(x => x.pinned) : [];
        break;
      case 'appendTop': {
        // Replace the newest entry with the combined text (append flow).
        const top = list[0];
        if (top && !top.pinned) list = list.slice(1);
        const s = await getSettings();
        list = MF.historyAdd(list, { text: msg.text, source: msg.source }, s.historyLimit);
        break;
      }
      default:
        throw new Error('Unknown history op');
    }
    await chrome.storage.local.set({ history: list });
    return list;
  });
}

/* ---------- Offscreen clipboard fallback ---------- */

let offscreenReady = null;
let offscreenTimer = null;

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument?.()) return;
  if (!offscreenReady) {
    offscreenReady = chrome.offscreen.createDocument({
      url: 'offscreen/offscreen.html',
      reasons: ['CLIPBOARD'],
      justification: 'Read or write the clipboard when the page cannot.'
    }).finally(() => { offscreenReady = null; });
  }
  await offscreenReady;
}

async function offscreenClipboard(payload) {
  await ensureOffscreen();
  clearTimeout(offscreenTimer);
  // Close the document again when it has been idle, to free memory.
  offscreenTimer = setTimeout(() => chrome.offscreen.closeDocument().catch(() => {}), 30000);
  return chrome.runtime.sendMessage({ target: 'offscreen', ...payload });
}

/* ---------- Tabs ---------- */

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

async function stepZoom(tabId, dir) {
  const z = await chrome.tabs.getZoom(tabId);
  let next;
  if (dir === 0) next = 1;
  else if (dir > 0) next = ZOOM_STEPS.find(v => v > z + 0.001) || ZOOM_STEPS[ZOOM_STEPS.length - 1];
  else next = [...ZOOM_STEPS].reverse().find(v => v < z - 0.001) || ZOOM_STEPS[0];
  await chrome.tabs.setZoom(tabId, next);
  return Math.round(next * 100) + '%';
}

async function switchTab(tab, delta) {
  const tabs = await chrome.tabs.query({ windowId: tab.windowId });
  if (tabs.length < 2) return { ok: false, error: 'No other tab' };
  tabs.sort((a, b) => a.index - b.index);
  const i = tabs.findIndex(t => t.id === tab.id);
  const target = tabs[(i + delta + tabs.length) % tabs.length];
  await chrome.tabs.update(target.id, { active: true });
  // The right button is probably still held: the release will happen in the
  // newly active tab, so ask its content script to swallow that context menu.
  chrome.tabs.sendMessage(target.id, { type: 'suppressContextMenu' }).catch(() => {});
  return { ok: true };
}

async function tabAction(action, tab, msg) {
  const id = tab.id;
  switch (action) {
    case 'back':
      try { await chrome.tabs.goBack(id); return { ok: true }; }
      catch { return { ok: false, error: 'No previous page' }; }
    case 'forward':
      try { await chrome.tabs.goForward(id); return { ok: true }; }
      catch { return { ok: false, error: 'No next page' }; }
    case 'reload':
      await chrome.tabs.reload(id); return { ok: true };
    case 'newTab':
      await chrome.tabs.create({ windowId: tab.windowId }); return { ok: true };
    case 'closeTab':
      await chrome.tabs.remove(id); return { ok: true };
    case 'prevTab':
      return switchTab(tab, -1);
    case 'nextTab':
      return switchTab(tab, 1);
    case 'reopenTab':
      try {
        const s = await chrome.sessions.restore();
        return s ? { ok: true } : { ok: false, error: 'Nothing to reopen' };
      } catch { return { ok: false, error: 'Nothing to reopen' }; }
    case 'duplicateTab':
      await chrome.tabs.duplicate(id); return { ok: true };
    case 'closeOtherTabs': {
      const tabs = await chrome.tabs.query({ windowId: tab.windowId });
      const ids = tabs.filter(t => t.id !== id && !t.pinned).map(t => t.id);
      if (ids.length) await chrome.tabs.remove(ids);
      return { ok: true, detail: ids.length + ' closed' };
    }
    case 'zoomIn':    return { ok: true, detail: await stepZoom(id, 1) };
    case 'zoomOut':   return { ok: true, detail: await stepZoom(id, -1) };
    case 'zoomReset': return { ok: true, detail: await stepZoom(id, 0) };
    case 'pageUrl':
      return tab.url ? { ok: true, url: tab.url } : { ok: false, error: 'URL unavailable' };
    case 'openUrl': {
      const url = String(msg.url || '');
      if (!/^(https?|ftp|file):/i.test(url)) return { ok: false, error: 'Unsupported link' };
      await chrome.tabs.create({ url, index: tab.index + 1, openerTabId: id, active: !msg.background, windowId: tab.windowId });
      return { ok: true };
    }
    case 'search': {
      const text = String(msg.text || '').slice(0, 2000);
      if (!text.trim()) return { ok: false, error: 'Nothing selected' };
      await chrome.search.query({ text, disposition: 'NEW_TAB' });
      return { ok: true };
    }
    case 'translate': {
      const text = String(msg.text || '').slice(0, 5000);
      if (!text.trim()) return { ok: false, error: 'Nothing selected' };
      const s = await getSettings();
      const url = 'https://translate.google.com/?sl=auto&tl=' + encodeURIComponent(s.translateTo) +
        '&op=translate&text=' + encodeURIComponent(text);
      await chrome.tabs.create({ url, index: tab.index + 1, openerTabId: id, windowId: tab.windowId });
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown action' };
  }
}

/* ---------- Messaging ---------- */

async function handle(msg, sender) {
  switch (msg.type) {
    case 'tab': {
      let tab = sender.tab;
      if (!tab && msg.tabId) tab = await chrome.tabs.get(msg.tabId);
      if (!tab) return { ok: false, error: 'No tab' };
      return tabAction(msg.action, tab, msg);
    }
    case 'history:add': {
      const s = await getSettings();
      if (!s.captureCopies && !msg.force) return { ok: true, skipped: true };
      const entry = await historyAdd(msg.item || {});
      return { ok: true, entry };
    }
    case 'history:get': {
      const history = await pruneHistory();
      const { snippets = [] } = await chrome.storage.local.get('snippets');
      return { ok: true, history, snippets };
    }
    case 'history:op':
      return { ok: true, history: await historyOp(msg) };
    case 'openOptions':
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    case 'clip:read':
      return offscreenClipboard({ op: 'read' });
    case 'clip:write':
      return offscreenClipboard({ op: 'write', text: msg.text, html: msg.html });
    default:
      return undefined;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target === 'offscreen') return false;
  const p = handle(msg, sender);
  if (!p) return false;
  p.then(r => { if (r !== undefined) sendResponse(r); },
         e => sendResponse({ ok: false, error: String(e && e.message || e) }));
  return true;
});

/* ---------- Lifecycle ---------- */

async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*', 'file:///*'] });
  for (const tab of tabs) {
    if (tab.discarded) continue;
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: CONTENT_FILES })
      .catch(() => {});  // restricted pages, closed tabs
  }
}

chrome.runtime.onInstalled.addListener(async details => {
  const { settings } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: MF.settingsForInstall(settings, details) });
  chrome.alarms.create('prune', { periodInMinutes: 60 });
  await injectIntoOpenTabs();
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('prune', { periodInMinutes: 60 });
  pruneHistory();
});

chrome.alarms.onAlarm.addListener(a => { if (a.name === 'prune') pruneHistory(); });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) pruneHistory();
});
