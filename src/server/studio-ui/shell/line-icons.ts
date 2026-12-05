// Line icons drawn in the canvas: 24-unit box, stroke 1.8 unless listed below, no caps or joins set.
// Play is the one filled shape. Paths are copied from the canvas files unchanged.
export const LINE_ICONS: Record<string, string> = {
  board: '<rect x="3" y="3" width="8" height="8" rx="2"></rect><rect x="13" y="3" width="8" height="5" rx="2"></rect><rect x="13" y="10" width="8" height="11" rx="2"></rect><rect x="3" y="13" width="8" height="8" rx="2"></rect>',
  team: '<circle cx="9" cy="8" r="3.5"></circle><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"></path><circle cx="17.5" cy="9" r="2.5"></circle><path d="M17 14.5c2.4.2 4 1.8 4.5 4.5"></path>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"></path><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"></path>',
  check: '<path d="M4 12.5l5 5L20 6.5"></path>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"></path>',
  chat: '<path d="M4 5h16v11H8l-4 4z"></path><path d="M8 9h8M8 12h5"></path>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"></rect><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"></path>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"></path><circle cx="16" cy="7" r="2"></circle><circle cx="10" cy="17" r="2"></circle>',
  alert: '<circle cx="12" cy="12" r="9"></circle><path d="M12 8v5M12 16v.5"></path>',
  pause: '<path d="M8 5v14M16 5v14"></path>',
  play: '<path d="M7 4.5v15l12-7.5z"></path>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path>',
  send: '<path d="M4 12l16-8-6 16-2-7z"></path>',
};

// Names the canvas draws as a solid shape instead of an outline.
export const FILLED_LINE_ICONS = ['play'];

// Icons the canvas strokes at 2 instead of 1.8.
export const LINE_ICON_WIDTHS: Record<string, number> = { pause: 2, send: 2, lock: 2 };
