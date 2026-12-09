# Mobilströmning

Tillägget **Mobilströmning** låter en **mobil, platta eller bärbar dator** spela sin musik i boxens högtalare: via Bluetooth, utan sladd. Så länge enheten är ansluten visar displayen fliken **Handy** (mobil) högst upp.

## Det här behöver du

- tillägget, [installerat](installieren.md) under **Inställningar › System › Tillägg**
- Bluetooth på boxen (Raspberry Pi 4 och 5 har det inbyggt)

Boxen beter sig som förut med Bluetooth-hörlurar ([Bluetooth](../hardware/bluetooth.md)): mobilen är en **sändare**, hörlurarna en **mottagare**; båda kan vara anslutna samtidigt.

## Para ihop mobilen

Det behövs bara en gång; sedan ansluter mobilen av sig själv när den är i närheten.

1. Öppna **Inställningar › Handy-Stream** och tryck på **Handy koppeln** (para mobil). Eller använd en knapp på boxen som fått åtgärden **(Handy-Stream) Handy koppeln** ([Buttons & GPIO Input](buttons.md)); boxen säger då „Bluetooth är redo“.
2. Boxen är nu synlig i en, två eller fem minuter (**Koppeln: so lange sichtbar**, i tilläggets inställningar).
3. Välj boxen i mobilens Bluetooth-inställningar (den heter som boxens **nätverksnamn**).

Så fort mobilen är ihopparad stänger boxen igen; kortet **Verbindung** (anslutning) visar läget.

## Lyssna på mobilen

Starta valfri musik eller video på mobilen: ljudet kommer ur boxens högtalare. Displayen visar fliken **Handy**. Ett tryck öppnar en sida som ser ut som spelarsidan för vilket album som helst (i teman med det nya utseendet, alltså alla km-teman och Coverflow; album eller program och titel överst, som hos de andra albumen, och med den runda kontrollen i tillägget **Media-Control** när det är på): **omslaget**, titel, artist och album, **förloppet**, knapparna **Föregående**, **Spela/Paus** och **Nästa** (de styr mobilen) och boxens **volym** med **+** och **−**. En mobil skickar inget omslag via Bluetooth: boxen slår därför upp det hos Apple (iTunes), för ljudböcker, hörspel och poddar vid behov hos Sveriges Radio och ARD Audiothek, och skickar artist och album dit (kan stängas av med **Cover im Internet suchen**). Att spola och välja en plats i spåret fungerar inte via Bluetooth: apparna på mobilen ignorerar spolknapparna. Använd mobilen själv för det. Volymen är boxens, som för allt den spelar; båda visas, t.ex. ”Boxen 83 % · Mobil 48 %” (en siffra när de är lika); med **+** och **−** ändrar du mobilens volym (reglaget på mobilen följer med). Så länge sidan **Handy** är öppen hålls boxens volym och reglaget på mobilen lika: vid öppning tar mobilen boxens värde, sedan drar varje reglage med sig det andra (30 % på boxen → 30 % på mobilen; 80 % på mobilen → 80 % på boxen). Boxen tar bort den dämpning som mobilen gör med sitt reglage: det är lika högt som allt annat boxen spelar vid den volymen. När du stänger sidan förblir båda som de är.

**Blanda** och **Upprepa** (alla, ett spår, av) finns som knappar under spårknapparna, även på Media-Control-kontrollen; de visar vad som är inställt på mobilen och ändrar det där. De visas bara när mobilen rapporterar de här inställningarna.

En knapp på omslagets nedre kant visar antalet spår (till exempel „3 / 12“): den öppnar mobilens **kö** i ett eget fönster, uppbyggt som ett albums spårlista; ett tryck på ett spår spelar det på mobilen, **Stäng** går tillbaka. Knappen visas bara när boxen kan läsa listan: det går med en Android-mobil och en **patchad Bluetooth-tjänst** (`tools/bluez-browse` i källkoden: `sudo bash install.sh`; ångra med `--remove`). Utan den är sidan som ovan, bara utan listan.

Om boxen själv spelade pausar den sin uppspelning när mobilen börjar (platsen behålls). Alternativet **Box pausieren, wenn das Handy spielt** stänger av det; då hör du båda blandat. Ställ in volymen på mobilen och på boxen.

Samma sak åt andra hållet: spelar mobilen och du startar ett album på boxen pausas **mobilen** (den förblir ansluten). Alternativet **Handy pausieren, wenn die Box spielt** stänger av det.

När mobilen går ur räckhåll eller Bluetooth stängs av försvinner fliken.

## Inställningar

| Inställning | Verkan |
| --- | --- |
| **Box pausieren, wenn das Handy spielt** | boxens egen uppspelning pausas så fort mobilen börjar |
| **Handy pausieren, wenn die Box spielt** | startar ett album på boxen medan mobilen spelar pausas mobilen |
| **Omslag på internet** | huvudbrytare: boxen frågar på internet efter omslaget till det som spelas (artist, album och titel går till källorna nedanför). Av: en mobilsymbol i stället för omslaget |
| **Källornas ordning** | dra i handtaget; översta källan frågas först, den första med träff vinner |
| **Apple (iTunes)**, **Sveriges Radio**, **ARD Audiothek** | varje källa kan stängas av för sig. Apple känner musik, Sveriges Radio programmen och avsnitten i svensk radio, ARD Audiothek poddar, ljudböcker och hörspel från ARD (även från BR, NDR, WDR, SWR, HR, MDR, rbb och Deutschlandfunk) |
| **Egen källa** | en egen källa av fyra fält: namn, adress till sökningen (med `{artist}`, `{album}` eller `{title}`), sökväg till bilden i JSON-svaret (t.ex. `results.0.image`) och bildernas server. Den visas som ”Egen källa” i ordningen; är fälten tomma räknas den inte. Strikta regler gäller (bara `https://`, inget namn från hemnätet, bilder bara från angiven server) |
| **Koppeln: so lange sichtbar** | hur länge boxen är synlig för nya enheter efter knappen |

Hur omslagssökningarna är uppbyggda, hur man provar sökvägen till bilden och den tillåtna bildadressen för en källa och hur man lägger till en ny källa står på sidan [Mobilströmning: omslagssökning](handy-stream-cover.md).
