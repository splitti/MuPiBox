# Bluetooth-fjärrkontroll

![Bluetooth-fjärrkontrollen och dess knappar: högre, lägre, nästa, föregående, play/paus och ljusringen](fernbedienung-tasten.jpg)

Tillägget **Bluetooth-fjärrkontroll** låter en liten **Bluetooth-fjärrkontroll** styra boxen: play/paus, nästa och föregående spår, högre och lägre volym. Det ställer in en åtkomstregel för inmatningsenheter på boxen och behöver ingen annan utrustning än fjärrkontrollen.

## Det här behöver du

- tillägget, [installerat](installieren.md) under **Inställningar › System › Tillägg**
- Bluetooth på boxen ([Bluetooth](../hardware/bluetooth.md))
- en Bluetooth-fjärrkontroll med **mediaknappar**: play/paus, nästa, föregående, högre, lägre. En liten mediafjärrkontroll som anger sig som ”C10” är testad. En selfie-utlösare med bara en knapp kan bara göra en sak.

## Parkoppla fjärrkontrollen

Parkopplingen behövs bara en gång. Det går som med hörlurar:

1. Sätt fjärrkontrollen i **parkopplingsläge** (oftast håller du en knapp nedtryckt en stund; ofta blinkar en lampa).
2. Tryck i appen vid **Parkoppla ny enhet** på **Sök**. Korten för det finns på själva tilläggets sida, och likadant under **Inställningar › Ljud › Bluetooth**.
3. Tryck vid fjärrkontrollen på **Parkoppla**. Den dyker därefter upp under **Parkopplade enheter**.

Sökningen hittar också enheter med **Bluetooth Low Energy**, vilket de flesta fjärrkontroller är. Hittar den inte din fjärrkontroll fastän den är i parkopplingsläge har boxen inte den nya sökningen än (den hittar då bara klassiska Bluetooth-enheter): uppdatera boxen.

Därefter ansluter fjärrkontrollen **av sig själv** så snart du trycker på en knapp, även efter en omstart av boxen. Många modeller stänger av sig efter en stund; det första knapptrycket fungerar oftast ändå. Reagerar den inte direkt efter att tillägget installerats, stäng av fjärrkontrollen och slå på den en gång (eller starta om boxen).

## Vad knapparna gör

| Knapp | Åtgärd |
| --- | --- |
| **Play/Paus** | starta eller stoppa uppspelningen |
| **Nästa spår** | till nästa spår |
| **Föregående spår** | till föregående spår |
| **Högre** | höj boxens volym ett steg |
| **Lägre** | sänk boxens volym ett steg |

- Ett volymsteg är **5 %** (kan ställas in från 1 till 10 %). Håller du knappen nedtryckt upprepas steget, om fjärrkontrollen skickar det.
- Strömmar en **mobil** via [Mobilströmning](handy-stream.md) och spelar, går play/paus, nästa och föregående **till mobilen**. En pausad mobil startar igen med play/paus så länge boxen själv inte spelar något. Annars styr knapparna boxens spelare. Högre och lägre ändrar alltid boxens volym.
- Andra knappar på fjärrkontrollen (till exempel en fotoutlösare) gör ingenting.
- Tillägget tar fjärrkontrollen för sig själv: dess knappar når inte webbläsaren på displayen.

## Inställningar

Inställningarna finns i kortets detaljer under **Inställningar › System › Tillägg**:

| Inställning | Verkan |
| --- | --- |
| **Knapp Play/Paus**, **Nästa spår**, **Föregående spår**, **Högre**, **Lägre** | vad knappen gör: **Ingen åtgärd**, **Play/Paus**, **Nästa spår**, **Föregående spår**, **Börja om**, **Högre**, **Lägre**, **30 sekunder framåt**, **30 sekunder bakåt** eller **Stopp** |
| **Volym per knapptryck** | 1, 2, 3, 5 eller 10 % |
| **Fjärrkontrollens namn** | lämna tomt: tillägget känner själv igen en Bluetooth-fjärrkontroll. Det är en Bluetooth-enhet med mediaknappar men utan bokstavsknappar. Ett **Bluetooth-tangentbord** tas inte med på det sättet. Har din fjärrkontroll bokstavsknappar eller känns den inte igen, skriv in en del av dess namn (till exempel `C10`) |

En ändring gäller direkt.

Kortet visar också **statusen**: vilken fjärrkontroll som är ansluten och vilken knapp som trycktes senast. Då ser du om knapparna kommer fram.

## Om något inte fungerar

- **Statusraden säger ”Ingen ansluten”:** tryck på en knapp så att den ansluter. Står den inte under **Parkopplade enheter**, parkoppla den igen.
- **Högre och lägre fungerar, men inte nästa och föregående:** kontrollera var något spelar. Spelar en mobil via Mobilströmning måste den vara ansluten och spela. Spelar boxen själv behöver albumet fler än ett spår.
- **Fjärrkontrollen hittas inte:** den är sannolikt inte i parkopplingsläge, eller så har boxen inte den nya sökningen än (se ovan).
