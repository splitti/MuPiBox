# Väder

Tillägget **Väder** visar vädret på en ort som **mätare** på displayen: temperatur, luftfuktighet, vindstyrka, vindriktning, lufttryck och regnmängd. Det ställer inte in något på boxen; värdena hämtar boxen från internet.

## Ställa in

1. Installera tillägget under **Inställningar › System › Tillägg** ([Installera och hantera](installieren.md)).
2. Öppna sidan **Väder** under **Inställningar** och sök under **Ort** efter namnet på din ort. Tryck på en träff.

Är en ort vald visar displayen fliken **Väder** överst. Ett tryck på den öppnar mätarna: alltid två bredvid varandra, och med svepning kommer du till nästa. Tillbaka-knappen i titellisten stänger dem igen.

## Inställningar

Inställningarna finns på en egen sida, **Väder**, under **Inställningar**, i fyra kort: **Väderserver och ort**, **Uppdatering** (bara en visning), **Enheter** och **Mätarnas utseende**.

| Inställning | Verkan |
| --- | --- |
| **Väderserver** | **Open-Meteo** och **DWD** levererar mätvärden för de senaste 24 timmarna och vindbyar; DWD (via Bright Sky) gäller för platser i Tyskland och tar närmaste väderstation. Hos **MET Norway (yr.no)** och **SMHI** (Sverige, gäller för platser i norra Europa) är det värden från vädermodellen; regnet är där prognosen för de närmaste 24 timmarna |
| **Ort** | sök på namnet och tryck på en träff |
| **Uppdatering** | ingen inställning, bara en visning: när boxen senast fick nya värden och när väderservern levererar nästa |
| **Temperatur** | °C eller °F |
| **Regn** | mm eller tum |
| **Lufttryck** | hPa, inHg, mb eller kPa |
| **Vindstyrka** | km/h, m/s, mph eller knop |
| **Mätarnas ordning** | ta tag i en mätare vid handtaget och flytta den till en annan plats |
| **Ram**, **Bakgrund**, **Visarform**, **Visarfärg**, **Knopp** och **Knoppfärg** | [mätarnas utseende](#maetarnas-utseende) |

## Regnmätaren

Regnmätaren visar två värden i två displayer, som vindriktningen: **last 24h** (vad som har fallit de senaste 24 timmarna) och **next 24h** (vad som är prognosticerat för de närmaste 24 timmarna). Visaren visar de senaste 24 timmarna, och skalan räcker för det större av de två värdena. **MET Norway** och **SMHI** har bara prognosen; boxen hämtar då de senaste 24 timmarna från **Open-Meteo**. Går det inte att nå står det ett streck där, och visaren visar de närmaste 24 timmarna.

## Prognosen (bara SMHI)

Med **SMHI** som väderserver öppnar ett tryck på en mätare **prognosen för de närmaste tio dagarna**: en sida med flikarna **Tabell**, **Temperatur**, **Nederbörd**, **Vind** och **Radar**. Vilken flik som öppnas först beror på mätaren: temperaturmätaren öppnar temperaturdiagrammet, regnmätaren nederbördsdiagrammet, de två vindmätarna vinddiagrammet, luftfuktighet och lufttryck tabellen. **✕** uppe till höger går tillbaka till mätarna.

- **Tabell:** som på SMHI:s sida en rad för varje dygn, mitt på sidan: vädersymbolen, lägsta och högsta temperatur, vinden (byar inom parentes, ett väderstreck och en pil för vart den blåser), nederbörden (ett intervall i millimeter med regnrisken) och tiderna för solens upp- och nedgång. Ett tryck på ett dygn visar dess timmar (symbol, temperatur, nederbörd, vind, luftfuktighet, lufttryck), **Öppna alla** visar alla dygn. Nederbördens intervall är en uppskattning från modellens värden och kan avvika från siffran på SMHI:s sida.
- **Diagram:** tiden går åt höger, en svepning åt sidan visar de senare dagarna. Temperaturen är en linje med dagens högsta och lägsta värde, nederbörden är staplar, vinden en linje för styrkan och en streckad för byarna, med pilar överst för riktningen.
- **Radar:** en karta från OpenStreetMap med SMHI:s regnradar över och en röd prick för din plats. Kartan går upp till övre kanten, flikarna svävar över den. Filmen visar de senaste tre timmarna (en bild var 5:e minut) och därefter, med ”Prognos” i titeln och en blå linje som ”nu”, det väntade regnet för det närmaste dygnet och ett halvt (en bild i timmen). Det är ingen radarprognos från SMHI utan regnet ur SMHI:s punktprognos på ett rutnät med 15 × 21 platser över hela Skandinavien (54–69° N, 5–26° Ö, cirka 85 km emellan, lika för varje plats), ritat grovt och mjukt; kartan kan flyttas norrut och söderut; boxen hämtar det en gång i timmen, första gången tar det några sekunder till en minut. Kartan följer SMHI:s väderkarta: regnet går från blått (0,2 mm i timmen) över grönt och gult till rött och mörkrött (från 10 mm); i prognosen ligger molnen (höga, medelhöga, låga) i grå toner under, streck över regnet står för regn, snöflingor för snö och båda för snöblandat regn. SMHI:s radarfärger har lagts på stegen i den här förklaringen. Knappen **i** öppnar förklaringen. Längst ner finns, som på SMHI:s sida, ett reglage med dagen och klockslaget för bilden: drar du i det visas de andra bilderna (och filmen stannar), knappen till höger startar och stoppar den. **+** och **−** zoomar kartan, en svepning flyttar den, ◎ går tillbaka till platsen. Boxen hämtar kartan och radarbilderna från internet och sparar kartrutorna i en vecka; utan internet förblir kartan tom.
- De första dagarna finns varje timme, sedan i steg om 3, 6 och 12 timmar (nederbörden är mängden per steg).
- Enheterna är de valda (°C eller °F, mm eller inch, km/h, m/s, mph eller knop, hPa ...), dagarna skrivs på boxens språk.

Med de andra väderservrarna öppnar ett tryck på en mätare ingenting. För en plats utanför SMHI:s område står det på sidan att det inte finns någon prognos.

## Språk

Alla texter i väderbilden på displayen (mätarnas namn, väderstrecken, ”senaste 24 h” och ”nästa 24 h”, raden längst ned) står på boxens språk, det du har ställt in för boxen. Ändras språket gäller det nästa gång väderbilden öppnas.

## När det finns nya värden

Väderservrarna ger nya värden bara med fasta mellanrum, därför går uppdateringen inte att ställa in. Boxen frågar först igen när servern utlovar ett nytt svar:

| Väderserver | Nya värden | Visad tid |
| --- | --- | --- |
| **MET Norway (yr.no)** | ungefär var 30:e minut. Värdena är timvärden från modellen; boxen räknar om dem till den aktuella minuten, så visarna rör sig också mellan hela timmarna | ortens tid, inte boxens |
| **DWD (Tyskland)** | var 10:e minut. Uppmätta värden från närmaste station hos den tyska vädertjänsten, via [Bright Sky](https://brightsky.dev); de kommer några minuter försenade. Vilken station det är och hur långt bort den ligger står på inställningssidan och längst ned på väderskärmen | ortens tid (Tyskland) |
| **SMHI** | ungefär varje timme. Också timvärden från modellen, omräknade till den aktuella minuten | ortens tid, inte boxens |
| **Open-Meteo** | var 15:e minut, efter hel kvart | ortens tid |

Längst ned i väderbilden står **Senaste uppdatering** och **Nästa**, och på inställningssidan i kortet **Uppdatering**. Den öppna bilden frågar boxen varje minut; mätarna ritas bara om när ett värde har ändrats.

Båda väderservrarna är gratis och kräver ingen inloggning. Boxen frågar dem med koordinaterna för den valda orten.

## Mätarnas utseende

Mätarna ritas av biblioteket **SteelSeries**, och namnen på ramar och bakgrunder är utvecklarnas egna. Utan val ser mätarna ut som förut: ram **Metal**, bakgrund **Beige**, visarform **1**, visarfärg **Röd**, knopp **Metall** i **Silver**. Du väljer i kortet **Mätarnas utseende**. Du kan ändra flera inställningar efter varandra utan att displayen byggs om varje gång: först med **Verkställ ändringar** laddas den om och öppnar väderbilden igen. Ändringen gäller nästa gång du öppnar väderbilden.

**Ram:** Black Metal, Metal, Shiny Metal, Brass, Steel, Chrome, Gold, Anthracite, Tilted Gray, Tilted Black och Glossy Metal.

![De 11 ramarna](weather-frames.png)

**Bakgrund:** Dark Gray, Satin Gray, Light Gray, White, Black, Beige, Brown, Red, Green, Blue, Anthracite, Mud, Punched Sheet, Carbon, Stainless, Brushed Metal, Brushed Stainless och Turned.

![De 18 bakgrunderna](weather-backgrounds.png)

**Visarform:** 16 former, från **1** till **16**. Den gäller de runda mätarna; vindriktningen behåller sina två visare, en röd för det aktuella värdet och en blå för medelvärdet.

![De 16 visarformerna](weather-pointers.png)

**Visarfärg:** Röd, Grön, Blå, Orange, Gul, Cyan, Magenta, Vit, Grå, Svart, Raith, Jug Green och Green LCD.

![De 13 visarfärgerna](weather-colours.png)

**Knopp** och **Knoppfärg:** knoppen i mitten av mätaren, **Standard** eller **Metall**, i **Svart**, **Mässing** eller **Silver**.

![Knopparna](weather-knobs.png)

## Om inget väder visas

- Är en **ort** vald? Utan ort finns inte fliken **Väder**.
- Ortssökningen och värdena behöver internet.
- Är tillägget påslaget under **Inställningar › System › Tillägg**?
