// The weather symbols of SMHI as small pictures (used by the table of the forecast and by the places on the map).

/**
 * The weather symbol of SMHI (1 - 27) as a small picture (SVG, in the colours of the sky, no font needed): the sun, clouds, fog, showers
 * (with the sun behind the cloud), rain, thunder, sleet and snow; one, two or three drops or flakes for light, moderate and heavy.
 */
export function symbolSvg(code, size = 30) {
  const sun = (cx, cy, rays) => {
    let out = `<circle cx="${cx}" cy="${cy}" r="${rays ? 6 : 5}" fill="#f5c431"/>`
    if (rays) for (let a = 0; a < 8; a++) {
      const r = (a * Math.PI) / 4
      out += `<line x1="${(cx + Math.cos(r) * 9).toFixed(1)}" y1="${(cy + Math.sin(r) * 9).toFixed(1)}" x2="${(cx + Math.cos(r) * 12).toFixed(1)}" y2="${(cy + Math.sin(r) * 12).toFixed(1)}" stroke="#f5c431" stroke-width="2" stroke-linecap="round"/>`
    }
    return out
  }
  const cloud = (dx = 0, dy = 0, fill = '#b8c4d2') => `<path transform="translate(${dx} ${dy})" d="M9 24a5 5 0 0 1 0-10 7 7 0 0 1 13.5-1.5A4.5 4.5 0 0 1 23 24z" fill="${fill}" stroke="#7d8da0" stroke-width="1"/>`
  const drops = (n, color = '#3b9cff') => [0, 1, 2].slice(0, n).map((i) => `<line x1="${11 + i * 5}" y1="25.5" x2="${9.5 + i * 5}" y2="30" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`).join('')
  const flakes = (n) => [0, 1, 2].slice(0, n).map((i) => `<circle cx="${11 + i * 5}" cy="28" r="1.8" fill="#fff" stroke="#8fb4d8" stroke-width=".8"/>`).join('')
  const sleet = (n) => drops(Math.ceil(n / 2), '#3b9cff') + [0, 1, 2].slice(0, Math.floor(n / 2)).map((i) => `<circle cx="${19 + i * 4}" cy="28" r="1.8" fill="#fff" stroke="#8fb4d8" stroke-width=".8"/>`).join('')
  const bolt = '<polygon points="15,22 21,22 18,27 22,27 14,33 16,28 12,28" fill="#ffd02e" stroke="#c99a00" stroke-width=".6"/>'
  const fog = [14, 19, 24].map((y, i) => `<line x1="${6 + i}" y1="${y}" x2="${26 - i}" y2="${y}" stroke="#9aa8b8" stroke-width="2" stroke-linecap="round"/>`).join('')
  const n = Number(code)
  let body = ''
  if (n === 1) body = sun(16, 16, true)
  else if (n === 2) body = sun(11, 11, false) + cloud(4, -2)
  else if (n === 3 || n === 4) body = sun(10, 10, false) + cloud(3, 0)
  else if (n === 5) body = cloud(1, 0, '#c9d3df') + cloud(3, 4)
  else if (n === 6) body = cloud(0, 0, '#98a5b4') + cloud(3, 3, '#aab6c4')
  else if (n === 7) body = fog
  else if (n >= 8 && n <= 10) body = sun(9, 9, false) + cloud(4, -2) + drops(n - 7)
  else if (n === 11 || n === 21) body = cloud(0, -3, '#98a5b4') + bolt
  else if (n >= 12 && n <= 14) body = sun(9, 9, false) + cloud(4, -2) + sleet(n - 11)
  else if (n >= 15 && n <= 17) body = sun(9, 9, false) + cloud(4, -2) + flakes(n - 14)
  else if (n >= 18 && n <= 20) body = cloud(0, -2, '#98a5b4') + drops(n - 17)
  else if (n >= 22 && n <= 24) body = cloud(0, -2, '#98a5b4') + sleet(n - 21)
  else if (n >= 25 && n <= 27) body = cloud(0, -2, '#98a5b4') + flakes(n - 24)
  else body = '' // (no symbol: an empty picture)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 34" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`
}
