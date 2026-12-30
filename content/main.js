/* MouseFlow — boot. Runs last in the content-script list. */
(function (root) {
  'use strict';
  const A = root.MF.app;
  for (const m of A.modules) { try { m.init && m.init(); } catch (e) { console.warn('MouseFlow:', e); } }
  A.init();
})(globalThis);
