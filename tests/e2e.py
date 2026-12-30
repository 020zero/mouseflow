"""MouseFlow end-to-end tests.

Loads the unpacked extension into a fresh, headless Chrome (or Edge) profile
via the DevTools protocol and drives it with *trusted* mouse input
(Input.dispatchMouseEvent), the same path real hardware events take inside
the renderer.

    python tests/e2e.py                 # Chrome, headless
    python tests/e2e.py --headed        # watch it run
    python tests/e2e.py --browser edge

Needs only the Python standard library and Chrome/Edge 126+.
"""
import io, argparse, functools, http.server, json, os, shutil, socket, socketserver, subprocess, sys, tempfile, threading, time, traceback
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from cdp import CDP

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
FIXTURES = os.path.join(ROOT, 'tests', 'fixtures')
BROWSERS = {
    'chrome': [r'C:\Program Files\Google\Chrome\Application\chrome.exe',
               '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'],
    'edge': [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
             '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'],
}
def free_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


DEBUG_PORT = free_port()
HTTP_PORT = free_port()
BASE = f'http://127.0.0.1:{HTTP_PORT}'

BUTTON_MASK = {'left': 1, 'right': 2, 'middle': 4, 'none': 0}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = functools.partial(Quiet, directory=FIXTURES)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', HTTP_PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


class Harness:
    def __init__(self, browser, headed):
        exe = next((p for p in BROWSERS[browser] if os.path.exists(p)), None)
        if not exe:
            sys.exit(f'{browser} not found')
        self.profile = tempfile.mkdtemp(prefix='mf-e2e-')
        args = [exe, f'--remote-debugging-port={DEBUG_PORT}', '--enable-unsafe-extension-debugging',
                f'--user-data-dir={self.profile}', '--no-first-run', '--no-default-browser-check',
                '--window-size=1280,900', '--disable-features=Translate', 'about:blank']
        if not headed:
            args.insert(1, '--headless=new')
        self.proc = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                urllib.request.urlopen(f'http://127.0.0.1:{DEBUG_PORT}/json/version')
                break
            except Exception:
                time.sleep(0.1)
        self.cdp = CDP(DEBUG_PORT)
        self.ext_id = self.cdp.call('Extensions.loadUnpacked', {'path': ROOT})['id']
        self.cdp.call('Target.setDiscoverTargets', {'discover': True})
        self.sw = self._attach_sw()
        self.contexts = {}

    def close(self):
        try:
            self.cdp.call('Browser.close', timeout=3)
        except Exception:
            pass
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            self.proc.kill(); self.proc.wait(5)
        except Exception:
            pass
        time.sleep(0.5)
        shutil.rmtree(self.profile, ignore_errors=True)

    # ---------- targets ----------

    def targets(self):
        return self.cdp.call('Target.getTargets')['targetInfos']

    def _attach_sw(self):
        for _ in range(100):
            for t in self.targets():
                if t['type'] == 'service_worker' and self.ext_id in t['url']:
                    return self.cdp.call('Target.attachToTarget', {'targetId': t['targetId'], 'flatten': True})['sessionId']
            time.sleep(0.1)
        raise RuntimeError('service worker not found')

    def sw_eval(self, expr):
        r = self.cdp.call('Runtime.evaluate', {'expression': expr, 'awaitPromise': True, 'returnByValue': True}, self.sw)
        if 'exceptionDetails' in r:
            raise RuntimeError(r['exceptionDetails'].get('exception', {}).get('description', r['exceptionDetails']))
        return r['result'].get('value')

    window = None

    def open(self, url):
        tid = self.cdp.call('Target.createTarget', {'url': 'about:blank'})['targetId']
        return Page(self, tid, url)

    def set_settings(self, patch):
        self.sw_eval(f"""(async () => {{
            const {{ settings }} = await chrome.storage.local.get('settings');
            await chrome.storage.local.set({{ settings: MF.normalizeSettings(Object.assign({{}}, settings, {json.dumps(patch)})) }});
        }})()""")
        time.sleep(0.15)

    def reset_settings(self):
        self.sw_eval("chrome.storage.local.set({ settings: MF.normalizeSettings(null) })")
        time.sleep(0.15)

    def history(self):
        return self.sw_eval("chrome.storage.local.get('history').then(r => r.history || [])")

    def page_tab(self, page):
        """chrome.tabs Tab for a Page (matched through its unique marker)."""
        return self.sw_eval(f"chrome.tabs.query({{}}).then(ts => ts.find(t => t.url === {json.dumps(page.eval('location.href'))}))")

    def active_tab_url(self, page=None):
        win = self.window
        return self.sw_eval(f"chrome.tabs.query({{active: true, windowId: {win}}}).then(t => t[0] && t[0].url)")

    def open_tab(self, url):
        """Open a tab in the test window via chrome.tabs and attach to it."""
        before = {t['targetId'] for t in self.targets()}
        self.sw_eval(f"chrome.tabs.create({{windowId: {self.window}, url: {json.dumps(url)}, active: false}})")
        for _ in range(50):
            new = [t for t in self.targets() if t['type'] == 'page' and t['targetId'] not in before]
            if new:
                p = Page(self, new[0]['targetId'], None)
                p.wait_load()
                return p
            time.sleep(0.1)
        raise RuntimeError('tab not created')


class Page:
    def __init__(self, h, target_id, url):
        self.h, self.cdp, self.tid = h, h.cdp, target_id
        self.s = self.cdp.call('Target.attachToTarget', {'targetId': target_id, 'flatten': True})['sessionId']
        self.ev_index = len(self.cdp.events)
        for m in ('Page.enable', 'Runtime.enable'):
            self.cdp.call(m, {}, self.s)
        self.cdp.call('Emulation.setFocusEmulationEnabled', {'enabled': True}, self.s)
        self.iso = None
        self.frame = self.cdp.call('Page.getFrameTree', {}, self.s)['frameTree']['frame']['id']
        if url:
            self.goto(url)

    def activate(self):
        self.cdp.call('Target.activateTarget', {'targetId': self.tid})
        time.sleep(0.2)

    def _scan(self):
        evs = self.cdp.events
        for m in evs[self.ev_index:]:
            if m.get('sessionId') != self.s:
                continue
            meth = m.get('method')
            if meth == 'Runtime.executionContextCreated':
                c = m['params']['context']
                aux = c.get('auxData', {})
                if c.get('name') == 'MouseFlow' and aux.get('frameId') == self.frame:
                    self.iso = c['id']
            elif meth == 'Runtime.executionContextsCleared':
                self.iso = None
            elif meth == 'Runtime.executionContextDestroyed':
                if m['params'].get('executionContextId') == self.iso:
                    self.iso = None
        self.ev_index = len(evs)

    def goto(self, url):
        self.iso = None
        mark = len(self.cdp.events)
        self.cdp.call('Page.navigate', {'url': url}, self.s)
        # Wait for the new document's load event, not the old document's readyState.
        end = time.time() + 10
        while time.time() < end and not any(m.get('sessionId') == self.s and m.get('method') == 'Page.loadEventFired'
                                             for m in self.cdp.events[mark:]):
            self.cdp.pump(0.05)
        self.wait_load(iso=url.startswith('http'))

    def wait_load(self, timeout=10, iso=True):
        end = time.time() + timeout
        while time.time() < end:
            self.cdp.pump(0.1)
            self._scan()
            try:
                if self.eval('document.readyState') == 'complete' and (not iso or self.iso_ready()):
                    return
            except Exception:
                pass
        raise TimeoutError('load')

    def iso_ready(self):
        self._scan()
        if self.iso is None:
            return False
        try:
            return bool(self.eval('!!(MF.app && MF.app.loaded)', iso=True))
        except Exception:
            return False

    def eval(self, expr, iso=False):
        params = {'expression': expr, 'awaitPromise': True, 'returnByValue': True}
        if iso:
            self._scan()
            if self.iso is None:
                self.cdp.pump(0.3); self._scan()
            params['contextId'] = self.iso
        try:
            r = self.cdp.call('Runtime.evaluate', params, self.s)
        except RuntimeError as e:
            if not iso or 'Cannot find context' not in str(e):
                raise
            # Stale isolated-world id: re-enabling Runtime re-announces live contexts.
            self.iso = None
            self.cdp.call('Runtime.disable', {}, self.s)
            self.cdp.call('Runtime.enable', {}, self.s)
            self.cdp.pump(0.2); self._scan()
            params['contextId'] = self.iso
            r = self.cdp.call('Runtime.evaluate', params, self.s)
        self._scan()
        if 'exceptionDetails' in r:
            raise RuntimeError(r['exceptionDetails'].get('exception', {}).get('description', str(r['exceptionDetails'])))
        return r['result'].get('value')

    def until(self, expr, timeout=3, iso=False):
        end = time.time() + timeout
        last = None
        while time.time() < end:
            try:
                last = self.eval(expr, iso)
                if last is not None and last is not False and last != '' and last != 0:
                    return last
            except Exception as e:
                last = e
            time.sleep(0.05)
        raise AssertionError(f'timed out waiting for {expr!r} (last={last!r})')

    def center(self, sel):
        r = self.eval(f"(() => {{ const r = document.querySelector('{sel}').getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2, r.left, r.top, r.width, r.height]; }})()")
        return r

    # ---------- input ----------

    def mouse(self, typ, x, y, button='none', buttons=0, count=0):
        self.cdp.call('Input.dispatchMouseEvent', {'type': typ, 'x': x, 'y': y, 'button': button,
                                                   'buttons': buttons, 'clickCount': count}, self.s)

    def press(self, x, y, button, buttons=None, count=1):
        mask = BUTTON_MASK[button] if buttons is None else buttons
        self.mouse('mousePressed', x, y, button, mask, count)

    def release(self, x, y, button, buttons=0, count=1):
        self.mouse('mouseReleased', x, y, button, buttons, count)

    def move(self, x, y, buttons=0):
        held = 'left' if buttons & 1 else 'right' if buttons & 2 else 'middle' if buttons & 4 else 'none'
        self.mouse('mouseMoved', x, y, held, buttons)

    def drag(self, button, pts, hold=0.0):
        mask = BUTTON_MASK[button]
        x0, y0 = pts[0]
        self.move(x0, y0)
        self.press(x0, y0, button)
        for (x, y) in pts[1:]:
            self.move(x, y, mask)
            time.sleep(0.01)
        if hold:
            time.sleep(hold)
        x1, y1 = pts[-1]
        self.release(x1, y1, button)

    def wheel(self, x, y, dy, buttons=0):
        self.cdp.call('Input.dispatchMouseEvent', {'type': 'mouseWheel', 'x': x, 'y': y, 'deltaX': 0, 'deltaY': dy,
                                                   'buttons': buttons}, self.s)

    def key_copy(self):
        for t in ('rawKeyDown', 'keyUp'):
            self.cdp.call('Input.dispatchKeyEvent', {'type': t, 'key': 'c', 'code': 'KeyC', 'windowsVirtualKeyCode': 67,
                                                     'modifiers': 2, 'commands': ['copy'] if t == 'rawKeyDown' else []}, self.s)

    # ---------- MouseFlow helpers (isolated world) ----------

    def clip_write(self, text, html=''):
        assert self.eval(f'MF.clip.write({json.dumps(text)}, {json.dumps(html)})', iso=True), 'clipboard write failed'

    def clip_read(self):
        r = self.eval('MF.clip.read()', iso=True)
        return r or {}

    def ui(self, sel):
        return self.eval(f"!!(MF.app.rootEl && MF.app.rootEl.querySelector({json.dumps(sel)}))", iso=True)

    def ctx_log(self):
        return self.eval('window.__ctx')


# =====================================================================
# Tests
# =====================================================================

TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


def fresh(h, page, url=None):
    page.goto(url or BASE + '/page.html')
    page.activate()


@test
def unit_tests(h, page):
    page.goto(f'chrome-extension://{h.ext_id}/tests/unit.html')
    r = page.until('window.__results', timeout=10)
    assert r['fail'] == 0, r['failures']
    return f"{r['pass']} unit tests passed"


@test
def auto_copy_on_drag_selection(h, page):
    fresh(h, page)
    _, cy, left, *_ = page.center('#p')
    page.drag('left', [(left + 2, cy), (left + 60, cy), (left + 150, cy)])
    sel = page.until('getSelection().toString()')
    page.until('MF.app.rootEl && MF.app.rootEl.querySelector(".toast.ok")', iso=True)
    clip = page.clip_read()
    assert clip.get('text') == sel, (clip, sel)
    hist = h.history()
    assert hist and hist[0]['text'] == sel, hist[:1]
    assert page.ui('.bar'), 'selection toolbar not shown'
    return f'copied {sel!r}, toolbar shown'


@test
def plain_click_does_not_copy(h, page):
    fresh(h, page)
    page.clip_write('UNCHANGED')
    x, y, *_ = page.center('#p2')
    page.press(x, y, 'left'); page.release(x, y, 'left')
    time.sleep(0.2)
    assert page.clip_read().get('text') == 'UNCHANGED'
    assert not page.ui('.bar')


@test
def toolbar_button_search_is_wired(h, page):
    fresh(h, page)
    _, cy, left, *_ = page.center('#p')
    page.drag('left', [(left + 2, cy), (left + 90, cy)])
    page.until('MF.app.rootEl.querySelector(".bar")', iso=True)
    before = {t['targetId'] for t in h.targets() if t['type'] == 'page'}
    r = page.eval("(() => { const b = MF.app.rootEl.querySelector('.bar [data-action=search]').getBoundingClientRect(); return [b.left + b.width/2, b.top + b.height/2]; })()", iso=True)
    page.press(r[0], r[1], 'left'); page.release(r[0], r[1], 'left')
    new = []
    end = time.time() + 3
    while time.time() < end and not new:
        time.sleep(0.1)
        new = [t for t in h.targets() if t['type'] == 'page' and t['targetId'] not in before]
    assert new, 'search tab not opened'
    for t in new:
        h.cdp.call('Target.closeTarget', {'targetId': t['targetId']})
    return 'search opened a tab with the default engine'


@test
def middle_click_pastes_into_textarea(h, page):
    fresh(h, page)
    page.clip_write('Hello MouseFlow')
    x, y, *_ = page.center('#ta')
    page.press(x, y, 'middle'); page.release(x, y, 'middle')
    v = page.until("document.querySelector('#ta').value")
    assert v == 'Hello MouseFlow', v
    return 'pasted at caret'


@test
def middle_click_paste_input_multiline_and_react(h, page):
    fresh(h, page)
    page.clip_write('line one\nline two')
    x, y, *_ = page.center('#react')
    page.press(x, y, 'middle'); page.release(x, y, 'middle')
    page.until("document.querySelector('#react').value")
    assert page.eval("document.querySelector('#react').value") == 'line one line two'
    assert page.eval('window.__reactValue') == 'line one line two', 'input event not fired'
    # Undo restores the empty field (paste went through the browser's undo stack).
    page.eval("document.querySelector('#react').focus(), document.execCommand('undo')")
    assert page.eval("document.querySelector('#react').value") == ''
    return 'newlines flattened, input event fired, undoable'


@test
def middle_click_rich_paste_contenteditable(h, page):
    fresh(h, page)
    page.clip_write('bold text', '<b>bold text</b><script>alert(1)</script>')
    x, y, *_ = page.center('#ce')
    page.press(x, y, 'middle'); page.release(x, y, 'middle')
    html = page.until("document.querySelector('#ce').innerHTML.includes('bold') && document.querySelector('#ce').innerHTML")
    assert '<b>bold text</b>' in html, html
    assert 'script' not in html, html
    return html


@test
def middle_click_paste_rich_editor_pipeline(h, page):
    fresh(h, page)
    page.clip_write('XYZ')
    x, y, *_ = page.center('#pm')
    page.press(x, y, 'middle'); page.release(x, y, 'middle')
    t = page.until("document.querySelector('#pm').textContent.includes('[PM:') && document.querySelector('#pm').textContent")
    assert t.count('XYZ') == 1, t
    return 'editor received paste event, no double insert'


@test
def middle_hold_opens_history_and_click_pastes(h, page):
    fresh(h, page)
    page.clip_write('first entry')
    page.eval("MF.clip.record('history pick')", iso=True)
    time.sleep(0.3)
    x, y, *_ = page.center('#ta')
    page.press(x, y, 'middle')
    time.sleep(0.6)
    page.until('MF.app.rootEl.querySelector(".hist li[data-id]")', iso=True)
    page.release(x, y, 'middle')
    time.sleep(0.1)
    assert page.eval("document.querySelector('#ta').value") == '', 'hold must not paste'
    r = page.eval("(() => { const li = Array.from(MF.app.rootEl.querySelectorAll('.hist li[data-id]')).find(li => li.querySelector('.t').textContent === 'history pick'); const b = li.getBoundingClientRect(); return [b.left + 30, b.top + b.height/2, li.textContent]; })()", iso=True)
    page.press(r[0], r[1], 'left'); page.release(r[0], r[1], 'left')
    v = page.until("document.querySelector('#ta').value")
    assert v == 'history pick', v
    assert not page.ui('.hist'), 'panel should close'
    return 'history panel pasted the chosen item'


@test
def history_panel_search_filters(h, page):
    fresh(h, page)
    page.eval("MF.clip.record('alpha apple'); MF.clip.record('beta banana')", iso=True)
    time.sleep(0.3)
    x, y, *_ = page.center('#in')
    page.press(x, y, 'middle'); time.sleep(0.6); page.release(x, y, 'middle')
    page.until('MF.app.rootEl.querySelector(".hist")', iso=True)
    n = page.eval("""(() => { const q = MF.app.rootEl.querySelector('.hist .q'); q.value = 'banana';
        q.dispatchEvent(new Event('input', {bubbles: true}));
        return Array.from(MF.app.rootEl.querySelectorAll('.hist li[data-id] .t')).map(e => e.textContent); })()""", iso=True)
    assert n == ['beta banana'], n
    page.eval("MF.clip.closePanel()", iso=True)


def double_click(page, x, y):
    page.press(x, y, 'left', count=1); page.release(x, y, 'left', count=1)
    page.press(x, y, 'left', count=2); page.release(x, y, 'left', count=2)


@test
def shortcut_left_double_click_pastes(h, page):
    fresh(h, page)
    h.set_settings({'bindings': {'leftDouble': 'paste'}})
    page.clip_write('DOUBLE')
    x, y, *_ = page.center('#ta')
    double_click(page, x, y)
    v = page.until("document.querySelector('#ta').value")
    assert v == 'DOUBLE', v
    h.reset_settings()
    return 'left double-click bound to paste'


@test
def field_copy_update_enables_once_and_preserves_mouse_bindings(h, page):
    raw={'autoCopy':False,'autoCopyInEditable':False,'bindings':{'leftDouble':'paste'},'theme':'dark'}
    updated=h.sw_eval(f"MF.settingsForInstall({json.dumps(raw)}, {{reason:'update',previousVersion:'1.0.0'}})")
    assert updated['autoCopy'] and updated['autoCopyInEditable'], updated
    assert updated['bindings']['leftDouble']=='paste' and updated['theme']=='dark'
    later=h.sw_eval(f"MF.settingsForInstall({json.dumps(raw)}, {{reason:'update',previousVersion:'1.0.1'}})")
    assert not later['autoCopy'] and not later['autoCopyInEditable'], 'later reload overwrote a preference'
    return '1.0.0 update enables field copy once; later settings and mouse assignments are preserved'


@test
def field_copy_double_click_paste_keeps_original_clipboard(h, page):
    fresh(h, page)
    h.set_settings({'autoCopy':True,'autoCopyInEditable':True,'bindings':{'leftDouble':'paste'}})
    page.eval("document.querySelector('#ta').value='replace'")
    page.clip_write('REPLACEMENT')
    _, _, left, top, *_ = page.center('#ta')
    double_click(page, left + 24, top + 12)
    time.sleep(0.4)
    actual=page.eval("document.querySelector('#ta').value")
    assert actual == 'REPLACEMENT', f'double-click pasted {actual!r} instead of the existing clipboard'
    assert page.clip_read().get('text') == 'REPLACEMENT', 'word selection overwrote clipboard'
    h.reset_settings()
    return 'double-click Paste preserves the clipboard while text-field auto-copy is enabled'


@test
def field_copy_drag_input_textarea_and_rich_editor(h, page):
    fresh(h, page)
    assert page.eval('MF.app.settings.autoCopyInEditable',iso=True), 'field auto-copy should be enabled by default'
    for sel in ('#in','#ta','#ce'):
        page.eval(f"""(() => {{const el=document.querySelector('{sel}');
            if(el.isContentEditable)el.textContent='Drag this text to copy it';
            else el.value='Drag this text to copy it';}})()""")
        page.clip_write('BEFORE')
        _, _, left, top, *_ = page.center(sel)
        page.drag('left',[(left+5,top+12),(left+60,top+12),(left+125,top+12)])
        chosen=page.until("MF.clip.snapshot().text",iso=True)
        page.until(f"MF.clip.read().then(r=>r && r.text === {json.dumps(chosen)})",iso=True)
        assert chosen != 'BEFORE', sel
    # Password selection still must not replace the clipboard.
    page.clip_write('KEEP')
    _, _, left, top, *_ = page.center('#pw')
    page.drag('left',[(left+5,top+12),(left+90,top+12)])
    time.sleep(0.2)
    assert page.clip_read().get('text') == 'KEEP'
    # The per-field setting remains switchable after the update.
    h.set_settings({'autoCopyInEditable':False})
    page.clip_write('OFF')
    _, _, left, top, *_ = page.center('#ta')
    page.drag('left',[(left+5,top+12),(left+120,top+12)])
    time.sleep(0.2)
    assert page.clip_read().get('text') == 'OFF'
    h.reset_settings()
    return 'drag copies in ordinary fields and rich editors; protected fields and off toggle respected'


@test
def shortcut_wheel_rebound_to_paste(h, page):
    fresh(h, page)
    h.set_settings({'bindings': {'rightWheelUp': 'paste', 'rightWheelDown': 'none'}})
    page.clip_write('WHEELPASTE')
    x, y, *_ = page.center('#ta')
    page.move(x, y); page.press(x, y, 'right')
    page.wheel(x, y, -100, buttons=2)
    v = page.until("document.querySelector('#ta').value")
    page.release(x, y, 'right')
    time.sleep(0.3)
    assert v == 'WHEELPASTE', v
    # Wheel down is now Nothing, so the tab must not change.
    page.move(x, y); page.press(x, y, 'right')
    page.wheel(x, y, 100, buttons=2)
    time.sleep(0.3)
    page.release(x, y, 'right')
    time.sleep(0.2)
    assert h.active_tab_url().endswith('/page.html'), h.active_tab_url()
    h.reset_settings()
    return 'wheel up pastes, wheel down does nothing'


@test
def shortcut_middle_click_can_be_disabled(h, page):
    fresh(h, page)
    h.set_settings({'bindings': {'middleClick': 'none'}})
    page.clip_write('NOPASTE')
    x, y, *_ = page.center('#ta')
    page.press(x, y, 'middle'); page.release(x, y, 'middle')
    time.sleep(0.3)
    assert page.eval("document.querySelector('#ta').value") == '', 'paste happened while disabled'
    h.reset_settings()
    return 'middle click does nothing when set to Nothing'


@test
def sensitive_fields_are_never_captured(h, page):
    fresh(h, page)
    page.eval("const c = document.querySelector('#cc'); c.focus(); c.select();")
    page.key_copy()
    time.sleep(0.4)
    assert not any('4111111111111111' in x['text'] for x in h.history()), 'card number captured'
    # Drag-select inside the card field: no auto copy, no toolbar.
    _, cy, x0, *_ = page.center('#cc')
    page.drag('left', [(x0 + 2, cy), (x0 + 120, cy)])
    time.sleep(0.3)
    assert not any('4111' in x['text'] for x in h.history())
    assert not page.ui('.bar'), 'toolbar shown for sensitive field'
    # Middle-hold in a password field never opens history.
    x, y, *_ = page.center('#pw')
    page.press(x, y, 'middle'); time.sleep(0.6); page.release(x, y, 'middle')
    time.sleep(0.2)
    assert not page.ui('.hist'), 'history opened in password field'
    return 'card field and password field protected'


@test
def native_ctrl_c_is_recorded(h, page):
    fresh(h, page)
    page.eval("getSelection().selectAllChildren(document.querySelector('#p2'))")
    page.key_copy()
    time.sleep(0.4)
    hist = h.history()
    assert hist and hist[0]['text'].startswith('Second paragraph'), hist[:1]


@test
def plain_right_click_keeps_native_menu(h, page):
    fresh(h, page)
    x, y, *_ = page.center('#pad')
    page.move(x, y)
    page.press(x, y, 'right'); page.release(x, y, 'right')
    time.sleep(0.2)
    log = page.ctx_log()
    assert log == [{'prevented': False}], log
    return 'contextmenu reached the page un-prevented'


@test
def sub_threshold_jitter_is_a_plain_click(h, page):
    fresh(h, page)
    x, y, *_ = page.center('#pad')
    page.drag('right', [(x, y), (x + 4, y + 3), (x + 6, y + 2)])
    time.sleep(0.2)
    assert page.ctx_log() == [{'prevented': False}], page.ctx_log()


@test
def short_hold_below_radial_delay_is_plain_click(h, page):
    fresh(h, page)
    x, y, *_ = page.center('#pad')
    page.move(x, y); page.press(x, y, 'right'); time.sleep(0.2); page.release(x, y, 'right')
    time.sleep(0.2)
    assert page.ctx_log() == [{'prevented': False}]
    assert not page.ui('.radial')


@test
def gesture_left_goes_back_and_right_forward(h, page):
    fresh(h, page)
    page.goto(BASE + '/page2.html')
    x, y, *_ = page.center('#p')
    y += 60
    page.drag('right', [(x, y), (x - 30, y), (x - 80, y), (x - 140, y)])
    page.until(f"location.pathname === '/page.html'", timeout=5)
    page.wait_load()
    x, y, *_ = page.center('#pad')
    page.drag('right', [(x, y), (x + 40, y + 2), (x + 140, y + 4)])
    page.until(f"location.pathname === '/page2.html'", timeout=5)
    page.wait_load()
    assert page.ctx_log() == [], 'context menu leaked after gesture'
    return 'back and forward via gestures'


@test
def gesture_shows_trail_and_preview(h, page):
    fresh(h, page)
    x, y, *_ = page.center('#pad')
    page.move(x, y); page.press(x, y, 'right')
    for i in range(1, 8):
        page.move(x - i * 15, y, 2)
    assert page.ui('canvas.trail'), 'no trail'
    hint = page.eval("MF.app.rootEl.querySelector('.hint').textContent", iso=True)
    assert 'Back' in hint, hint
    # Return to the start: preview switches to cancel.
    for i in range(6, -1, -1):
        page.move(x - i * 15, y, 2)
    hint2 = page.eval("MF.app.rootEl.querySelector('.hint').textContent", iso=True)
    assert 'cancel' in hint2.lower(), hint2
    page.release(x, y, 'right')
    time.sleep(0.3)
    assert page.eval('location.pathname') == '/page.html', 'cancelled gesture navigated'
    assert page.ctx_log() == [], 'context menu after cancelled gesture'
    assert not page.ui('canvas.trail')
    return f'preview {hint!r} then {hint2!r}'


@test
def left_click_cancels_gesture(h, page):
    fresh(h, page)
    x, y, *_ = page.center('#pad')
    page.move(x, y); page.press(x, y, 'right')
    for i in range(1, 8):
        page.move(x - i * 15, y, 2)
    page.press(x - 105, y, 'left', buttons=3); page.release(x - 105, y, 'left', buttons=2)
    page.release(x - 105, y, 'right')
    time.sleep(0.4)
    assert page.eval('location.pathname') == '/page.html'
    assert page.ctx_log() == []


@test
def gesture_up_left_copies_selection(h, page):
    fresh(h, page)
    h.set_settings({'autoCopy': False})
    page.clip_write('before')
    page.eval("getSelection().selectAllChildren(document.querySelector('#p2'))")
    x, y, *_ = page.center('#pad')
    page.drag('right', [(x, y), (x - 30, y - 30), (x - 90, y - 90)])
    time.sleep(0.3)
    assert page.clip_read().get('text', '').startswith('Second paragraph')
    h.reset_settings()


@test
def gesture_up_right_pastes_into_field(h, page):
    fresh(h, page)
    page.clip_write('gesture paste')
    x, y, *_ = page.center('#ta')
    page.drag('right', [(x, y), (x + 30, y - 30), (x + 90, y - 90)])
    v = page.until("document.querySelector('#ta').value")
    assert v == 'gesture paste', v


@test
def gesture_tabs_next_prev_new_close(h, page):
    fresh(h, page)
    other = h.open_tab(BASE + '/page2.html')
    page.activate()
    x, y, *_ = page.center('#pad')
    page.drag('right', [(x, y), (x + 40, y + 40), (x + 100, y + 100)])          # DR → next tab
    time.sleep(0.4)
    url = h.active_tab_url()
    assert url.endswith('/page2.html'), url
    ox, oy, *_ = other.center('#p')
    oy += 100
    other.drag('right', [(ox, oy), (ox - 40, oy + 40), (ox - 100, oy + 100)])   # DL → previous tab
    time.sleep(0.4)
    assert h.active_tab_url().endswith('/page.html'), h.active_tab_url()
    before = len([t for t in h.targets() if t['type'] == 'page'])
    page.drag('right', [(x, y), (x, y - 40), (x, y - 120)])                     # U → new tab
    time.sleep(0.5)
    after = len([t for t in h.targets() if t['type'] == 'page'])
    assert after == before + 1, (before, after)
    # Close the other tab with the D gesture.
    other.activate()
    other.drag('right', [(ox, oy), (ox, oy + 40), (ox, oy + 120)])             # D → close tab
    time.sleep(0.5)
    assert other.tid not in [t['targetId'] for t in h.targets()], 'tab not closed'
    # Tidy up the new tab.
    for t in h.targets():
        if t['type'] == 'page' and t['url'] in ('chrome://newtab/', 'chrome://new-tab-page/', 'edge://newtab/') or t['url'].startswith('chrome://new'):
            h.cdp.call('Target.closeTarget', {'targetId': t['targetId']})
    return 'next, previous, new and close tab'


@test
def right_hold_wheel_switches_tabs_and_suppresses_menu(h, page):
    fresh(h, page)
    other = h.open_tab(BASE + '/page2.html')
    page.activate()
    x, y, *_ = page.center('#pad')
    page.move(x, y); page.press(x, y, 'right')
    page.wheel(x, y, 100, buttons=2)
    time.sleep(0.4)
    assert h.active_tab_url().endswith('/page2.html'), h.active_tab_url()
    # The button is released over the newly active tab: its menu must be swallowed.
    other.release(x, y, 'right')
    time.sleep(0.3)
    assert other.ctx_log() == [], other.ctx_log()
    other.move(x, y); other.press(x, y, 'right')
    other.wheel(x, y, -100, buttons=2)
    time.sleep(0.4)
    assert h.active_tab_url().endswith('/page.html'), h.active_tab_url()
    page.release(x, y, 'right')
    time.sleep(0.3)
    assert page.ctx_log() == [], page.ctx_log()
    # A later plain right click is native again.
    page.press(x, y, 'right'); page.release(x, y, 'right')
    time.sleep(0.2)
    assert page.ctx_log() == [{'prevented': False}], page.ctx_log()
    h.cdp.call('Target.closeTarget', {'targetId': other.tid})
    return 'wheel switched tabs both ways; menus suppressed only for the combo'


@test
def normal_wheel_scroll_unaffected(h, page):
    fresh(h, page)
    x, y, *_ = page.center('#pad')
    page.move(x, y)
    page.wheel(x, y, 300)
    page.until('scrollY > 0')
    page.eval('scrollTo(0, 0)')


@test
def radial_menu_editable_paste(h, page):
    fresh(h, page)
    page.clip_write('RADIAL')
    x, y, *_ = page.center('#ta')
    page.move(x, y); page.press(x, y, 'right')
    time.sleep(0.65)
    page.until('MF.app.rootEl.querySelector(".radial")', iso=True)
    labels = page.eval("Array.from(MF.app.rootEl.querySelectorAll('.radial .ico')).map(e => e.title)", iso=True)
    assert labels[0] == 'Paste', labels
    for i in range(1, 6):
        page.move(x, y - i * 10, 2)
    lbl = page.eval("MF.app.rootEl.querySelector('.radial .label').textContent", iso=True)
    assert lbl == 'Paste', lbl
    page.release(x, y - 50, 'right')
    v = page.until("document.querySelector('#ta').value")
    assert v == 'RADIAL', v
    assert page.ctx_log() == []
    return f'items: {labels}'


@test
def radial_adapts_to_context_and_cancels(h, page):
    fresh(h, page)
    out = {}
    for sel in ('#lnk', '#img', '#pad'):
        x, y, *_ = page.center(sel)
        page.move(x, y); page.press(x, y, 'right')
        time.sleep(0.6)
        page.until('MF.app.rootEl.querySelector(".radial")', iso=True)
        out[sel] = page.eval("Array.from(MF.app.rootEl.querySelectorAll('.radial .ico')).map(e => e.title)", iso=True)
        page.release(x, y, 'right')                          # released in the centre → cancel
        time.sleep(0.2)
        assert not page.ui('.radial')
    assert out['#lnk'][0] == 'Copy link', out
    assert out['#img'][0] == 'Copy image URL', out
    assert out['#pad'][0] == 'Back', out
    assert page.eval('location.pathname') == '/page.html'
    assert page.ctx_log() == [], 'menus after cancelled wheels'
    return out


@test
def radial_copy_link(h, page):
    fresh(h, page)
    x, y, *_ = page.center('#lnk')
    page.move(x, y); page.press(x, y, 'right'); time.sleep(0.6)
    page.until('MF.app.rootEl.querySelector(".radial")', iso=True)
    for i in range(1, 6):
        page.move(x, y - i * 10, 2)
    page.release(x, y - 50, 'right')
    time.sleep(0.3)
    assert page.clip_read().get('text') == BASE + '/page2.html'


@test
def middle_click_link_native_vs_long_press_copy(h, page):
    fresh(h, page)
    x, y, *_ = page.center('#lnk')
    before = len([t for t in h.targets() if t['type'] == 'page'])
    page.move(x, y); page.press(x, y, 'middle'); page.release(x, y, 'middle')
    end = time.time() + 3
    while time.time() < end and len([t for t in h.targets() if t['type'] == 'page']) == before:
        time.sleep(0.1)
    after = len([t for t in h.targets() if t['type'] == 'page'])
    assert after == before + 1, 'short middle click should open a tab'
    for t in h.targets():
        if t['type'] == 'page' and t['url'].endswith('/page2.html') and t['targetId'] != page.tid:
            h.cdp.call('Target.closeTarget', {'targetId': t['targetId']})
    time.sleep(0.3)
    before = len([t for t in h.targets() if t['type'] == 'page'])
    page.clip_write('x')
    page.press(x, y, 'middle'); time.sleep(0.6); page.release(x, y, 'middle')
    time.sleep(0.6)
    after = len([t for t in h.targets() if t['type'] == 'page'])
    assert after == before, 'long press must not open a tab'
    assert page.clip_read().get('text') == BASE + '/page2.html'
    return 'quick click opened tab; long press copied link'


@test
def append_and_case_conversion(h, page):
    fresh(h, page)
    page.eval("MF.clip.write('first', '').then(ok => ok && MF.clip.record('first'))", iso=True)
    time.sleep(0.3)
    page.eval("getSelection().selectAllChildren(document.querySelector('#p2'))")
    page.eval("MF.actions.run('append', MF.actions.context(10, 10, document.body))", iso=True)
    time.sleep(0.3)
    t = page.clip_read().get('text')
    assert t == 'first\nSecond paragraph used for native copy capture.', repr(t)
    assert h.history()[0]['text'] == t
    page.eval("const t = document.querySelector('#ta'); t.value = 'make me loud'; t.focus(); t.setSelectionRange(8, 12)")
    page.eval("MF.actions.run('upper', MF.actions.context(10, 10, document.querySelector('#ta')))", iso=True)
    assert page.eval("document.querySelector('#ta').value") == 'make me LOUD'
    return 'append joined entries; uppercase replaced selection'


@test
def left_wheel_zoom_optional(h, page):
    fresh(h, page)
    h.set_settings({'bindings': {'leftWheelUp': 'zoomIn', 'leftWheelDown': 'zoomOut'}})
    x, y, *_ = page.center('#lnk')
    page.move(x, y); page.press(x, y, 'left')
    page.wheel(x, y, -100, buttons=1)
    time.sleep(0.4)
    z = h.sw_eval(f"chrome.tabs.query({{active: true, windowId: {h.window}}}).then(t => chrome.tabs.getZoom(t[0].id))")
    page.release(x, y, 'left')
    time.sleep(0.4)
    assert z > 1, z
    assert page.eval('location.pathname') == '/page.html', 'click after combo followed the link'
    h.sw_eval(f"chrome.tabs.query({{active: true, windowId: {h.window}}}).then(t => chrome.tabs.setZoom(t[0].id, 1))")
    h.reset_settings()
    return f'zoom {z}, link click swallowed'


@test
def rocker_navigation_optional(h, page):
    fresh(h, page)
    page.goto(BASE + '/page2.html')
    h.set_settings({'bindings': {'leftHoldRightClick': 'back', 'rightHoldLeftClick': 'forward'}})
    x, y, *_ = page.center('#p')
    y += 80
    page.move(x, y)
    page.press(x, y, 'left')
    page.press(x, y, 'right', buttons=3)
    page.release(x, y, 'right', buttons=1)
    page.release(x, y, 'left')
    page.until("location.pathname === '/page.html'", timeout=5)
    page.wait_load()
    h.reset_settings()


@test
def site_exclusion_disables_everything(h, page):
    h.set_settings({'excludedSites': ['127.0.0.1']})
    fresh(h, page)
    page.clip_write('should not paste')
    x, y, *_ = page.center('#ta')
    page.press(x, y, 'middle'); page.release(x, y, 'middle')
    x2, y2, *_ = page.center('#pad')
    page.drag('right', [(x2, y2), (x2 - 60, y2), (x2 - 140, y2)])
    time.sleep(0.4)
    assert page.eval("document.querySelector('#ta').value") == ''
    assert page.ctx_log() == [{'prevented': False}], page.ctx_log()
    h.reset_settings()
    time.sleep(0.2)
    page.press(x, y, 'middle'); page.release(x, y, 'middle')
    page.until("document.querySelector('#ta').value === 'should not paste'")
    return 'inactive while excluded, active again after removal (no reload)'


@test
def history_expiry_and_limit(h, page):
    h.sw_eval("""chrome.storage.local.set({history: [
        {id:'a', text:'old', created: Date.now() - 8*86400e3, kind:'text'},
        {id:'b', text:'pinned old', created: 0, pinned: true, kind:'text'},
        {id:'c', text:'fresh', created: Date.now(), kind:'text'}]})""")
    page.goto(BASE + '/page.html')
    texts = page.eval("MF.app.send({type: 'history:get'}).then(r => r.history.map(x => x.text))", iso=True)
    assert texts == ['pinned old', 'fresh'], texts
    h.set_settings({'historyLimit': 10})
    for i in range(15):
        page.eval(f"MF.app.send({{type:'history:add', item:{{text:'n{i}'}}}})", iso=True)
    hist = h.history()
    assert len([x for x in hist if not x['pinned']]) == 10 and any(x['pinned'] for x in hist), len(hist)
    h.reset_settings()


@test
def reinjection_tears_down_old_instance(h, page):
    fresh(h, page)
    files = json.dumps(['lib/defaults.js', 'lib/core.js', 'ui/icons.js', 'content/base.js', 'content/clipboard.js',
                        'content/actions.js', 'content/mouse.js', 'content/main.js'])
    h.sw_eval(f"chrome.tabs.query({{active: true, windowId: {h.window}}}).then(t => chrome.scripting.executeScript({{target: {{tabId: t[0].id}}, files: {files}}}))")
    time.sleep(0.5)
    page.clip_write('once')
    x, y, *_ = page.center('#ta')
    page.press(x, y, 'middle'); page.release(x, y, 'middle')
    time.sleep(0.5)
    v = page.eval("document.querySelector('#ta').value")
    assert v == 'once', repr(v)
    n = page.eval("document.querySelectorAll('mouseflow-ui').length")
    assert n <= 1, n
    return 'single paste after re-injection'


@test
def offscreen_clipboard_fallback(h, page):
    fresh(h, page)
    w = page.eval("MF.app.send({type: 'clip:write', text: 'via offscreen', html: '<i>via offscreen</i>'})", iso=True)
    assert w and w.get('ok'), w
    r = page.eval("MF.app.send({type: 'clip:read'})", iso=True)
    assert r.get('ok') and r.get('text') == 'via offscreen' and '<i>' in r.get('html', ''), r
    assert page.clip_read().get('text') == 'via offscreen'
    return 'offscreen document read/write with HTML'


@test
def close_other_tabs_requires_confirmation(h, page):
    fresh(h, page)
    a = h.open_tab(BASE + '/page2.html?a')
    b = h.open_tab(BASE + '/page2.html?b')
    page.activate()
    count = lambda: h.sw_eval(f"chrome.tabs.query({{windowId: {h.window}}}).then(t => t.length)")
    n = count()
    page.eval("MF.actions.run('closeOtherTabs', MF.actions.context(300, 300, document.body)), true", iso=True)
    page.until('MF.app.rootEl.querySelector(".confirm")', iso=True)
    r = page.eval("(() => { const b = MF.app.rootEl.querySelector('.confirm button:not(.danger)').getBoundingClientRect(); return [b.left + 5, b.top + 5]; })()", iso=True)
    page.press(r[0], r[1], 'left'); page.release(r[0], r[1], 'left')
    time.sleep(0.4)
    assert count() == n, 'cancel closed tabs'
    page.eval("MF.actions.run('closeOtherTabs', MF.actions.context(300, 300, document.body)), true", iso=True)
    page.until('MF.app.rootEl.querySelector(".confirm")', iso=True)
    r = page.eval("(() => { const b = MF.app.rootEl.querySelector('.confirm button.danger').getBoundingClientRect(); return [b.left + 5, b.top + 5]; })()", iso=True)
    page.press(r[0], r[1], 'left'); page.release(r[0], r[1], 'left')
    time.sleep(0.6)
    assert count() == 1, count()
    # Reopen the last closed tab, then duplicate the current one.
    page.eval("MF.actions.run('reopenTab', MF.actions.context(10, 10, document.body))", iso=True)
    time.sleep(0.6)
    assert count() == 2, count()
    page.eval("MF.actions.run('duplicateTab', MF.actions.context(10, 10, document.body))", iso=True)
    time.sleep(0.6)
    assert count() == 3, count()
    keep = h.page_tab(page)['id']
    h.sw_eval(f"""chrome.tabs.query({{windowId: {h.window}}}).then(ts =>
        chrome.tabs.remove(ts.filter(t => t.id !== {keep}).map(t => t.id)))""")
    page.activate()
    time.sleep(0.3)
    return 'cancel kept tabs, confirm closed them, reopen and duplicate work'


@test
def screenshots(h, page):
    out = os.environ.get('MF_SHOTS')
    if not out:
        return 'skipped (set MF_SHOTS=<dir> to save UI screenshots)'
    import base64
    os.makedirs(out, exist_ok=True)
    def shot(name):
        data = h.cdp.call('Page.captureScreenshot', {'format': 'png'}, page.s)['data']
        open(os.path.join(out, name + '.png'), 'wb').write(base64.b64decode(data))
    for theme in ('light', 'dark'):
        h.set_settings({'theme': theme})
        fresh(h, page)
        page.eval("MF.clip.record('https://example.com/a/long/path'); MF.clip.record('Meeting notes\\nline two\\nline three'); MF.clip.record('The quick brown fox')", iso=True)
        time.sleep(0.3)
        _, cy, left, *_ = page.center('#p')
        page.drag('left', [(left + 2, cy), (left + 200, cy)])
        time.sleep(0.3)
        page.eval("MF.app.rootEl.querySelector('.bar [data-action=_more]').click()", iso=True)
        time.sleep(0.1)
        shot(f'toolbar-{theme}')
        x, y, *_ = page.center('#ta')
        page.press(x, y, 'middle'); time.sleep(0.6); page.release(x, y, 'middle')
        time.sleep(0.3)
        shot(f'history-{theme}')
        page.eval("MF.clip.closePanel()", iso=True)
        x, y, *_ = page.center('#pad')
        page.move(x, y); page.press(x, y, 'right'); time.sleep(0.6)
        for i in range(1, 5):
            page.move(x + i * 8, y - i * 10, 2)
        shot(f'radial-{theme}')
        page.release(x, y, 'right')
        page.eval("history.pushState({}, '', '/page.html')")
        page.move(x, y); page.press(x, y, 'right')
        for i in range(1, 12):
            page.move(x - i * 12, y + (i % 3), 2)
        shot(f'gesture-{theme}')
        page.mouse('mouseMoved', x, y, 'right', 2)
        page.release(x, y, 'right')
        time.sleep(0.3)
        page.goto(f'chrome-extension://{h.ext_id}/options/options.html')
        time.sleep(0.4)
        shot(f'options-{theme}')
        page.eval("location.hash = '#gestures'")
        time.sleep(0.3)
        shot(f'options-gestures-{theme}')
        page.eval("location.hash = '#shortcuts'")
        time.sleep(0.3)
        shot(f'options-shortcuts-{theme}')
        page.goto(f'chrome-extension://{h.ext_id}/popup/popup.html')
        time.sleep(0.3)
        shot(f'popup-{theme}')
    h.reset_settings()
    return 'saved to ' + out


@test
def options_page_renders(h, page):
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html')
    page.until("document.querySelectorAll('#compass select').length === 8")
    v = page.eval("Array.from(document.querySelectorAll('#compass select')).map(s => s.dataset.dir + '=' + s.value).join(' ')")
    assert 'UL=copy' in v and 'D=closeTab' in v, v
    page.eval("document.querySelector('[data-zone=middle]').dispatchEvent(new MouseEvent('click', {bubbles: true}))")
    info = page.eval("document.querySelector('#zoneInfo').textContent")
    assert 'Paste' in info, info
    # Change a gesture through the UI and verify it is stored.
    page.eval("const s = document.querySelector('#compass select[data-dir=U]'); s.value = 'reload'; s.dispatchEvent(new Event('change'))")
    time.sleep(0.3)
    stored = h.sw_eval("chrome.storage.local.get('settings').then(r => r.settings.gestureMap.U)")
    assert stored == 'reload', stored
    h.reset_settings()
    return 'diagram, gesture grid and persistence'


@test
def mouse_paste_shortcut_can_be_changed(h, page):
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html#shortcuts')
    page.until("document.querySelector('select[data-binding=leftDouble]')")
    page.eval("""(() => {
        const sel = document.querySelector('select[data-binding=leftDouble]');
        sel.value = 'paste'; sel.dispatchEvent(new Event('change', {bubbles: true}));
    })()""")
    time.sleep(0.4)
    stored = h.sw_eval("chrome.storage.local.get('settings').then(r => r.settings.bindings.leftDouble)")
    assert stored == 'paste', stored
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html#shortcuts')
    page.until("document.querySelector('select[data-binding=leftDouble]').value === 'paste'")
    # The dedicated paste picker moves Paste and removes the previous input.
    page.eval("""(() => {
        const sel = document.querySelector('#pasteBinding');
        sel.value = 'leftDouble'; sel.dispatchEvent(new Event('change', {bubbles: true}));
    })()""")
    time.sleep(0.3)
    b = h.sw_eval("chrome.storage.local.get('settings').then(r => r.settings.bindings)")
    assert b['leftDouble'] == 'paste' and b['middleClick'] == 'none', b
    fresh(h, page)
    page.clip_write('remapped paste works')
    x, y, *_ = page.center('#ta')
    page.press(x, y, 'left', count=1); page.release(x, y, 'left', count=1)
    page.press(x, y, 'left', count=2); page.release(x, y, 'left', count=2)
    page.until("document.querySelector('#ta').value === 'remapped paste works'")
    # Switching away from Paste also persists; the old input must stop pasting.
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html#shortcuts')
    page.until("document.querySelector('select[data-binding=leftDouble]').value === 'paste'")
    page.eval("""(() => {
        const sel = document.querySelector('select[data-binding=leftDouble]');
        sel.value = 'none'; sel.dispatchEvent(new Event('change', {bubbles: true}));
    })()""")
    time.sleep(0.3)
    assert h.sw_eval("chrome.storage.local.get('settings').then(r => r.settings.bindings.leftDouble)") == 'none'
    h.reset_settings()
    return 'mouse Paste assignment persists after reload and double-click pastes in a field'


def shortcut_key(page, code='KeyV', modifiers=3, repeat=False):
    for typ in ('rawKeyDown', 'keyUp'):
        page.cdp.call('Input.dispatchKeyEvent', {'type': typ, 'key': code[-1].lower(),
            'code': code, 'windowsVirtualKeyCode': ord(code[-1]), 'modifiers': modifiers,
            'autoRepeat': repeat}, page.s)


@test
def keyboard_shortcut_record_save_and_paste(h, page):
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html#keyboard')
    page.until("document.querySelector('#addKey') && MF.app.loaded")
    page.eval("document.querySelector('#addKey').click()")
    page.eval("""(() => { const sel = document.querySelector('.keyAction'); sel.value = 'pastePlain';
        sel.dispatchEvent(new Event('change', {bubbles:true})); })()""")
    shortcut_key(page)
    page.until("document.querySelector('.keyRecord').textContent === 'Ctrl + Alt + V'")
    stored = h.sw_eval("chrome.storage.local.get('settings').then(r=>r.settings.keyboardBindings)")
    assert len(stored) == 1 and stored[0]['action'] == 'pastePlain', stored
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html#keyboard')
    page.until("document.querySelector('.keyRecord')?.textContent === 'Ctrl + Alt + V'")
    page.eval("document.querySelector('#addKey').click()")
    shortcut_key(page)
    page.until("document.querySelector('#keyMessage').textContent.includes('already assigned')")
    page.cdp.call('Input.dispatchKeyEvent', {'type':'rawKeyDown', 'key':'Escape','code':'Escape','windowsVirtualKeyCode':27},page.s)
    page.eval("document.querySelectorAll('.keyDelete')[1].click()")
    fresh(h,page)
    page.clip_write('keyboard paste works')
    page.eval("document.querySelector('#ta').focus()")
    shortcut_key(page)
    page.until("document.querySelector('#ta').value === 'keyboard paste works'")
    shortcut_key(page, repeat=True)
    assert page.eval("document.querySelector('#ta').value") == 'keyboard paste works', 'key repeat pasted twice'
    h.set_settings({'enabled':False})
    page.eval("document.querySelector('#ta').value = ''; document.querySelector('#ta').focus()")
    shortcut_key(page)
    assert page.eval("document.querySelector('#ta').value") == '', 'disabled extension intercepted key'
    h.set_settings({'enabled':True,'excludedSites':['127.0.0.1']})
    shortcut_key(page)
    assert page.eval("document.querySelector('#ta').value") == '', 'excluded site intercepted key'
    h.set_settings({'excludedSites':[]})
    page.eval("document.querySelector('#pw').focus()")
    shortcut_key(page)
    assert page.eval("document.querySelector('#pw').value") == 'hunter2secret', 'sensitive field changed'
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html#keyboard')
    page.until("document.querySelector('.keyDelete')")
    page.eval("document.querySelector('.keyDelete').click()")
    page.until("document.querySelector('#keyEmpty').hidden === false")
    assert h.sw_eval("chrome.storage.local.get('settings').then(r=>r.settings.keyboardBindings.length)") == 0
    h.reset_settings()
    return 'recording, duplicate detection, reload, paste, repeat, exclusions, sensitive fields, removal'


@test
def mouse_binding_changes_persist_for_all_inputs(h, page):
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html#shortcuts')
    page.until("document.querySelectorAll('select[data-binding]').length === 11")
    ids = page.eval("MF.BINDINGS.map(b=>b.id)")
    for binding in ids:
        page.eval(f"""(() => {{const sel=document.querySelector('select[data-binding={binding}]');
            sel.value='pastePlain';sel.dispatchEvent(new Event('change',{{bubbles:true}}));}})()""")
        page.until(f"chrome.storage.local.get('settings').then(r=>r.settings.bindings.{binding} === 'pastePlain')")
    page.goto(f'chrome-extension://{h.ext_id}/options/options.html#shortcuts')
    page.until("document.querySelectorAll('select[data-binding]').length === 11 && Array.from(document.querySelectorAll('select[data-binding]')).every(s=>s.value === 'pastePlain')")
    page.eval("document.querySelector('#bindFilter').value='plain';document.querySelector('#bindFilter').dispatchEvent(new Event('input'))")
    assert page.eval("document.querySelectorAll('.bindRow:not(.hide)').length") == 11
    page.eval("document.querySelector('#bindFilter').value='no-match-test';document.querySelector('#bindFilter').dispatchEvent(new Event('input'))")
    assert page.eval("document.querySelector('#bindEmpty').hidden") is False
    h.reset_settings()
    return 'all 11 mouse assignments survive reload; search matches actions and shows empty state'


@test
def settings_layout_light_dark_and_narrow(h, page):
    import base64
    out = os.environ.get('MF_SHOTS')
    if out: os.makedirs(out, exist_ok=True)
    for theme in ('light', 'dark'):
        h.set_settings({'theme':theme})
        page.goto(f'chrome-extension://{h.ext_id}/options/options.html#shortcuts')
        page.until("document.querySelector('#pasteBinding')?.value === 'middleClick'")
        page.eval("document.querySelector('#bindFilter').value='';document.querySelector('#bindFilter').dispatchEvent(new Event('input'))")
        for width in (1280, 400):
            h.cdp.call('Emulation.setDeviceMetricsOverride', {'width':width,'height':900,'deviceScaleFactor':1,'mobile':False},page.s)
            page.eval("document.querySelector('#shortcuts').scrollIntoView()")
            time.sleep(0.2)
            assert page.eval("document.documentElement.scrollWidth <= innerWidth"), f'{theme} overflow at {width}'
            if out:
                data=h.cdp.call('Page.captureScreenshot',{'format':'png'},page.s)['data']
                Path = __import__('pathlib').Path
                (Path(out)/f'shortcuts-{theme}-{width}.png').write_bytes(base64.b64decode(data))
        h.cdp.call('Emulation.clearDeviceMetricsOverride',{},page.s)
    h.reset_settings()
    return 'light and dark settings fit desktop and narrow widths'


@test
def popup_renders(h, page):
    page.goto(f'chrome-extension://{h.ext_id}/popup/popup.html')
    page.until("document.querySelectorAll('#actions button').length === 6")


@test
def idle_cost_of_mousemove(h, page):
    fresh(h, page)
    us = page.eval("""(() => { const t0 = performance.now();
        for (let i = 0; i < 20000; i++) window.dispatchEvent(new MouseEvent('mousemove', {clientX: i % 500, clientY: 10}));
        return (performance.now() - t0) / 20000 * 1000; })()""", iso=True)
    heap = h.cdp.call('Runtime.getHeapUsage', {}, page.s)
    return f'{us:.2f} µs per mousemove dispatch (includes event creation); page heap {heap["usedSize"]/1e6:.1f} MB'


def main():
    sys.stdout.reconfigure(encoding='utf-8', line_buffering=True)
    ap = argparse.ArgumentParser()
    ap.add_argument('--browser', default='chrome', choices=BROWSERS)
    ap.add_argument('--headed', action='store_true')
    ap.add_argument('-k', default='', help='run tests whose name contains this')
    a = ap.parse_args()
    httpd = serve()
    h = Harness(a.browser, a.headed)
    passed = failed = 0
    try:
        page = h.open(BASE + '/page.html')
        page.activate()
        # Close the settings tab opened on install; remember the test window.
        for t in h.targets():
            if t['type'] == 'page' and t['targetId'] != page.tid:
                h.cdp.call('Target.closeTarget', {'targetId': t['targetId']})
        h.window = h.page_tab(page)['windowId']
        for t in TESTS:
            if a.k and a.k not in t.__name__:
                continue
            try:
                note = t(h, page)
                passed += 1
                print(f'PASS  {t.__name__}' + (f'  — {note}' if note else ''))
            except Exception as e:
                failed += 1
                print(f'FAIL  {t.__name__}: {e}')
                if os.environ.get('MF_TRACE'):
                    traceback.print_exc()
                try:
                    h.reset_settings()
                except Exception:
                    pass
    finally:
        h.close()
        httpd.shutdown()
    print(f'\n{passed} passed, {failed} failed')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
