// Builds plakat.html: four A3 pages that present the MuPiBox to people without technical knowledge.
//   node docs/vorstellung-a3/build.mjs        (then print to PDF, see make-pdf.mjs)
// The QR codes come from the `qrcode` package of src/backend-api.
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { ARROW, BOX_NFC, BOX_SCREEN, C, ICONS } from './icons.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(here, '../../src/backend-api/package.json'))
const QRCode = require('qrcode')

const LINKS = {
  site: 'https://mupibox.de',
  showroom: 'https://mupibox.de/showroom/',
  print3d: 'https://app.sketchup.com/app?3dwid=f501f0c4-a215-42a8-973a-faea2d17bc3b',
  github: 'https://github.com/splitti/MuPiBox',
}
const qr = {}
for (const [key, url] of Object.entries(LINKS)) qr[key] = await QRCode.toString(url, { type: 'svg', margin: 0, color: { dark: C.ink, light: '#ffffff' } })

const icon = (name, cls = '') => `<span class="icon ${cls}">${ICONS[name]}</span>`
const qrBox = (key, label, url) => `<div class="qr"><div class="qr-code">${qr[key]}</div><div class="qr-text"><strong>${label}</strong><span>${url}</span></div></div>`
const footer = (n) => `<footer><span>MuPiBox – der selbstgebaute Musik- und Hörspielplayer</span><span>mupibox.de</span><span>Seite ${n} von 4</span></footer>`

const css = `
@page { size: 297mm 420mm; margin: 0 }
* { box-sizing: border-box; margin: 0; padding: 0 }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact }
body { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: ${C.ink}; background: #888; font-size: 16pt; line-height: 1.34 }
.page { width: 297mm; height: 420mm; background: ${C.cream}; position: relative; overflow: hidden; page-break-after: always; display: flex; flex-direction: column; margin: 0 auto }
.page:last-child { page-break-after: auto }
.icon { display: inline-block; width: 1em; height: 1em; flex: none }
.icon svg { width: 100%; height: 100%; display: block }
h1, h2, h3 { line-height: 1.1; font-weight: 800; letter-spacing: -.01em }
.band { background: ${C.teal}; color: #fff; padding: 9mm 16mm 7mm; position: relative }
.band .kicker { font-size: 15pt; letter-spacing: .12em; text-transform: uppercase; color: ${C.yellow}; font-weight: 700 }
.band h1 { font-size: 48pt; margin-top: 1mm }
.band p { font-size: 18pt; margin-top: 2mm; max-width: 240mm; opacity: .95 }
.body { flex: 1; padding: 8mm 16mm 6mm; display: flex; flex-direction: column; gap: 5mm; min-height: 0; justify-content: space-between }
footer { flex: none; display: flex; justify-content: space-between; padding: 5mm 16mm; background: ${C.ink}; color: #cfd8dc; font-size: 12.5pt }
.row { display: flex; gap: 9mm }
.grow { flex: 1; min-width: 0 }
.card { background: #fff; border-radius: 7mm; padding: 5.5mm 7mm; box-shadow: 0 1.2mm 0 rgba(0,0,0,.08) }
.card h2 { font-size: 24pt; display: flex; align-items: center; gap: 4mm; margin-bottom: 2.5mm }
.card h2 .icon { font-size: 30pt }
.card h3 { font-size: 19pt; margin-bottom: 2mm }
.lead { font-size: 18.5pt; line-height: 1.3 }
.tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5mm }
.tile { background: #fff; border-radius: 6mm; padding: 4mm 3mm; text-align: center; box-shadow: 0 1.2mm 0 rgba(0,0,0,.08) }
.tile .icon { font-size: 42pt; margin-bottom: 1.5mm }
.tile strong { display: block; font-size: 16pt; line-height: 1.15; margin-bottom: 1.5mm }
.tile span.t { font-size: 13pt; line-height: 1.3; display: block; opacity: .85 }
.steps { display: flex; gap: 4mm; align-items: stretch }
.step { flex: 1; background: #fff; border-radius: 6mm; padding: 4mm 3mm; text-align: center; box-shadow: 0 1.2mm 0 rgba(0,0,0,.08) }
.step .icon { font-size: 36pt; margin-bottom: 1mm }
.step .n { width: 13mm; height: 13mm; border-radius: 50%; background: ${C.orange}; color: #fff; font-weight: 800; font-size: 22pt; display: inline-flex; align-items: center; justify-content: center; margin-bottom: 2mm }
.step strong { display: block; font-size: 15.5pt; line-height: 1.15; margin-bottom: 1mm }
.step span.t { font-size: 13pt; line-height: 1.25; display: block }
.arrow { width: 11mm; flex: none; align-self: center }
.list { list-style: none }
.list li { padding-left: 8mm; position: relative; margin-bottom: 1.6mm }
.list li::before { content: ''; position: absolute; left: 0; top: 2mm; width: 4.4mm; height: 4.4mm; border-radius: 50%; background: ${C.orange} }
.list.tick li::before { background: ${C.green} }
.pill { display: inline-block; background: ${C.yellow}; color: ${C.ink}; font-weight: 800; border-radius: 50mm; padding: 1mm 5mm; font-size: 14pt }
.ph { border: 1.2mm dashed ${C.grey}; border-radius: 6mm; background: repeating-linear-gradient(45deg, #faf5ea, #faf5ea 4mm, #f3ecdc 4mm, #f3ecdc 8mm); display: flex; align-items: center; justify-content: center; text-align: center; color: #6b7783; font-size: 14pt; padding: 4mm }
.small { font-size: 14pt; line-height: 1.3 }
.note { background: ${C.yellow}; border-radius: 6mm; padding: 4.5mm 7mm; font-size: 15.5pt; line-height: 1.3 }
.note strong { font-weight: 800 }
.qr { display: flex; align-items: center; gap: 5mm }
.qr-code { width: 29mm; height: 29mm; background: #fff; padding: 2.2mm; border-radius: 3mm; flex: none; border: .5mm solid #d7d0c0 }
.qr-code svg { width: 100%; height: 100%; display: block }
.qr-text strong { display: block; font-size: 17pt }
.qr-text span { font-size: 12.5pt; word-break: break-all; display: block; line-height: 1.25; opacity: .85 }
table { border-collapse: collapse; width: 100% }
th, td { padding: 2.2mm 4mm; text-align: left; vertical-align: middle }
th { font-size: 14pt }
td { font-size: 14pt; border-top: .4mm solid #e3dccb }
td.c, th.c { text-align: center }
.dot { display: inline-block; width: 6.5mm; height: 6.5mm; border-radius: 50%; vertical-align: middle }
.dot.must { background: ${C.green} }
.dot.opt { background: #fff; border: 1.1mm solid ${C.orange} }
.dot.none { background: transparent; color: #aaa; text-align: center; line-height: 6mm; font-weight: 700 }
.legend { display: flex; gap: 8mm; font-size: 14pt; margin-bottom: 3mm; align-items: center }
.bigart { width: 100% }
.bigart svg { width: 100%; display: block }
.cols2 { display: grid; grid-template-columns: 1fr 1fr; gap: 9mm }
.parts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm 5mm }
.part { display: flex; gap: 3.5mm; align-items: flex-start }
.part .icon { font-size: 30pt; margin-top: .5mm }
.part strong { display: block; font-size: 15pt; line-height: 1.15 }
.part span.t { font-size: 13pt; line-height: 1.28; display: block; opacity: .85 }
.variant { border-radius: 8mm; padding: 6mm 7mm; color: #fff; flex: 1; display: flex; flex-direction: column; gap: 4mm }
.variant h2 { font-size: 26pt; white-space: nowrap }
.variant .sub { font-size: 16pt; opacity: .95 }
.variant.a { background: ${C.blue} }
.variant.b { background: ${C.teal} }
.variant .art { background: rgba(255,255,255,.14); border-radius: 6mm; padding: 1mm 16mm }
.variant ul.list li::before { background: ${C.yellow} }
.variant .tag { align-self: flex-start }
`

const page1 = `
<section class="page">
  <div class="band">
    <div class="kicker">Selbst gebaut · offen für alle · für Kinder</div>
    <h1>Die MuPiBox</h1>
    <p>Der selbstgebaute Musik- und Hörspielplayer für Kinder. Cover antippen oder Figur auflegen, und schon läuft das Lieblings-Hörspiel.</p>
  </div>
  <div class="body">
    <div class="row" style="align-items:center">
      <div style="flex:.9"><div class="bigart">${BOX_SCREEN}</div></div>
      <div style="flex:1.1">
        <h2 style="font-size:27pt;margin-bottom:3mm">Was ist das?</h2>
        <p class="lead">Die MuPiBox ist ein kleiner Computer (ein <strong>Raspberry Pi</strong>, so groß wie eine Kreditkarte) in einem Gehäuse, mit Lautsprecher. Du baust sie selbst, gern gemeinsam mit dem Kind oder mit Hilfe.</p>
        <p class="lead" style="margin-top:3mm">Die Software dazu ist <strong>kostenlos</strong> und <strong>offen für alle</strong> (Open Source), gepflegt von einer Gemeinschaft aus Bastlerinnen und Bastlern.</p>
      </div>
    </div>

    <div>
      <h2 style="font-size:25pt;margin-bottom:3mm">Was kann sie abspielen?</h2>
      <div class="tiles">
        <div class="tile">${icon('note')}<strong>Eigene Hörspiele und Musik</strong><span class="t">Dateien, die du auf die Speicherkarte der Box legst</span></div>
        <div class="tile">${icon('music')}<strong>Spotify</strong><span class="t">Alben, Playlists, Hörbücher, mit deinem eigenen Konto</span></div>
        <div class="tile">${icon('radio')}<strong>Radio und Podcasts</strong><span class="t">Radiosender und Podcasts aus dem Internet</span></div>
        <div class="tile">${icon('nas')}<strong>Heimnetz-Speicher</strong><span class="t">Medien, die zu Hause auf einem Netzwerkspeicher liegen</span></div>
      </div>
    </div>

    <div class="row">
      <div class="card grow">
        <h2>${icon('heart')} Für das Kind</h2>
        <ul class="list">
          <li>Cover antippen oder Figur auflegen – <strong>es spielt</strong>.</li>
          <li>Das Kind sieht nur seine Hörspiele und Lieder, mit großen Bildern.</li>
          <li>Das Kind kann <strong>nichts verstellen</strong>: Die Einstellungen sind den Eltern vorbehalten.</li>
        </ul>
      </div>
      <div class="card grow">
        <h2>${icon('shield')} Für die Eltern</h2>
        <ul class="list tick">
          <li><strong>Höchstlautstärke</strong> einstellen (Hörschutz).</li>
          <li><strong>Hörzeit</strong> pro Tag und <strong>Ruhezeiten</strong>, zum Beispiel nachts.</li>
          <li>Einrichten per <strong>Handy oder Computer</strong>, im Browser, im eigenen WLAN.</li>
          <li>Die Box schaltet sich nach einer einstellbaren Zeit ohne Musik <strong>von selbst aus</strong>.</li>
        </ul>
      </div>
    </div>

    <div class="note"><strong>Wichtig zu wissen:</strong> Die MuPiBox bringt keine Hörspiele und keine Musik mit. Die Inhalte bringst du selbst mit: eigene Dateien oder ein eigenes Spotify-Konto.</div>
  </div>
  ${footer(1)}
</section>`

const page2 = `
<section class="page">
  <div class="band">
    <div class="kicker">Zwei Wege zur eigenen Box</div>
    <h1>Bildschirm oder Figuren?</h1>
    <p>Die MuPiBox gibt es in zwei Bauweisen. Beide spielen dieselben Inhalte, nur die Bedienung ist anders.</p>
  </div>
  <div class="body">
    <div class="row" style="align-items:stretch">
      <div class="variant a">
        <h2>Die Bildschirm-Box</h2>
        <div class="sub">Das Kind tippt auf das Cover.</div>
        <div class="art">${BOX_SCREEN}</div>
        <ul class="list">
          <li>Ein <strong>7-Zoll-Touch-Bildschirm</strong> zeigt Cover und Knöpfe.</li>
          <li>Du siehst auf einen Blick, <strong>was es alles gibt</strong>.</li>
          <li>Gut für Kinder, die schon Bilder und Cover erkennen.</li>
        </ul>
      </div>
      <div class="variant b">
        <h2>Die Figuren-Box (NFC)</h2>
        <div class="sub">Das Kind legt eine Figur auf.</div>
        <div class="art">${BOX_NFC}</div>
        <ul class="list">
          <li>Figur, Karte oder Sticker mit <strong>NFC-Chip</strong> auflegen – das Hörspiel startet.</li>
          <li><strong>Kein Bildschirm nötig:</strong> Ein kleines <strong>OLED-Display</strong> zeigt, was läuft.</li>
          <li><strong>Zwei Drehregler</strong> und <strong>drei Taster</strong> für Lautstärke, Titel und Album.</li>
          <li>Gut für kleine Kinder, die noch nicht lesen können.</li>
        </ul>
      </div>
    </div>

    <div class="card">
      <h2>${icon('tag')} So bringst du eine Figur zum Spielen</h2>
      <div class="steps">
        <div class="step"><div class="n">1</div><strong>Hörspiel wählen</strong><span class="t">Auf dem Handy in der MuPiBox-App</span></div>
        <div class="arrow">${ARROW}</div>
        <div class="step"><div class="n">2</div><strong>Figur auflegen</strong><span class="t">Die Box merkt sich die Figur</span></div>
        <div class="arrow">${ARROW}</div>
        <div class="step"><div class="n">3</div><strong>Fertig</strong><span class="t">Ab jetzt startet die Figur dieses Hörspiel</span></div>
      </div>
      <p class="small" style="margin-top:3mm">Wie sich die Box beim <strong>Abnehmen</strong> der Figur verhält (zum Beispiel pausieren), stellst du in der App ein.</p>
    </div>

    <div class="card">
      <table>
        <tr><th></th><th>Bildschirm-Box</th><th>Figuren-Box (NFC)</th></tr>
        <tr><td><strong>Bedient mit</strong></td><td>Tippen auf dem Bildschirm</td><td>Figuren auflegen, Drehregler, Taster</td></tr>
        <tr><td><strong>Zeigt an</strong></td><td>Cover und Titel auf dem großen Bildschirm</td><td>Titel und Lautstärke auf dem kleinen OLED</td></tr>
        <tr><td><strong>Bauaufwand</strong></td><td>Geringer: Bildschirm anschließen</td><td>Höher: Leser, Anzeige, Regler und Taster verkabeln</td></tr>
      </table>
    </div>
  </div>
  ${footer(2)}
</section>`

const page3 = `
<section class="page">
  <div class="band">
    <div class="kicker">Die Einkaufsseite</div>
    <h1>Was brauche ich?</h1>
    <p>Ein paar Teile braucht jede MuPiBox. Alles andere ist freiwillig, und du entscheidest, wie viel du bauen möchtest.</p>
  </div>
  <div class="body">
    <div>
      <h2 style="font-size:27pt;margin-bottom:4mm">Das braucht jede MuPiBox</h2>
      <div class="parts" style="grid-template-columns:repeat(5,1fr);gap:4mm">
        <div class="tile">${icon('pi')}<strong>Raspberry Pi</strong><span class="t">der „Kopf“: ein Mini-Computer</span></div>
        <div class="tile">${icon('sd')}<strong>Speicherkarte</strong><span class="t">das „Gedächtnis“ für System und eigene Hörspiele</span></div>
        <div class="tile">${icon('plug')}<strong>Strom</strong><span class="t">ein Netzteil, oder ein Akku</span></div>
        <div class="tile">${icon('speaker')}<strong>Ton</strong><span class="t">Lautsprecher mit Verstärker (oder Bluetooth)</span></div>
        <div class="tile">${icon('wifi')}<strong>WLAN</strong><span class="t">zu Hause, plus ein Handy zum Einrichten</span></div>
      </div>
    </div>

    <div class="row" style="align-items:stretch">
      <div class="card grow" style="border-top:3mm solid ${C.blue}">
        <h2>Dazu: Bildschirm-Box</h2>
        <div class="parts" style="grid-template-columns:1fr">
          <div class="part">${icon('display')}<div><strong>7-Zoll-Touch-Bildschirm</strong><span class="t">zeigt die Cover (übliche Auflösung: 800 × 480 Bildpunkte)</span></div></div>
          <div class="part">${icon('knob')}<div><strong>Drehregler und Taster</strong><span class="t">freiwillig: für Lautstärke und Titelwahl, zusätzlich zum Bildschirm</span></div></div>
        </div>
      </div>
      <div class="card grow" style="border-top:3mm solid ${C.teal}">
        <h2>Dazu: Figuren-Box</h2>
        <div class="parts" style="grid-template-columns:1fr 1fr">
          <div class="part">${icon('nfc')}<div><strong>NFC-Leser</strong><span class="t">PN5180, liest die Figuren</span></div></div>
          <div class="part">${icon('tag')}<div><strong>NFC-Chips</strong><span class="t">Figuren, Karten oder Sticker</span></div></div>
          <div class="part">${icon('oled')}<div><strong>OLED-Display</strong><span class="t">zeigt, was läuft</span></div></div>
          <div class="part">${icon('knob')}<div><strong>2 Drehregler</strong><span class="t">Lautstärke und Album</span></div></div>
          <div class="part">${icon('button')}<div><strong>3 Taster</strong><span class="t">zum Beispiel Pause, vor, zurück</span></div></div>
        </div>
      </div>
    </div>

    <div class="card">
      <h2>${icon('house')} So hängt alles zusammen</h2>
      <div class="steps">
        <div class="step">${icon('phone')}<strong>Handy</strong><span class="t">Eltern richten alles im WLAN ein</span></div>
        <div class="arrow">${ARROW}</div>
        <div class="step">${icon('tag')}<strong>Bedienung</strong><span class="t">Bildschirm antippen oder Figur auflegen</span></div>
        <div class="arrow">${ARROW}</div>
        <div class="step">${icon('pi')}<strong>Raspberry Pi</strong><span class="t">findet das Hörspiel und spielt es ab</span></div>
        <div class="arrow">${ARROW}</div>
        <div class="step">${icon('speaker')}<strong>Lautsprecher</strong><span class="t">oder ein Bluetooth-Lautsprecher</span></div>
      </div>
    </div>

    <div class="card">
      <h2>${icon('check')} Freiwillig: Das kann man dazubauen</h2>
      <div class="parts">
        <div class="part">${icon('battery')}<div><strong>Akku (MuPiHAT)</strong><span class="t">ohne Steckdose, mit Ladestand</span></div></div>
        <div class="part">${icon('plug')}<div><strong>Ein/Aus-Schalter</strong><span class="t">sauberes An- und Ausschalten</span></div></div>
        <div class="part">${icon('fan')}<div><strong>Lüfter</strong><span class="t">kühlt, wenn es nötig wird</span></div></div>
        <div class="part">${icon('bluetooth')}<div><strong>Bluetooth</strong><span class="t">Kopfhörer, Lautsprecher</span></div></div>
        <div class="part">${icon('led')}<div><strong>Leuchtstreifen</strong><span class="t">Lichteffekte zur Musik</span></div></div>
        <div class="part">${icon('cd')}<div><strong>CD-Laufwerk</strong><span class="t">Audio-CDs per USB abspielen</span></div></div>
      </div>
    </div>

    <div class="note">
      <div class="row" style="align-items:center;gap:6mm">
        <div style="font-size:38pt">${icon('bluetooth')}</div>
        <div><strong>Du hast schon einen Bluetooth-Lautsprecher?</strong> Dann brauchst du <strong>keinen eigenen Lautsprecher und keinen Verstärker</strong>. Er wird einmal mit der Box gekoppelt, wie bei einem Handy. Es bleiben Raspberry Pi, Speicherkarte, Netzteil und der Bildschirm oder die NFC-Teile.</div>
      </div>
    </div>

  </div>
  ${footer(3)}
</section>`

const page4 = `
<section class="page">
  <div class="band">
    <div class="kicker">Mitmachen</div>
    <h1>So fängst du an</h1>
    <p>Du musst kein Technik-Profi sein. Mit Geduld und ein wenig Hilfe gelingt der Bau, und es gibt eine freundliche Gemeinschaft.</p>
  </div>
  <div class="body">
    <div class="steps">
      <div class="step"><div class="n">1</div><strong>Bauweise wählen</strong><span class="t">Bildschirm oder Figuren</span></div>
      <div class="arrow">${ARROW}</div>
      <div class="step"><div class="n">2</div><strong>Teile besorgen</strong><span class="t">Einkaufsliste auf mupibox.de</span></div>
      <div class="arrow">${ARROW}</div>
      <div class="step"><div class="n">3</div><strong>Gehäuse bauen</strong><span class="t">selbst bauen oder mit dem 3D-Drucker</span></div>
      <div class="arrow">${ARROW}</div>
      <div class="step"><div class="n">4</div><strong>Software aufspielen</strong><span class="t">Anleitung auf mupibox.de</span></div>
      <div class="arrow">${ARROW}</div>
      <div class="step"><div class="n">5</div><strong>Einrichten</strong><span class="t">am Handy: Inhalte, Zeiten, Figuren</span></div>
    </div>

    <div class="card">
      <h2>${icon('house')} Das Gehäuse: Ideen und fertige Modelle</h2>
      <div class="row" style="align-items:stretch">
        <div class="grow">
          <h3>Ideen von anderen Bastlern</h3>
          <p>Im <strong>Showroom</strong> von mupibox.de zeigen Bastlerinnen und Bastler ihre eigenen Boxen: aus Holz, aus Kunststoff, bunt oder schlicht. Schau dir an, was dir gefällt.</p>
          <div style="margin-top:4mm">${qrBox('showroom', 'Showroom ansehen', 'mupibox.de/showroom')}</div>
        </div>
        <div class="grow">
          <h3>${icon('printer')} Zum Selberdrucken (3D-Drucker)</h3>
          <p>Es gibt <strong>fertige Modelle</strong>, die du mit einem 3D-Drucker ausdrucken kannst. Kein Drucker zu Hause? Frag nach: Viele Bibliotheken, Schulen, Werkstätten und Repair-Cafés haben einen.</p>
          <div style="margin-top:4mm">${qrBox('print3d', 'Modelle bei SketchUp', 'app.sketchup.com')}</div>
        </div>
      </div>
      <div class="row" style="gap:6mm;margin-top:5mm">
        <div class="ph grow" style="height:26mm">Platz für Foto:<br>eigene Box im Gehäuse</div>
        <div class="ph grow" style="height:26mm">Platz für Foto:<br>Box von innen</div>
        <div class="ph grow" style="height:26mm">Platz für Foto:<br>Box mit Kind beim Hören</div>
      </div>
    </div>

    <div class="row" style="align-items:stretch">
      <div class="card grow">
        <h2>${icon('people')} Wo gibt es Hilfe?</h2>
        <ul class="list">
          <li>Auf <strong>mupibox.de</strong> gibt es Anleitungen und die Einkaufsliste.</li>
          <li>Die Software ist offen und liegt auf <strong>GitHub</strong>.</li>
          <li>Bau die Box <strong>gemeinsam</strong> mit jemandem, der schon einmal gebastelt hat.</li>
        </ul>
        <div style="margin-top:3mm">${qrBox('site', 'Projektseite', 'mupibox.de')}</div>
      </div>
      <div class="card grow">
        <h2>${icon('clock')} Gut zu wissen</h2>
        <ul class="list tick">
          <li>Die <strong>Software ist kostenlos</strong>. Du bezahlst nur die Teile.</li>
          <li>Hörspiele und Musik bringst du <strong>selbst mit</strong>.</li>
          <li>Plane dir <strong>Zeit und Ruhe</strong> für den Bau ein.</li>
                  </ul>
        <div style="margin-top:3mm">${qrBox('github', 'Software auf GitHub', 'github.com/splitti/MuPiBox')}</div>
      </div>
    </div>

    <div class="note" style="display:flex;justify-content:space-between;align-items:center;gap:6mm">
      <div><strong>Fragen zur MuPiBox?</strong> Sprich uns hier vor Ort an oder schreib uns:</div>
      <div style="flex:1;border-bottom:.6mm solid ${C.ink};height:9mm;max-width:130mm"></div>
    </div>
  </div>
  ${footer(4)}
</section>`

const html = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><title>MuPiBox – Vorstellung (4 Seiten A3)</title><style>${css}</style></head>
<body>
${page1}
${page2}
${page3}
${page4}
<script>
// ?p=2 shows only page 2 (for checking one page as a picture)
const only = new URLSearchParams(location.search).get('p')
if (only) document.querySelectorAll('.page').forEach((el, i) => { if (String(i + 1) !== only) el.remove() })
</script>
</body></html>`

writeFileSync(path.join(here, 'plakat.html'), html, 'utf8')
console.log('plakat.html', html.length)
