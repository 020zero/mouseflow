/* MouseFlow — offscreen clipboard bridge (reason: CLIPBOARD).
 * Only used when the page itself cannot read or write the clipboard. */
'use strict';
const sink = document.getElementById('sink');

function read() {
  let text = '', html = '';
  const onPaste = e => {
    e.preventDefault();
    text = e.clipboardData.getData('text/plain');
    html = e.clipboardData.getData('text/html');
  };
  document.addEventListener('paste', onPaste, { capture: true, once: true });
  sink.focus();
  const ok = document.execCommand('paste');
  document.removeEventListener('paste', onPaste, { capture: true });
  sink.textContent = '';
  return ok ? { ok: true, text, html } : { ok: false, error: 'Clipboard read blocked' };
}

function write(text, html) {
  const onCopy = e => {
    e.preventDefault();
    e.clipboardData.setData('text/plain', text || '');
    if (html) e.clipboardData.setData('text/html', html);
  };
  document.addEventListener('copy', onCopy, { capture: true, once: true });
  sink.textContent = text || ' ';
  sink.focus();
  const ok = document.execCommand('copy');
  document.removeEventListener('copy', onCopy, { capture: true });
  sink.textContent = '';
  return ok ? { ok: true } : { ok: false, error: 'Clipboard write blocked' };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return false;
  try {
    sendResponse(msg.op === 'read' ? read() : write(msg.text, msg.html));
  } catch (e) {
    sendResponse({ ok: false, error: String(e && e.message || e) });
  }
  return false;
});
