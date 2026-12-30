/* MouseFlow — monochrome 16px stroke icons (currentColor). */
(function (root) {
  'use strict';
  const MF = (root.MF = root.MF || {});
  const P = {
    none:      '<path d="M4 4l8 8M12 4l-8 8"/>',
    copy:      '<rect x="5.5" y="5.5" width="7.5" height="8" rx="1"/><path d="M3 10.5V3.5a1 1 0 0 1 1-1h6"/>',
    cut:       '<circle cx="4.5" cy="12" r="1.8"/><circle cx="11.5" cy="12" r="1.8"/><path d="M5.8 10.6L12 2.5M10.2 10.6L4 2.5"/>',
    paste:     '<rect x="3" y="3" width="10" height="11" rx="1"/><path d="M6 3V2h4v1"/><path d="M5.5 7h5M5.5 9.5h5M5.5 12h3"/>',
    pastePlain:'<rect x="3" y="3" width="10" height="11" rx="1"/><path d="M6 3V2h4v1"/><path d="M6 7h4M8 7v5"/>',
    undo:      '<path d="M5 3L2 6l3 3"/><path d="M2 6h7a4 4 0 0 1 0 8H6"/>',
    redo:      '<path d="M11 3l3 3-3 3"/><path d="M14 6H7a4 4 0 0 0 0 8h3"/>',
    selectAll: '<path d="M2.5 5V2.5H5M11 2.5h2.5V5M13.5 11v2.5H11M5 13.5H2.5V11"/><path d="M5.5 6h5M5.5 8h5M5.5 10h3"/>',
    history:   '<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9"/><path d="M2.5 2.5v2.6h2.6"/><path d="M8 5v3.2l2.2 1.3"/>',
    search:    '<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2L13.8 13.8"/>',
    translate: '<path d="M2 3.5h7M5.5 2v1.5M3.5 3.5c.6 2.4 2.3 4.3 4.5 5.2M7.5 3.5c-.6 2.6-2.3 4.7-5 5.8"/><path d="M8.5 14l2.5-6 2.5 6M9.3 12h3.4"/>',
    append:    '<rect x="2.5" y="2.5" width="8" height="8" rx="1"/><path d="M13.5 9v5M11 11.5h5"/>',
    clean:     '<path d="M2.5 4h11M2.5 8h7M2.5 12h4"/><path d="M11 10.5l3 3M14 10.5l-3 3"/>',
    upper:     '<path d="M2 13l3-9 3 9M3 10h4"/><path d="M9.5 13V4h2.6a2.2 2.2 0 0 1 0 4.4H9.5h3a2.3 2.3 0 0 1 0 4.6H9.5"/>',
    lower:     '<circle cx="5" cy="10.5" r="2.5"/><path d="M7.5 8v5"/><path d="M10 4v9M10 10.5a2.5 2.5 0 1 0 0-.1"/>',
    link:      '<path d="M7 9a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.8.8"/><path d="M9 7a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.8-.8"/>',
    text:      '<path d="M3 3.5h10M8 3.5v9.5M6 13h4"/>',
    external:  '<path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/>',
    image:     '<rect x="2.5" y="3" width="11" height="10" rx="1"/><circle cx="6" cy="6.5" r="1.2"/><path d="M2.5 11.5l3.5-3.5 3 3 1.5-1.5 3 3"/>',
    pageLink:  '<path d="M4 2.5h5l3 3v8a.5.5 0 0 1-.5.5h-7.5a.5.5 0 0 1-.5-.5v-10.5a.5.5 0 0 1 .5-.5z"/><path d="M9 2.5v3h3"/><path d="M6 10.5l3-3"/>',
    top:       '<path d="M3 2.5h10M8 13.5V5.5M4.5 9L8 5.5 11.5 9"/>',
    bottom:    '<path d="M3 13.5h10M8 2.5v8M4.5 7L8 10.5 11.5 7"/>',
    back:      '<path d="M13 8H3M7 4L3 8l4 4"/>',
    forward:   '<path d="M3 8h10M9 4l4 4-4 4"/>',
    reload:    '<path d="M13.2 8a5.2 5.2 0 1 1-1.5-3.7"/><path d="M13.2 2.5v3h-3"/>',
    newTab:    '<path d="M2.5 13.5V4a1 1 0 0 1 1-1h4l1.5 2h4a1 1 0 0 1 1 1v7.5z"/><path d="M8 7.5v4M6 9.5h4"/>',
    closeTab:  '<path d="M2.5 13.5V4a1 1 0 0 1 1-1h4l1.5 2h4a1 1 0 0 1 1 1v7.5z"/><path d="M6.5 8l3 3M9.5 8l-3 3"/>',
    prevTab:   '<path d="M2.5 13.5V4a1 1 0 0 1 1-1h4l1.5 2h4a1 1 0 0 1 1 1v7.5z"/><path d="M9.5 7.5L7.5 9.5l2 2"/>',
    nextTab:   '<path d="M2.5 13.5V4a1 1 0 0 1 1-1h4l1.5 2h4a1 1 0 0 1 1 1v7.5z"/><path d="M6.5 7.5l2 2-2 2"/>',
    reopen:    '<path d="M2.5 13.5V4a1 1 0 0 1 1-1h4l1.5 2h4a1 1 0 0 1 1 1v7.5z"/><path d="M10.2 10.8A2.5 2.5 0 1 1 10.3 8"/><path d="M10.5 6.8v1.6H8.9"/>',
    duplicate: '<rect x="2.5" y="5" width="8.5" height="8.5" rx="1"/><path d="M5 2.5h7.5a1 1 0 0 1 1 1V11"/>',
    closeOthers:'<rect x="2.5" y="2.5" width="5" height="5" rx=".8"/><path d="M9.5 9.5l4 4M13.5 9.5l-4 4"/><path d="M10 3h3.5M2.5 10v3.5"/>',
    zoomIn:    '<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2L13.8 13.8M5 7h4M7 5v4"/>',
    zoomOut:   '<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2L13.8 13.8M5 7h4"/>',
    zoomReset: '<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2L13.8 13.8"/><path d="M5.5 7h3M7 5.5"/>',
    pin:       '<path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5"/>',
    pinned:    '<path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5" fill="currentColor"/>',
    trash:     '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9"/>',
    check:     '<path d="M3 8.5l3 3 7-7"/>',
    alert:     '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.5M8 10.8v.2"/>',
    more:      '<circle cx="3.5" cy="8" r=".6" fill="currentColor"/><circle cx="8" cy="8" r=".6" fill="currentColor"/><circle cx="12.5" cy="8" r=".6" fill="currentColor"/>',
    snippet:   '<path d="M3 2.5h7l3 3v8H3z"/><path d="M5.5 7.5h5M5.5 10h5"/>',
    close:     '<path d="M4 4l8 8M12 4l-8 8"/>',
    settings:  '<circle cx="8" cy="8" r="2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/>',
    mouse:     '<rect x="4" y="1.8" width="8" height="12.4" rx="4"/><path d="M8 1.8v4.4M4 6.2h8"/>',
    plus:      '<path d="M8 3v10M3 8h10"/>'
  };

  function icon(name, size) {
    const s = size || 16;
    return '<svg class="mf-i" width="' + s + '" height="' + s + '" viewBox="0 0 16 16" fill="none" ' +
      'stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (P[name] || P.none) + '</svg>';
  }

  const DIR_ANGLE = { U: 0, UR: 45, R: 90, DR: 135, D: 180, DL: 225, L: 270, UL: 315 };

  /** Arrow pointing in a gesture direction (fonts render ↙ ↖ inconsistently). */
  function dirIcon(dir, size) {
    const s = size || 16;
    return '<svg class="mf-i" width="' + s + '" height="' + s + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(' +
      (DIR_ANGLE[dir] || 0) + ' 8 8)"><path d="M8 13.5V2.5M3.8 6.7L8 2.5l4.2 4.2"/></g></svg>';
  }

  MF.dirIcon = dirIcon;
  MF.ICON_PATHS = P;
  MF.icon = icon;
})(typeof globalThis !== 'undefined' ? globalThis : this);
