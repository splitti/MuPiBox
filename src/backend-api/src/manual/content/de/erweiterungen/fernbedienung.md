# Bluetooth-Fernbedienung

![Die Bluetooth-Fernbedienung mit ihren Tasten: Lauter, Leiser, Weiter, Zurück, Play/Pause und der Leuchtring](fernbedienung-tasten.jpg)

Die Erweiterung **Bluetooth-Fernbedienung** lässt eine kleine **Bluetooth-Fernbedienung** die Box steuern: Play/Pause, nächster und vorheriger Titel, lauter und leiser. Sie richtet auf der Box eine Zugriffsregel für Eingabegeräte ein und braucht sonst kein Zubehör außer der Fernbedienung.

## Was du brauchst

- die Erweiterung, [installiert](installieren.md) unter **Einstellungen › System › Erweiterungen**
- Bluetooth an der Box ([Bluetooth](../hardware/bluetooth.md))
- eine Bluetooth-Fernbedienung mit **Medientasten**: Play/Pause, Weiter, Zurück, Lauter, Leiser. Getestet ist eine kleine Medien-Fernbedienung, die sich als „C10“ meldet. Ein Selfie-Auslöser mit nur einer Taste kann nur eine Aktion auslösen.

## Die Fernbedienung koppeln

Das Koppeln ist nur einmal nötig. Es geht wie bei Kopfhörern:

1. Bringe die Fernbedienung in den **Kopplungsmodus** (meist eine Taste lange halten; oft blinkt dann eine Leuchte).
2. Tippe in der App bei **Neues Gerät koppeln** auf **Suchen**. Die Karten dafür stehen auf der Seite der Erweiterung selbst und genauso unter **Einstellungen › Audio › Bluetooth**.
3. Tippe bei der Fernbedienung auf **Koppeln**. Sie erscheint danach unter **Gekoppelte Geräte**.

Die Suche findet auch Geräte mit **Bluetooth Low Energy**, zu denen die meisten Fernbedienungen gehören. Findet sie deine Fernbedienung nicht, obwohl sie im Kopplungsmodus ist, kennt die Box die neue Suche noch nicht (sie findet dann nur klassische Bluetooth-Geräte): Aktualisiere die Box.

Danach verbindet sich die Fernbedienung **von selbst**, sobald du eine Taste drückst, auch nach einem Neustart der Box. Viele Modelle schalten sich nach einiger Zeit ab; meist wirkt dann schon der erste Tastendruck. Wirkt sie gleich nach der Installation der Erweiterung nicht, schalte die Fernbedienung einmal aus und wieder ein (oder starte die Box neu).

## Was die Tasten tun

| Taste | Aktion |
| --- | --- |
| **Play/Pause** | Wiedergabe starten oder anhalten |
| **Nächster Titel** | zum nächsten Titel |
| **Vorheriger Titel** | zum vorherigen Titel |
| **Lauter** | Lautstärke der Box um einen Schritt erhöhen |
| **Leiser** | Lautstärke der Box um einen Schritt verringern |

- Ein Schritt der Lautstärke sind **5 %** (einstellbar von 1 bis 10 %). Hältst du die Taste, wiederholt sich der Schritt, sofern die Fernbedienung das mitschickt.
- Streamt ein **Handy** über [Handy-Stream](handy-stream.md) und spielt gerade, gehen Play/Pause, Nächster und Vorheriger Titel **an das Handy**. Ein pausiertes Handy startet mit Play/Pause wieder, solange die Box selbst nichts spielt. Sonst steuern die Tasten den Player der Box. Lauter und Leiser ändern immer die Lautstärke der Box.
- Andere Tasten der Fernbedienung (zum Beispiel ein Foto-Auslöser) tun nichts.
- Die Erweiterung nimmt die Fernbedienung für sich: Ihre Tasten erreichen den Browser auf dem Display nicht.

## Einstellungen

Die Einstellungen stehen in den Details der Karte unter **Einstellungen › System › Erweiterungen**:

| Einstellung | Wirkung |
| --- | --- |
| **Taste Play/Pause**, **Nächster Titel**, **Vorheriger Titel**, **Lauter**, **Leiser** | was die Taste tut: **Keine Aktion**, **Play/Pause**, **Nächster Titel**, **Vorheriger Titel**, **Von vorn beginnen**, **Lauter**, **Leiser**, **30 Sekunden vor**, **30 Sekunden zurück** oder **Stopp** |
| **Lautstärke pro Tastendruck** | 1, 2, 3, 5 oder 10 % |
| **Name der Fernbedienung** | leer lassen: die Erweiterung erkennt eine Bluetooth-Fernbedienung selbst. Das ist ein Bluetooth-Gerät mit Medientasten, aber ohne Buchstabentasten. Eine **Bluetooth-Tastatur** wird so nicht übernommen. Hat deine Fernbedienung Buchstabentasten oder wird nicht erkannt, trage einen Teil ihres Namens ein (zum Beispiel `C10`) |

Eine Änderung gilt sofort.

Die Karte zeigt außerdem den **Status**: welche Fernbedienung verbunden ist und welche Taste zuletzt gedrückt wurde. Damit siehst du, ob die Tasten ankommen.

## Wenn etwas nicht geht

- **Die Status-Zeile sagt „Keine verbunden“:** Drücke eine Taste, damit sie sich verbindet. Steht sie nicht unter **Gekoppelte Geräte**, koppele sie neu.
- **Lauter und Leiser gehen, aber nicht Titel vor und zurück:** Prüfe, wo gerade etwas spielt. Spielt ein Handy über Handy-Stream, muss es verbunden sein und spielen. Spielt die Box selbst, braucht das Album mehr als einen Titel.
- **Die Fernbedienung wird nicht gefunden:** Sie ist wohl nicht im Kopplungsmodus, oder die Box hat die neue Suche noch nicht (siehe oben).
