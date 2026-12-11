# App-Spielzeit (Classic) / parental app time

Die Classic-Elternoberfläche **Spielzeit → App-Spielzeit** bietet ein eigenes, boxweites Budget für ausdrücklich ausgewählte installierte Vollbild-Erweiterungen. Das Limit ist standardmäßig ausgeschaltet. Pro Wochentag sind 0–1440 Minuten möglich; 0 bedeutet unbegrenzt. Bonuszeit und Reset wirken nur für den lokalen Kalendertag. Der Wechsel zwischen Classic-Benutzern setzt dieses boxweite Konto nicht zurück. Hörzeit, Bildzeit und Kachel-Limits sind davon unabhängig.

Die vertrauenswürdige lokale Display-Laufzeit fragt vor dem Öffnen einer Erweiterung an und meldet anschließend nur ihre aktive Sitzung (alle zwei Sekunden). Der Backend-Server misst die Zeit monoton selbst; die Oberfläche meldet keine Zeitwerte. Die Sitzung endet bei Ablauf, Ruhezeit, Verbindungsverlust, Verlassen oder Ausblenden der Seite. Fernzugriff auf ausgewählte limitierte Vollbild-Apps wird verweigert; unselektierte Erweiterungen bleiben unverändert. Es werden nur Erweiterungen gezählt, die den vorhandenen Overlay-Host verwenden; keine pauschale Klassifizierung von Uhr, NFC oder Musiksteuerung als Spiele. Das ist keine Betriebssystem-Sandbox für beliebige Drittsoftware.

Der Zustand liegt in `data/app-time-checkpoint.json`, mit atomaren Checkpoints alle etwa 30 Sekunden, beim Schließen, beim Sitzungsablauf und bei Elternaktionen; bei abruptem Stromverlust können bis zu etwa 30 Sekunden ungespeicherte Nutzungszeit verloren gehen. Kein periodischer Disk-Write im Leerlauf. Konfiguration `appTimeLimit` ist eine separate Sektion und wird über den vorhandenen Config-Lock gespeichert.

## Home Assistant

Der gemeinsame HA-v1-Vertrag liegt in `splitti/MuPiBox-homeassistant/docs/classic-api-contract.md`. Capability `parental_app_time`, Statusobjekt `parental_app_time` in GET `/api/ha/v1/state`. POST `/api/ha/v1/parental/app-time/action` akzeptiert ausschließlich `extend_games_today` (1–240 Minuten) und `reset_games_today` (0). Für Schreibzugriffe muss bei der Kopplung die zusätzliche Berechtigung `parental_control` auf der Box ausdrücklich freigegeben werden. Bestehende Tokens erhalten diese Berechtigung nicht automatisch. Die Lesesensoren nutzen den normalen Statusabruf. HACS muss nach einem kompatiblen Firmware-Update ggf. neu geladen werden.

Ein unveränderter Test-/Stable-Stand ohne Provider bewirbt die Capability nicht. Dauerhafte Limits werden zunächst in der Elternoberfläche, nicht in HA geändert. Referenzen: NG PR #224, HACS PR #1. Vor dem Release sind Frontend-Build und realer Classic-Display-/HA-Test erforderlich.

## Dauerhafte Wochentagslimits und Benutzerprofile (HA 0.5.6)

`parental_app_time_settings` meldet die Unterstützung der sieben Limits in `/state` als `parental_app_time_settings.limits_minutes`. `POST /api/ha/v1/parental/app-time/settings` ändert ausschließlich den angegebenen Wochentag (`weekday`, `minutes`), 0–1440 Minuten, 0 bedeutet unbegrenzt. Der separate Scope `parental_settings` ist erforderlich. Das Aktivieren/Deaktivieren der Elternkontrolle und die App-Auswahl bleiben der Elternoberfläche vorbehalten.

Die Capability `users` erlaubt lesenden Zugriff auf Profile und das aktive Profil. Für die HA-Profilauswahl muss zusätzlich `users_select` gemeldet und der neue Scope `user_profile_control` auf der Box ausdrücklich freigegeben werden. Dieser Wechsel ist wie der Eltern-App-Wechsel ohne lokale Benutzer-PIN möglich. Der bisherige allgemeine `control`-Scope reicht für `/users/select` in dieser Version bewusst nicht mehr aus; vorhandene API-Clients müssen bei Bedarf mit der neuen Berechtigung koppeln. Kein bestehender Token erhält diese Berechtigungen automatisch. Das boxweite App-Zeitkonto bleibt beim Benutzerwechsel unverändert.
