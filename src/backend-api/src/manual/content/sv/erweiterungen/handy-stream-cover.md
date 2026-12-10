# Mobilströmning: omslagssökning på internet

En mobil skickar inte med omslaget via Bluetooth. Tillägget [Mobilströmning](handy-stream.md) frågar därför internet efter det: en gång
för varje album (eller varje titel), det kommer ihåg resultatet, och sidan ”Handy” visar bilden. Den här sidan beskriver

1. vad du kan ställa in i webbappen,
2. hur en källa är uppbyggd (adress, **sökväg till bilden i JSON-svaret**, **tillåten bildadress**, namnjämförelse),
3. hur du **provar** ändringar utan box och mobil (`tools/phone-cover-try.js`),
4. hur du **anger en egen källa i webbappen** (fyra fält: namn, adress, sökväg till bilden och bildernas server, med de regler som gäller där),
5. hur du lägger till en ny källa **i koden** (med ett genomräknat exempel).

Koden för detta finns i `extensions/phone/covers.js` (källorna och sökningen) och i `extensions/phone/api.js` (`lookupCover`).

## 1. Vad du ställer in i webbappen

Webbapp → Inställningar → System → Telefonstream (tillägget måste vara påslaget), kortet ”Omslagskällor”.

| Inställning | Betydelse |
|---|---|
| **Sök omslag på internet** | Huvudbrytare. Av: ingenting frågas, sidan visar en mobilsymbol. |
| **Källornas ordning** | Genom att dra i handtaget. Den översta källan frågas först; **den första med träff vinner**, de övriga frågas då inte mer. |
| **Egen källa** | en egen källa av fyra fält (namn, adress, sökväg till bilden, bildernas server), se avsnitt 4 |
| **Apple (iTunes)**, **Sveriges Radio**, **ARD Audiothek** | Varje källa kan stängas av för sig. En avstängd källa hoppas över, dess plats i ordningen finns kvar. |

Detta sparas i inställningarna `coverOrder` (text, t.ex. `itunes,sr,ard`), `coverItunes`, `coverSr` och `coverArd`
(på/av). Ett namn i `coverOrder` som inte är en källa ignoreras; en källa som saknas där hamnar sist.

**Vad händer vid en ändring?** Boxen kommer ihåg för varje album vad som hittades (också ”inget hittades”). Ändrar du
källorna eller deras ordning glömmer den allt detta och frågar på nytt vid nästa varv (var 2:a sekund). Kunde ingen källa
nås (inget internet) kommer den **inte** ihåg ”inget omslag” utan frågar igen senare.

**Vilken källa för vad?**

| Källa | Känner till | Frågas med |
|---|---|---|
| Apple (iTunes) | Musik: album och singlar | artist + album (annars titel) |
| Sveriges Radio | SR:s program, avsnitt och kanaler (svenska). SR Play-appen skickar **avsnittets** titel; artist och album är där bara en datumrad | avsnittets titel, sedan programmets / kanalens namn |
| ARD Audiothek | ARD:s program och poddar, även från BR, NDR, WDR, SWR, HR, MDR, rbb, Deutschlandfunk (ljudböcker, hörspel) | artist, annars album, annars titel (podd-appar kallar oftast programmet ”artist”) |

Flyttar du **ARD Audiothek** högst upp söks ljudböcker och poddar först och Apple hittar musik först därefter.
Det går snabbare om du nästan bara lyssnar på poddar; för musik kostar det en extra fråga.

## 2. Hur en källa är uppbyggd

En källa är **data**, inte kod (med ett undantag, `rewrite`, nedan). Den står i listan `SOURCES` i `covers.js`:

```js
{
  id: 'itunes',                 // namnet i coverOrder
  label: 'Apple (iTunes)',      // så heter den i webbappen
  setting: 'coverItunes',       // av/på-brytaren i manifestet
  steps: [ { ... }, { ... } ],  // en eller flera frågor, efter varandra
}
```

En källa har ett eller flera **steg**. Det första steget vars svar ger en bild vinner (Sveriges Radio har
tre: avsnittet, programmet, kanalen). Ett steg har dessa fält:

| Fält | Krävs | Betydelse |
|---|---|---|
| `url` | ja | Frågans adress. I den finns platshållare för mobilen, se nedan. |
| `method` | nej | `GET` (standard) eller `POST`. |
| `headers` | nej | Ytterligare rubrikrader, t.ex. `{ 'content-type': 'application/json' }` (`user-agent` är alltid `MuPiBox`). |
| `body` | nej | Innehållet i en POST som JSON-objekt; texter i det får innehålla platshållare. |
| `cacheHours` | nej | För listor som knappt ändras (alla program hos en kanal): svaret behålls så många timmar i stället för att hämtas på nytt för varje titel. |
| `items` | nej | **Sökväg till listan** med poster i svaret. Tom: svaret självt är listan (eller, om det är ett objekt, en enda post). |
| `image` | ja | **Sökväg till bilden** inuti en post. |
| `allow` | ja | Reguljärt uttryck: **den tillåtna bildadressen**. Passar adressen inte hoppas posten över. |
| `rewrite` | nej | Funktion som gör den hittade adressen till den som används (större version, annan bildserver). |
| `name`, `names`, `match` | nej | Posten måste passa mobilens titel, se ”Namnjämförelse”. |

### Platshållare i `url` och `body`

| Skrivsätt | Blir |
|---|---|
| `{title}`, `{artist}`, `{album}` | den titel, artist eller det album som mobilen anger |
| `{artist\|album\|title}` | den **första** av dem som inte är tom |
| `{artist+album\|title}` | alla nämnda som finns, **sammanfogade med mellanslag** (här: artist, sedan album eller, om det saknas, titeln) |

I en adress skrivs värdet om så att det får stå där (`Heast as net & so` → `Heast%20as%20net%20%26%20so`); i
`body` förblir det som det är. Varje värde kortas till 120 tecken. **Är en platshållare tom** (mobilen anger varken album
eller titel) **hoppas steget över**: en fråga ut i tomma intet ställs inte.

Platshållare består bara av små bokstäver, `|` och `+`. GraphQL-text som `{ search(query: $q) { x } }` i `body` rörs därför
inte.

### Sökvägen till bilden i JSON-svaret

En sökväg är en följd av namn, åtskilda med punkter. Ett **tal** betyder ”post nummer … i en lista” (räkningen
börjar på 0). Slutar vägen i intet (namn saknas, värdet är inget objekt) blir resultatet ”ingenting” och posten räknas inte.

Det finns två skrivsätt som ger samma sak:

1. **Lista + sökväg i posten** (normalfallet, hittar första passande post): `items` pekar på listan, `image` på
   bilden **inuti en post**.
2. **En enda väg** utan `items`: `image` är hela sökvägen från svaret, t.ex. `results.0.artworkUrl100`.

Verkliga svar och de sökvägar tillägget använder för dem (så ser de tre inbyggda källorna ut):

**Apple (iTunes)** — `GET https://itunes.apple.com/search?entity=album&limit=1&term=Hubert%20von%20Goisern%20Eswaramoi`

```json
{ "resultCount": 1,
  "results": [ { "collectionName": "Eswaramoi 1992-1998",
                 "artworkUrl60":  "https://is1-ssl.mzstatic.com/image/thumb/.../60x60bb.jpg",
                 "artworkUrl100": "https://is1-ssl.mzstatic.com/image/thumb/.../100x100bb.jpg" } ] }
```

`items: 'results'`, `image: 'artworkUrl100'` (likvärdigt: utan `items`, `image: 'results.0.artworkUrl100'`). Apple anger bara en
liten version (100 px); `rewrite` byter `100x100bb` mot `600x600bb`, den större finns på samma server.

**Sveriges Radio, avsnitt** — `GET https://web-api.sr.se/v1/search/episode?query=Molly%20Sand%C3%A9n%20%E2%80%93%20L%C3%A4ngtar%20efter%20n%C3%A4sta%20steg`

```json
{ "totalCount": 9,
  "hits": [ { "document": { "title": "Molly Sandén – Längtar efter nästa steg\n",
                            "programName": "P3 Musikdokumentär",
                            "imageUrl": "https://static-cdn.sr.se/images/5177/4d3f55f4-d62a-48d4-b4b0-ccbff060957f.jpg" } } ] }
```

`items: 'hits'`, `image: 'document.imageUrl'`, `name: 'document.title'`. Träffarna är lösa (sökning på nyckelord), därför måste titeln vara
**exakt** mobilens (`match: 'equal'`; stora/små bokstäver, skiljetecken och radbrytning på slutet spelar ingen roll). Bilden är
2048 × 1152; `rewrite` ber SR:s bildtjänst om 600 × 600 (`https://image-api.sr.se/v1/static/AA/<tal>/<fil>?w=600&h=600&q=75`).

**Sveriges Radio, program och kanal** — `GET https://api.sr.se/api/v2/programs/index?format=json&pagination=false` (och `.../channels?...`)

```json
{ "programs": [ { "name": "Lundströms Bokradio", "programimage": "https://static-cdn.sr.se/images/4381/21c5755d-....jpg?preset=api-default-square" } ] }
{ "channels": [ { "name": "P3",                   "image":        "https://static-cdn.sr.se/images/164/1adb95c9-....jpg?preset=api-default-square" } ] }
```

`items: 'programs'`, `image: 'programimage'`, `name: 'name'` — och för kanalerna `items: 'channels'`, `image: 'image'`. Båda listorna
är mycket korta (ca 500 och 50 poster) och ändras knappt, därför `cacheHours: 24`.

**ARD Audiothek** — `POST https://api.ardaudiothek.de/graphql` med innehållet `{ "query": "query($q: String, $limit: Int) { search(query: $q, limit: $limit) { programSets { nodes { title image { url } } } } }", "variables": { "q": "<program>", "limit": 5 } }`

```json
{ "data": { "search": { "programSets": { "nodes": [
    { "title": "Radiowissen", "image": { "url": "https://api.ardmediathek.de/image-service/images/urn:ard:image:...?w={width}" } } ] } } } }
```

`items: 'data.search.programSets.nodes'`, `image: 'image.url'`, `name: 'title'`. Adressen innehåller platshållaren `{width}` (bredden
i pixlar, som tjänsten inte fyller i själv); `rewrite` sätter in 600.

### Den tillåtna bildadressen (`allow`)

Svaret från en tjänst är **främmande text**. Sidan ”Handy” laddar sedan bilden i displayens webbläsare, därför
gäller: **Det som inte passar `allow` hämtas varken eller visas.** En källa som pekar på en annan adress (en
spårningsbild, en sida hos en tredje part, `http://` i stället för `https://`) kan på så vis inte smuggla in en bild.

`allow` är ett reguljärt uttryck (JavaScript) som kontrolleras mot adressen **så som den står i svaret** (före `rewrite`).
Regler som visat sig fungera:

- Börja med `^https:\/\/` (inget `http`, ingen del i mitten). `^` i början är viktigt: utan det passar även
  `https://ond.example/?u=https://static-cdn.sr.se/…`.
- **Lås servernamnet**, inte bara ”någon bild”: `^https:\/\/[a-z0-9-]+\.mzstatic\.com\/` (Apples bildserver),
  `^https:\/\/static-cdn\.sr\.se\/`, `^https:\/\/api\.ardmediathek\.de\/`. Skriv punkter i namnet som `\.`, annars står punkten för
  ”vilket tecken som helst”.
- Mer exakt är bättre: vid SR:s avsnittssökning är det `^https:\/\/static-cdn\.sr\.se\/images\/\d+\/[\w-]+\.(?:jpe?g|png|webp)$`, så att
  `rewrite` säkert kan dela upp sökvägen.
- `rewrite` får böja adressen **till en annan server** (SR: `static-cdn.sr.se` → `image-api.sr.se`). Den nya
  adressen kontrolleras **inte** mot `allow` igen: den kommer från koden, inte från svaret. Därför står `rewrite` i
  koden och inte i inställningarna.

Displayens webbläsare visar bara adresser som tillägget lämnar i statussvaret (`GET /api/ext/phone/now`, fältet `cover`);
är fältet tomt visar sidan mobilsymbolen.

### Namnjämförelse (`name`, `names`, `match`)

Vissa källor ger **flera träffar** på en lös sökning (ARD hittar tio program på ”Sofie”). För att ingen
främmande bild ska dyka upp kan ett steg kräva att postens namn passar mobilen:

- `name`: sökvägen till namnet **i posten** (t.ex. `title`, `document.title`, `name`);
- `names`: vilka uppgifter från mobilen som jämförs (`['artist', 'album', 'title']`);
- `match`: hur jämförelsen sker. Jämförs gör alltid **bara ordalydelsen**: med små bokstäver, utan skiljetecken
  (`Lundströms Bokradio` = `lundströms bokradio`).

| `match` | Träff om … | När? |
|---|---|---|
| `equal` | namnet är exakt mobilens text | lös sökning, men titeln är entydig (SR-avsnitt) |
| `either` | det ena **innehåller** det andra (mobilens text i namnet eller tvärtom) | Appen lägger till något (”Program – Avsnitt 3”) eller kortar (ARD) |
| `part` | lika, eller namnet (från sex bokstäver) finns i mobilens text; vid flera vinner det längsta | lång lista med korta namn (SR: ”P3” ska inte träffa varje titel med ”P3”) |

Utan `name` gäller den **första** posten vars bildadress är tillåten (Apple: `limit=1`, sökningen är redan exakt nog).

## 3. Prova: `tools/phone-cover-try.js`

Du behöver varken box eller mobil: skriptet körs med Node (från 18) på din egen dator och använder samma filer
som tillägget (`extensions/phone/covers.js`).

### 3.1 `find`: de inbyggda källorna som på boxen

```powershell
node tools/phone-cover-try.js find --artist "Hubert von Goisern" --album "Eswaramoi 1992-1998" --title "Koa Hiatamadl"
node tools/phone-cover-try.js find --title "Molly Sandén – Längtar efter nästa steg" --sources sr,ard
```

Utskrift (utdrag): varje fråga som ställs och vad som blev av den:

```
  GET https://itunes.apple.com/search?entity=album&limit=1&term=Hubert%20von%20Goisern%20Eswaramoi%201992-1998
  itunes: picture https://is1-ssl.mzstatic.com/image/thumb/.../600x600bb.jpg
Cover: https://is1-ssl.mzstatic.com/image/thumb/.../600x600bb.jpg
```

Raden efter frågan säger vad som hände med svaret:

| Rad | Betydelse |
|---|---|
| `<källa>: picture <adress>` | Träff, det här är bilden (efter `rewrite`) |
| `<källa>: no entry that fits` | Svaret kom, men ingen post hade en tillåten bild eller passande namn |
| `<källa>: answer 404` (eller 410, 500) | Tjänsten avvisade frågan; källan är förlorad för den här frågan |
| `<källa>: nothing to ask (a field the question needs is empty)` | En platshållare var tom (t.ex. ingen titel angiven) |
| `(list from the day before)` | Listan kom från mellanlagret |

`--sources` tar namnen från `coverOrder`; utan det frågas alla tre i standardordningen.

### 3.2 `probe`: prova en ny källa eller en annan sökväg

`probe` ställer **en** fråga, visar svarets form, listar alla ställen där **en bild kan finnas** och säger
vad tillägget skulle ta av uppgifterna. Ingenting sparas, du ändrar bara alternativen tills resultatet stämmer.

```powershell
node tools/phone-cover-try.js probe "https://itunes.apple.com/search?entity=album&limit=3&term={artist+album|title}" `
  --artist "Hubert von Goisern" --album Eswaramoi `
  --items results --image artworkUrl100 --allow "^https://[a-z0-9-]+\.mzstatic\.com/"
```

| Alternativ | Motsvarar fältet |
|---|---|
| (första argumentet) | `url`, med samma platshållare |
| `--artist --album --title` | de uppgifter mobilen skulle ange |
| `--method POST --body '{...}'` | `method`, `body` (JSON, platshållare tillåtna) |
| `--items <sökväg>` | `items` |
| `--image <sökväg>` | `image` |
| `--allow <regex>` | `allow` (utan snedstreck runt om, stora/små bokstäver spelar ingen roll) |
| `--name <sökväg> --names artist,album,title --match equal\|either\|part` | `name`, `names`, `match` |

Utskriften har tre delar:

1. **Svarets form** (`results: list of 1`, `results.0.artworkUrl100 = "https://…"`, …): här läser du av hur sökvägarna heter.
2. **Ställen som ser ut som en bild** (`places that look like a picture`): allt som börjar med `http` och ser ut som en bild.
   Därifrån tar du sökvägen. Exempel: står där `results.0.artworkUrl100` är `--items results --image artworkUrl100` rätt
   (delen fram till talet är `items`, resten `image`).
3. **Vad tillägget skulle ta** (`with --items … --image … the extension takes:`): bildadressen eller `(nothing: …)`. Efter det
   kommer de vanligaste skälen: fel sökväg, ingen post som passar titeln eller en adress som inte är tillåten.

`probe` tillämpar **ingen `rewrite`** (det är kod): du ser adressen så som svaret ger den, i exemplet
`100x100bb`-versionen. `find` visar adressen efter `rewrite`.

### 3.3 Vad du kan ändra och prova

| Ändring | Verkan / vad du bör kontrollera |
|---|---|
| `--image artworkUrl60` i stället för `artworkUrl100` | mindre bild; stämmer sökvägen ändras bara storleken i adressen |
| ändra `--items results` (t.ex. `result`) | `(nothing …)` och `--items points at something that is not a list`: sökvägen till listan är fel |
| ändra ett tal i sökvägen (`results.1.…`) | den andra i stället för den första posten; så ser du om svaret över huvud taget har flera |
| `limit=1` → `limit=5` i adressen | Apple ger fler poster; utan `name` tas ändå den första med tillåten bild |
| `entity=album` → `entity=song` (iTunes) | andra poster: `artworkUrl100` finns också där, sökvägen är densamma, träffarna ändras |
| `country=DE` i iTunes-adressen | butikerna skiljer sig; vissa album finns bara i en |
| `--allow` för snävt (`…\.example\.com`, tjänsten ger `cdn.example.net`) | `(nothing …)`: adressen finns men är inte tillåten; prova först med `^https://`, ange sedan servernamnet |
| utelämna `--allow` | `^https?://`: allt tillåtet; **bara för att prova**, aldrig så i `SOURCES` |
| `--match equal` → `either` → `part` | från strängt till löst; för löst ger fel bilder, för strängt inga alls |
| `--names title` → `artist,album,title` | vad posten jämförs med |
| SR: `--image programimagewide` i stället för `programimage` | den breda versionen (16:9) i stället för den kvadratiska; displayen visar en kvadrat, därför tar tillägget `programimage` |
| SR: `--image programimagetemplate` | samma fil **utan** `?preset=…`, alltså i full storlek (för stor för en Pi) |

Visar `probe` ingenting fast tjänstens webbsida har bilder svarar tjänsten ofta med **HTML** i stället för JSON (`the answer is
not JSON`): då finns det inget gränssnitt där som tillägget kan läsa. Tillägget läser bara JSON.

## 4. Ange en egen källa i webbappen

Webbapp → Inställningar → System → Telefonstream → kortet ”Omslagskällor”, under listan med ordningen. Det finns **en egen källa** av fyra
fält; är alla fyra tomma räknas den inte. I listan ”Källornas ordning” heter den **Egen källa** och kan
flyttas där som de andra. För att stänga av den tömmer du de fyra fälten.

| Fält | Krävs | Vad som ska stå där | Motsvarar fältet |
|---|---|---|---|
| **Namn** | ja | ett namn åt dig, upp till 40 tecken | (bara för visning) |
| **Adress** | ja | sökningens adress, med minst en platshållare från avsnitt 2 (`{artist}`, `{album}`, `{title}`, `{artist\|album\|title}` osv.) | `url` |
| **Sökväg till bilden** | ja | **hela vägen** till bildadressen i JSON-svaret, t.ex. `results.0.image` eller `data.0.cover.url`; ett tal är en plats i en lista | `items: ''` och `image` |
| **Bildernas server** | ja | bara **namnet** på servern som bilderna kommer från, t.ex. `img.example.de`; `*.example.de` tillåter alla dess underservrar | `allow` (byggs av det) |

En **sökväg till bilden** som `results.0.image` betyder: ta namnet `results` i svaret, i det den första posten (räkning från 0),
i den `image`. Det är skrivsätt 2 från avsnitt 2, en väg från svaret. Det läses **alltid exakt den angivna platsen** (den
första träffen om du skriver `0`); att välja en post efter dess namn kan bara de inbyggda källorna. Sökningen bör
alltså ställas så att den första träffen är den rätta (till exempel `limit=1`).

Exempel, Apples sökning (bara Apples lilla 100-pixelsversion, någon `rewrite` finns inte här):

| Namn | Adress | Sökväg till bilden | Bildernas server |
|---|---|---|---|
| Apple liten | `https://itunes.apple.com/search?entity=album&limit=1&term={artist+album\|title}` | `results.0.artworkUrl100` | `*.mzstatic.com` |

**Reglerna som gäller för egna källor.** Boxen hämtar den adress någon skrivit in och tillåter bilder därifrån.
Därför kontrollerar tillägget strängare än för de inbyggda källorna (`buildCustom` i `covers.js`):

- **`https://` och ett namn på internet.** Ingen IP-adress, ingen port (`:8080`), ingen inloggning i adressen (`användare:pw@`),
  inget namn från hemnätet (`.local`, `.lan`, `.home`, `.internal`, `localhost` och liknande). Servernamnet får inte
  innehålla någon platshållare.
- **Adressen kontrolleras vid varje fråga.** Tillägget frågar namntjänsten vart namnet pekar och frågar **inte** om
  så mycket som en av adresserna hör till den här boxen, en enhet i hemnätet eller ett särskilt område (10.x, 127.x, 169.254.x, 172.16–31.x,
  192.168.x, 100.64–127.x, fe80::, fc00::/7). Pekar ett namn in i hemnätet först mellan kontrollen och anslutningen stoppar https det: en router eller NAS har inget certifikat för namnet, så ingen fråga når fram.
- **Ingen omdirigering.** Svarar servern med en hänvisning till en annan adress avbryts frågan: den andra adressen skulle inte vara
  kontrollerad.
- **Bara bilder från den angivna servern**, med `https://` (`allow`, se avsnitt 2). `img.example.de` tillåter **inte** `img.example.de.ond.example` och
  `ond.example/https://img.example.de/`.
- **Sökvägen** består bara av bokstäver, siffror, `_`, `-` och punkter (högst 80 tecken). Det finns inget val med klamrar
  (`a[0]`) och inga uttryck.
- **Bara `GET`**, inga rubrikrader, inget innehåll: en källa som behöver en nyckel eller en POST hör hemma i koden (avsnitt 5).
- **Högst 2 MB svar** (enligt serverns uppgift), 8 sekunders tid.
- Det sparas i en fil hos tillägget (`cover-sources.json` i datamappen), inte i inställningarna; ändringar gäller direkt,
  boxen frågar efter alla omslag på nytt.

Stämmer en uppgift inte sparar kortet **ingenting** och säger vad som är fel (namn, adress, platshållare, sökväg till bilden eller
bildernas server). Vad en källa sedan gör ser du med skriptet:

```powershell
node tools/phone-cover-try.js find --artist "radioWissen" --custom quelle.json --sources custom1
```

`quelle.json` är en lista med kortets källa (en post), fältens namn är nycklarna: `[{ "name": "BR", "url": "https://…{title}",
"image": "items.0.cover.url", "host": "img.example.de" }]`. Skriptet kontrollerar den med samma regler (`row 2: the field "url" is wrong`) och
frågar sedan som boxen. Så hittar du först sökväg och server med `probe` (som visar hela sökvägen som `results.0.artworkUrl100`),
provar källan med `find --custom` och anger den först därefter i webbappen.

## 5. Lägga till en ny källa i koden (exempel)

För en källa som behöver **mer** än den ena källan från avsnitt 4 (val av en post efter dess namn, omräkning av bildadressen som hos Apple och SR, en POST som hos ARD, flera steg) skriver du den i koden; den består av några få rader. Som exempel en
**påhittad** källa `br` för en tjänst som svarar på `https://api.example-br.de/search?q=<text>` med
`{ "items": [ { "name": "…", "cover": { "url": "https://img.example-br.de/….jpg" } } ] }`. (**Bayerischer Rundfunk**
självt täcks redan via ARD Audiothek: där ger t.ex. ”radioWissen” programmet ”Radiowissen” från Bayern 2 med bild.
Exemplet är alltså bara en mall, ingen färdig BR-källa.)

1. **Kontrollera gränssnittet.** `node tools/phone-cover-try.js probe "https://api.example-br.de/search?q={artist|album|title}" --artist "radioWissen"`
   Är svaret JSON? Vilka ställen ser ut som en bild? Här: `items.0.cover.url`, listan är `items`, i posten
   `cover.url`, namnet `name`.
2. **Ändra alternativen tills `probe` nämner rätt bild:**
   `--items items --image cover.url --allow "^https://img\.example-br\.de/" --name name --names artist,album,title --match either`
3. **För in den i `SOURCES`** (`extensions/phone/covers.js`):

   ```js
   {
     id: 'br',
     label: 'BR',
     setting: 'coverBr',
     steps: [
       {
         url: 'https://api.example-br.de/search?q={artist|album|title}',
         items: 'items',
         name: 'name',
         names: ['artist', 'album', 'title'],
         match: 'either',
         image: 'cover.url',
         allow: /^https:\/\/img\.example-br\.de\//i,
       },
     ],
   },
   ```

4. **I manifestet** (`extensions/phone/manifest.json`):
   - under `settings`: `"coverBr": { "type": "boolean", "default": true }`;
   - under `ui.items` vid posten `coverOrder` i `choices`: `{ "value": "br", "label": "BR" }`, och
     förläng `default` för `coverOrder` (i `settings`) med `br`: `"itunes,sr,ard,br"`;
   - en brytare `{ "key": "coverBr", "label": "BR", "help": "…" }` bland de andra källorna.
5. **Översätt texterna.** Hjälptexten för den nya brytaren hamnar (på tyska) i alla språkfiler
   `src/backend-api/src/mupi-app/i18n/<språk>.json` (nyckeln är den tyska texten) och i `_source.json`. Varumärkesnamn som ”BR”
   behöver ingen översättning.
6. **Testa.** Skriv i `extensions/phone/test/phone.test.js` ett test efter mönstret ”the picture in an answer”
   (`covers.pickCover(step, svar, track)` med ett verkligt svar, ett med främmande bildserver och ett utan träff).
   `node --test extensions/phone/test/phone.test.js`.
7. **Höj versionen** (`manifest.json`), paketera (`node tools/mpx/pack.mjs phone`), komplettera den här sidan (`src/backend-api/src/manual/content/de/erweiterungen/handy-stream-cover.md`, och översättningarna bredvid).

## 6. Gränser och anmärkningar

- **Bara JSON**, bara `GET` eller `POST`, ingen inloggning, inga nycklar i adressen: tjänster som kräver en nyckel hör
  inte hemma i ett program som körs på många boxar.
- **En fråga per titel och källa**, aldrig fler (mellanlagret rymmer de senaste 100 albumen). Tjänsterna är offentliga
  gränssnitt: följ användarvillkoren; tillägget presenterar sig med `user-agent: MuPiBox`.
- **Inofficiella gränssnitt kan ändras.** Avsnittssökningen hos Sveriges Radio (`web-api.sr.se`) är webbplatsens
  sökning; SR:s öppna gränssnitt har ingen sökning längre (svar 410). Ändrar SR svaret faller det här steget tyst bort
  (`no entry that fits` eller `answer 4xx`), och nästa steg frågas. `phone-cover-try.js find` visar det direkt.
- **Titeln måste säga något.** Anger en app varken artist, album eller titel frågas ingenting.

## 7. Var saker finns

| Fil | Innehåll |
|---|---|
| `extensions/phone/covers.js` | `SOURCES`, `sourceOrder`, `fill`, `getPath`, `pickCover`, `createCoverFinder`, för den egna källan `buildCustom`, `isPublicAddress` |
| `extensions/phone/api.js` | `lookupCover` (när det frågas, mellanlager, `coverKey`), `readSettings` |
| `extensions/phone/manifest.json` | inställningarna `coverLookup`, `coverOrder`, `coverItunes`, `coverSr`, `coverArd` och kortet ”Omslagskällor” |
| `extensions/phone/api.js` | också rutterna `coverform` och `coversave` för den egna källan (bara vid inloggning), filen `cover-sources.json` |
| `tools/phone-cover-try.js` | skriptet för att prova (`find`, `probe`, `find --custom`) |
| `extensions/phone/test/phone.test.js` | testerna (`covers.*`, ”the finder …”, ”the box asks the sources …”) |
