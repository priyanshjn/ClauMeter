// Shared by the widget and the settings window.

const ACCENTS = [
  { id: 'classic', name: 'Classic', color: '#d1824f' }, // original look: orange icons, green/yellow bars
  { id: 'purple', name: 'Purple', color: '#9d7cf0' },
  { id: 'blue', name: 'Blue', color: '#5b9cf0' },
  { id: 'green', name: 'Green', color: '#6fbf7a' },
  { id: 'orange', name: 'Orange', color: '#e08a4f' },
  { id: 'red', name: 'Red', color: '#e5625c' },
  { id: 'pink', name: 'Pink', color: '#e879b9' },
  { id: 'cyan', name: 'Cyan', color: '#4cc9d6' },
  { id: 'white', name: 'White', color: '#f4f1ee' },
];

// accent is 'classic' or a #rrggbb color.
function applyAccent(accent) {
  const root = document.documentElement.style;
  if (accent === 'classic') {
    root.setProperty('--accent', '#d1824f');
    root.setProperty('--bar-1', '#7fa877');
    root.setProperty('--bar-2', '#e2b65c');
  } else {
    root.setProperty('--accent', accent);
    root.setProperty('--bar-1', accent);
    root.setProperty('--bar-2', `color-mix(in srgb, ${accent} 62%, #ffffff)`);
  }
}

// Reports the panel's size (incl. body padding) so the window wraps it exactly.
function fitToPanel(panel) {
  const r = panel.getBoundingClientRect();
  const pad = parseFloat(getComputedStyle(document.body).paddingLeft) || 0;
  window.claumeter.fitWindow(r.right + pad, r.bottom + pad);
}
