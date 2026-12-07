// Simple flat drawings for the poster: icons (viewBox 0 0 64 64) and the two boxes. Everything is drawn here, no photos.
export const C = {
  teal: '#0f5c63',
  tealLight: '#d9eeee',
  orange: '#f28c28',
  yellow: '#ffd23f',
  cream: '#fff8ec',
  ink: '#1f2a33',
  wood: '#e3b06b',
  woodDark: '#b9803d',
  green: '#2f9e5b',
  blue: '#3a7bd5',
  red: '#e0524d',
  pink: '#e86f9b',
  grey: '#8a97a3',
  light: '#f3ede2',
}

const svg = (body, view = '0 0 64 64') => `<svg viewBox="${view}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`

export const ICONS = {
  pi: svg(`<rect x="6" y="14" width="52" height="36" rx="4" fill="${C.green}"/><rect x="12" y="20" width="14" height="14" rx="2" fill="#cfd8dc"/><rect x="30" y="22" width="10" height="10" rx="1" fill="#263238"/><rect x="44" y="18" width="10" height="9" rx="1" fill="#b0bec5"/><rect x="44" y="30" width="10" height="9" rx="1" fill="#b0bec5"/>${Array.from({ length: 14 }, (_, i) => `<rect x="${12 + i * 3}" y="43" width="1.8" height="3.4" fill="#ffd23f"/>`).join('')}`),
  sd: svg(`<path d="M18 6h22l8 8v40a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z" fill="${C.blue}"/><rect x="20" y="9" width="3" height="9" fill="#ffd23f"/><rect x="26" y="9" width="3" height="9" fill="#ffd23f"/><rect x="32" y="9" width="3" height="9" fill="#ffd23f"/><rect x="20" y="30" width="24" height="18" rx="2" fill="#fff"/><text x="32" y="43" text-anchor="middle" font-size="9" font-weight="700" fill="${C.blue}" font-family="Arial">SD</text>`),
  plug: svg(`<rect x="20" y="22" width="24" height="22" rx="5" fill="${C.ink}"/><rect x="25" y="10" width="4" height="13" fill="${C.grey}"/><rect x="35" y="10" width="4" height="13" fill="${C.grey}"/><path d="M32 44v6c0 6 8 6 8 12" stroke="${C.ink}" stroke-width="4" fill="none" stroke-linecap="round"/>`),
  speaker: svg(`<rect x="12" y="6" width="40" height="52" rx="7" fill="${C.ink}"/><circle cx="32" cy="22" r="6" fill="${C.grey}"/><circle cx="32" cy="42" r="11" fill="${C.grey}"/><circle cx="32" cy="42" r="5" fill="${C.ink}"/>`),
  wifi: svg(`<path d="M6 24a36 36 0 0 1 52 0" stroke="${C.teal}" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M14 33a24 24 0 0 1 36 0" stroke="${C.teal}" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M22 42a12 12 0 0 1 20 0" stroke="${C.teal}" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="32" cy="52" r="4" fill="${C.teal}"/>`),
  phone: svg(`<rect x="18" y="4" width="28" height="56" rx="6" fill="${C.ink}"/><rect x="21" y="11" width="22" height="38" rx="2" fill="#bfe3e3"/><rect x="24" y="15" width="16" height="4" rx="2" fill="${C.teal}"/><rect x="24" y="22" width="16" height="4" rx="2" fill="${C.orange}"/><rect x="24" y="29" width="10" height="4" rx="2" fill="${C.teal}"/><circle cx="32" cy="55" r="2" fill="${C.grey}"/>`),
  display: svg(`<rect x="4" y="10" width="56" height="40" rx="5" fill="${C.ink}"/><rect x="8" y="14" width="48" height="32" rx="2" fill="#1d3b4a"/><rect x="12" y="18" width="12" height="12" rx="1" fill="${C.orange}"/><rect x="26" y="18" width="12" height="12" rx="1" fill="${C.yellow}"/><rect x="40" y="18" width="12" height="12" rx="1" fill="${C.pink}"/><rect x="12" y="33" width="12" height="9" rx="1" fill="${C.blue}"/><rect x="26" y="33" width="12" height="9" rx="1" fill="${C.green}"/><rect x="26" y="54" width="12" height="3" fill="${C.grey}"/>`),
  nfc: svg(`<rect x="6" y="30" width="38" height="26" rx="3" fill="${C.teal}"/><rect x="11" y="35" width="14" height="16" rx="1" fill="#cfd8dc"/><path d="M38 24a14 14 0 0 1 20-6" stroke="${C.orange}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M34 16a22 22 0 0 1 28-6" stroke="${C.orange}" stroke-width="4" fill="none" stroke-linecap="round" opacity=".6"/><circle cx="36" cy="26" r="3" fill="${C.orange}"/>`),
  tag: svg(`<circle cx="32" cy="32" r="22" fill="${C.pink}"/><circle cx="32" cy="32" r="14" fill="none" stroke="#fff" stroke-width="3" opacity=".9"/><circle cx="32" cy="32" r="7" fill="none" stroke="#fff" stroke-width="3" opacity=".9"/><circle cx="32" cy="32" r="2" fill="#fff"/>`),
  oled: svg(`<rect x="6" y="16" width="52" height="32" rx="3" fill="${C.ink}"/><rect x="9" y="19" width="46" height="26" rx="1" fill="#0b0b0b"/><text x="13" y="29" font-size="7" font-weight="700" fill="#7fd6ff" font-family="Arial">Lied 3/12</text><rect x="13" y="33" width="30" height="3" fill="#7fd6ff"/><rect x="13" y="39" width="18" height="3" fill="#7fd6ff"/>`),
  knob: svg(`<circle cx="32" cy="32" r="24" fill="${C.grey}"/><circle cx="32" cy="32" r="18" fill="${C.ink}"/><rect x="30" y="16" width="4" height="12" rx="2" fill="${C.yellow}"/><path d="M8 32a24 24 0 0 1 4-13" stroke="#fff" stroke-width="2" fill="none" opacity=".5"/>`),
  button: svg(`<circle cx="32" cy="32" r="22" fill="${C.ink}"/><circle cx="32" cy="30" r="16" fill="${C.red}"/><ellipse cx="27" cy="23" rx="6" ry="3" fill="#fff" opacity=".35"/>`),
  battery: svg(`<rect x="6" y="18" width="46" height="28" rx="5" fill="${C.green}"/><rect x="52" y="26" width="6" height="12" rx="2" fill="${C.green}"/><path d="M30 22l-8 12h8l-3 10 10-14h-8z" fill="#fff"/>`),
  fan: svg(`<circle cx="32" cy="32" r="26" fill="${C.light}" stroke="${C.grey}" stroke-width="3"/><g fill="${C.teal}"><path d="M32 32c-2-12 4-18 10-18 2 8-2 15-10 18z"/><path d="M32 32c12-2 18 4 18 10-8 2-15-2-18-10z"/><path d="M32 32c2 12-4 18-10 18-2-8 2-15 10-18z"/><path d="M32 32c-12 2-18-4-18-10 8-2 15 2 18 10z"/></g><circle cx="32" cy="32" r="4" fill="${C.ink}"/>`),
  led: svg(`<rect x="4" y="26" width="56" height="12" rx="6" fill="${C.ink}"/>${['#e0524d', '#f28c28', '#ffd23f', '#2f9e5b', '#3a7bd5', '#8e5bd5'].map((c, i) => `<circle cx="${12 + i * 8}" cy="32" r="3.2" fill="${c}"/>`).join('')}`),
  bluetooth: svg(`<circle cx="32" cy="32" r="26" fill="${C.blue}"/><path d="M24 22l16 12-8 7V23l8 7-16 12" stroke="#fff" stroke-width="3.4" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`),
  cd: svg(`<circle cx="32" cy="32" r="26" fill="#cfd8dc"/><circle cx="32" cy="32" r="26" fill="none" stroke="${C.grey}" stroke-width="2"/><circle cx="32" cy="32" r="10" fill="${C.cream}"/><circle cx="32" cy="32" r="3" fill="${C.grey}"/><path d="M14 22a22 22 0 0 1 16-12" stroke="#fff" stroke-width="3" fill="none" opacity=".8"/>`),
  note: svg(`<path d="M26 12l26-6v34" stroke="${C.ink}" stroke-width="4" fill="none" stroke-linejoin="round"/><path d="M26 12v36" stroke="${C.ink}" stroke-width="4"/><ellipse cx="20" cy="48" rx="9" ry="7" fill="${C.orange}"/><ellipse cx="46" cy="40" rx="9" ry="7" fill="${C.orange}"/>`),
  radio: svg(`<rect x="6" y="20" width="52" height="34" rx="6" fill="${C.blue}"/><circle cx="22" cy="37" r="9" fill="#fff"/><circle cx="22" cy="37" r="4" fill="${C.ink}"/><rect x="36" y="28" width="16" height="4" rx="2" fill="#fff"/><rect x="36" y="36" width="16" height="4" rx="2" fill="#fff" opacity=".7"/><rect x="36" y="44" width="10" height="4" rx="2" fill="#fff" opacity=".7"/><path d="M14 20L44 6" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/>`),
  nas: svg(`<rect x="12" y="8" width="40" height="48" rx="5" fill="${C.ink}"/><rect x="17" y="14" width="30" height="8" rx="2" fill="${C.grey}"/><rect x="17" y="26" width="30" height="8" rx="2" fill="${C.grey}"/><rect x="17" y="38" width="30" height="8" rx="2" fill="${C.grey}"/><circle cx="42" cy="18" r="1.8" fill="#7CFC00"/><circle cx="42" cy="30" r="1.8" fill="#7CFC00"/><circle cx="42" cy="42" r="1.8" fill="${C.orange}"/>`),
  music: svg(`<path d="M18 46a12 12 0 0 1-1-24 16 16 0 0 1 30-3 11 11 0 0 1 1 27z" fill="${C.green}"/><path d="M27 26v16l14-8z" fill="#fff"/>`),
  podcast: svg(`<circle cx="32" cy="28" r="9" fill="${C.pink}"/><path d="M18 30a14 14 0 0 1 28 0" stroke="${C.pink}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M12 30a20 20 0 0 1 40 0" stroke="${C.pink}" stroke-width="4" fill="none" stroke-linecap="round" opacity=".6"/><path d="M28 38h8l2 18h-12z" fill="${C.pink}"/>`),
  house: svg(`<path d="M8 32L32 10l24 22" stroke="${C.teal}" stroke-width="5" fill="none" stroke-linejoin="round" stroke-linecap="round"/><rect x="14" y="30" width="36" height="26" fill="${C.tealLight}" stroke="${C.teal}" stroke-width="4" stroke-linejoin="round"/><rect x="27" y="40" width="10" height="16" fill="${C.teal}"/>`),
  shield: svg(`<path d="M32 6l22 8v16c0 14-9 24-22 28C19 54 10 44 10 30V14z" fill="${C.teal}"/><path d="M22 32l8 8 14-16" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
  clock: svg(`<circle cx="32" cy="32" r="26" fill="${C.cream}" stroke="${C.orange}" stroke-width="5"/><path d="M32 16v17l11 7" stroke="${C.ink}" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
  volume: svg(`<path d="M8 24h12l14-12v40L20 40H8z" fill="${C.ink}"/><path d="M42 22a14 14 0 0 1 0 20M48 14a24 24 0 0 1 0 36" stroke="${C.orange}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`),
  printer: svg(`<rect x="10" y="38" width="44" height="18" rx="3" fill="${C.ink}"/><rect x="14" y="20" width="36" height="22" fill="${C.cream}" stroke="${C.ink}" stroke-width="3"/><rect x="20" y="8" width="24" height="12" fill="${C.orange}"/><rect x="18" y="46" width="28" height="4" rx="2" fill="${C.grey}"/>`),
  people: svg(`<circle cx="22" cy="20" r="9" fill="${C.orange}"/><path d="M6 52c0-12 7-18 16-18s16 6 16 18z" fill="${C.orange}"/><circle cx="44" cy="24" r="8" fill="${C.teal}"/><path d="M30 54c0-10 6-16 14-16s14 6 14 16z" fill="${C.teal}"/>`),
  check: svg(`<circle cx="32" cy="32" r="26" fill="${C.green}"/><path d="M19 33l9 9 17-19" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
  heart: svg(`<path d="M32 56C10 40 6 26 12 18c6-8 16-6 20 2 4-8 14-10 20-2 6 8 2 22-20 38z" fill="${C.red}"/>`),
}

// The box with a touch display: a wooden body, the screen with album covers, a finger that taps one cover.
export const BOX_SCREEN = svg(`
  <rect x="14" y="20" width="372" height="262" rx="26" fill="${C.woodDark}"/>
  <rect x="10" y="12" width="372" height="262" rx="26" fill="${C.wood}"/>
  <rect x="36" y="32" width="320" height="196" rx="12" fill="${C.ink}"/>
  <rect x="44" y="40" width="304" height="180" rx="8" fill="#1b3442"/>
  <rect x="58" y="54" width="82" height="82" rx="8" fill="${C.orange}"/><circle cx="99" cy="95" r="22" fill="${C.yellow}"/>
  <rect x="155" y="54" width="82" height="82" rx="8" fill="${C.green}"/><path d="M170 124l25-50 25 50z" fill="#d9f2e2"/>
  <rect x="252" y="54" width="82" height="82" rx="8" fill="${C.pink}"/><circle cx="293" cy="86" r="10" fill="#fff"/><rect x="273" y="104" width="40" height="16" rx="8" fill="#fff"/>
  <rect x="58" y="148" width="82" height="62" rx="8" fill="${C.blue}"/><path d="M70 196c10-24 28-24 40-8 8 10 18 8 24-4" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>
  <rect x="155" y="148" width="82" height="62" rx="8" fill="${C.red}"/><circle cx="196" cy="179" r="16" fill="#ffe0dc"/>
  <rect x="252" y="148" width="82" height="62" rx="8" fill="#8e5bd5"/><path d="M266 196l26-36 26 36z" fill="#e8dcff"/>
  <g fill="#7a5426">${Array.from({ length: 6 }, (_, i) => `<circle cx="${70 + i * 10}" cy="254" r="3.2"/>`).join('')}${Array.from({ length: 6 }, (_, i) => `<circle cx="${270 + i * 10}" cy="254" r="3.2"/>`).join('')}</g>
  <g transform="translate(224 112)">
    <circle cx="14" cy="14" r="26" fill="#fff" opacity=".35"/><circle cx="14" cy="14" r="16" fill="#fff" opacity=".35"/>
    <path d="M6 10c0-6 10-6 10 0v28l8-4c8-3 12 4 6 8l-14 14c-6 4-14 4-18-2L-4 40c-2-4 0-8 4-6l6 4z" fill="#f6c9a0" stroke="#7a5426" stroke-width="2.5" stroke-linejoin="round"/>
  </g>
`, '0 0 396 290')

// The box with NFC reader, small OLED, two knobs, three buttons: a figure stands on the reader.
export const BOX_NFC = svg(`
  <rect x="14" y="116" width="372" height="170" rx="24" fill="#0a4045"/>
  <rect x="10" y="108" width="372" height="170" rx="24" fill="${C.teal}"/>
  <ellipse cx="196" cy="108" rx="96" ry="16" fill="#0a4045"/>
  <ellipse cx="196" cy="104" rx="96" ry="16" fill="#1c7c85"/>
  <ellipse cx="196" cy="104" rx="70" ry="10" fill="none" stroke="${C.yellow}" stroke-width="3" stroke-dasharray="6 6"/>
  <!-- the figure -->
  <g transform="translate(196 26)">
    <ellipse cx="0" cy="74" rx="34" ry="8" fill="#000" opacity=".18"/>
    <ellipse cx="0" cy="56" rx="28" ry="26" fill="${C.orange}"/>
    <circle cx="0" cy="22" r="22" fill="${C.orange}"/>
    <circle cx="-18" cy="6" r="9" fill="${C.orange}"/><circle cx="18" cy="6" r="9" fill="${C.orange}"/>
    <circle cx="-18" cy="6" r="4.5" fill="#f9c58a"/><circle cx="18" cy="6" r="4.5" fill="#f9c58a"/>
    <ellipse cx="0" cy="30" rx="10" ry="8" fill="#f9c58a"/><circle cx="-8" cy="20" r="3" fill="${C.ink}"/><circle cx="8" cy="20" r="3" fill="${C.ink}"/><ellipse cx="0" cy="27" rx="3.5" ry="2.6" fill="${C.ink}"/>
    <ellipse cx="0" cy="58" rx="14" ry="16" fill="#f9c58a"/>
  </g>
  <g fill="none" stroke="${C.yellow}" stroke-width="4" stroke-linecap="round" opacity=".9"><path d="M262 66a30 30 0 0 1 16 20"/><path d="M276 54a46 46 0 0 1 24 32" opacity=".6"/><path d="M130 66a30 30 0 0 0-16 20"/><path d="M116 54a46 46 0 0 0-24 32" opacity=".6"/></g>
  <!-- the little display -->
  <rect x="124" y="140" width="148" height="62" rx="8" fill="${C.ink}"/>
  <rect x="130" y="146" width="136" height="50" rx="4" fill="#06090c"/>
  <text x="138" y="165" font-size="14" font-weight="700" fill="#7fd6ff" font-family="Arial">Käpt'n Blaubär</text>
  <rect x="138" y="173" width="104" height="5" rx="2" fill="#7fd6ff" opacity=".7"/><rect x="138" y="173" width="58" height="5" rx="2" fill="#7fd6ff"/>
  <text x="138" y="191" font-size="10" fill="#7fd6ff" font-family="Arial">Lied 3/12 · Lautstärke 8</text>
  <!-- two knobs -->
  <g><circle cx="70" cy="172" r="30" fill="#0a4045"/><circle cx="70" cy="168" r="28" fill="${C.grey}"/><circle cx="70" cy="168" r="21" fill="${C.ink}"/><rect x="67.5" y="150" width="5" height="13" rx="2.5" fill="${C.yellow}"/></g>
  <g><circle cx="326" cy="172" r="30" fill="#0a4045"/><circle cx="326" cy="168" r="28" fill="${C.grey}"/><circle cx="326" cy="168" r="21" fill="${C.ink}"/><rect x="323.5" y="150" width="5" height="13" rx="2.5" fill="${C.yellow}" transform="rotate(40 326 168)"/></g>
  <!-- three buttons -->
  ${[150, 198, 246].map((x, i) => `<g><circle cx="${x}" cy="236" r="15" fill="#0a4045"/><circle cx="${x}" cy="233" r="13" fill="${[C.red, C.yellow, C.green][i]}"/></g>`).join('')}
  <g fill="#fff" opacity=".9"><path d="M146 228v10l9-5z"/><path d="M193 228h4v10h-4zM200 228h4v10h-4z"/><path d="M251 228v10l-9-5z"/></g>
  <g fill="#0a4045">${Array.from({ length: 5 }, (_, i) => `<circle cx="${40 + i * 12}" cy="262" r="3"/>`).join('')}${Array.from({ length: 5 }, (_, i) => `<circle cx="${300 + i * 12}" cy="262" r="3"/>`).join('')}</g>
`, '0 0 396 290')

// Arrow for the little flow charts.
export const ARROW = svg(`<path d="M6 32h40M34 18l16 14-16 14" stroke="${C.orange}" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`)
