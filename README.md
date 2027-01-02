# Trenažer – virtualne poti

Program za vožnjo lastnih posnetih poti (s Hammerhead Karoo 2) na pametnem trenažerju. Trenažer se sproti prilagaja naklonu poti, hitrost pa se računa iz tvoje moči, teže in naklona.

## Zagon

1. Prenesi datoteko **`trenazer.html`** (gumb *Download raw file*).
2. Odpri jo v **Chromu ali Edgu** na računalniku (dvoklik ali povleci v okno brskalnika).
3. Izberi kolesarja. Meni ima štiri dele:
   - **Vadba:** izbereš vožnjo po poti ali strukturirano vadbo (ERG) in začneš;
   - **Knjižnica:** dodajaš in urejaš poti in vadbe;
   - **Statistika:** forma, priporočilo za danes, napredek, kakovost vožnje, poti, moč in FTP;
   - **Nastavitve:** podatki kolesarja, naprave, viri podatkov in način vožnje.

Nič ni treba nameščati. Bluetooth deluje samo v Chromu in Edgu (ne v Firefoxu ali Safariju, ne na iPhonu ali iPadu).

## Kaj zna

- **Več kolesarjev:** vsak ima svoje podatke (starost, teža, FTP, maks. utrip, teža kolesa) in svoj arhiv.
- **Poti:** naloži FIT ali GPX datoteko. Poti so skupne za vse kolesarje, skupaj z najboljšimi časi. Če GPX nima višin (npr. načrtovana pot), jih program prenese iz modela terena Open-Meteo (potrebuje internet).
- **Naprave prek Bluetootha:**
  - trenažer s standardom FTMS (preizkušeno za Elite Suito-T): naklon, moč, kadenca;
  - merilec moči (npr. Magene P505): moč, kadenca, razmerje levo/desno;
  - merilec kadence (Bluetooth senzor hitrosti/kadence);
  - merilec srčnega utripa.
- **Izbira vira** moči (merilec moči ali trenažer) in kadence (merilec kadence, merilec moči ali trenažer). Če izbrani vir ne pošilja podatkov, program samodejno uporabi drugega.
- **Jakost naklona** (0–150 %): koliko naklona čuti trenažer; med vožnjo jo spreminjaš z gumboma −/+ ali s puščicama gor/dol. Hitrost se vedno računa iz pravega naklona.
- **Glajenje naklona** (malo, srednje, močno) in samodejno odstranjevanje nemogočih skokov višine.
- **Smer in začetek poti:** pot lahko voziš obratno in začneš pri poljubnem kilometru.
- **Prikaz moči:** trenutno ali povprečje 1, 2 ali 3 sekund.
- **Prekini in nadaljuj pozneje:** vožnja ali vadba se sproti shranjuje in jo nadaljuješ tam, kjer si ostal, tudi po zaprtju programa.
- **Hitrost v programu** (60–120 %, za vsakega kolesarja posebej): popravek, če se hitrost zdi previsoka ali prenizka. Privzeto 85 %.
- **Zaslon vožnje:**
  - naklon zdaj in naprej;
  - moč in utrip s conami (iz FTP in maks. utripa);
  - hitrost, kadenca, čas, razdalja, višina, kalorije;
  - obris poti, pogled od strani na naslednjih 200 m in višinski profil.
- **Prehrana** za vsakega kolesarja: dnevni jedilnik s 3–7 obroki po izbiri iz domačih, nepredelanih in sezonskih živil po Slovenskih smernicah za prehrano 2025 (Krožnik ravnovesja) in priporočilih NIJZ; količine v gramih in priprava; energija se izračuna iz osnovne porabe (spol, višina, starost, teža, dnevna aktivnost) in vadbe tistega dne (opravljene vožnje ali načrtovana vadba); hujšanje z zmernim primanjkljajem (0,25–0,75 kg na teden, manjši primanjkljaj na dneve trdih treningov, varna spodnja meja, samodejni tedenski popravek glede na vpisano težo; za mlajše od 18 let hujšanja ni); prehranske omejitve (vegetarijansko, brez svinjine, rib, laktoze, glutena, jajc, oreščkov, »ne maram«); zamenjava jedi; neobvezno beleženje pojedenega; seznam za nakup za 1, 3 ali 7 dni. Število obrokov po izbiri: 3, 5 ali 6 ali poljubno (zajtrk, dopoldanski prigrizek, malica, prigrizek pred kosilom, kosilo, popoldanski prigrizek, večerja, prosti prigrizek kadarkoli čez dan); energija se razdeli sorazmerno. **Svoji obroki in baza živil:** vsak obrok lahko zamenjaš s tem, kar res ješ (iz baze ~140 živil, tudi kruh, pica, salama, čokolada, gel, pivo …, ali iz katere koli jedi), po želji za vso mizo; svoja živila z vrednostmi z embalaže; moje jedi (recepti), ki jih lahko program predlaga v jedilniku od naslednjega dne naprej ob upoštevanju omejitev; opozorilo, če obrok ne ustreza omejitvam ali zdravju; baza je skupna za družino na NAS-u. **Družinski obroki:** pri vsakem obroku izbereš, kdo je skupaj (privzeto kosilo in večerja za vse); jed ustreza omejitvam vseh, pokaže skupne količine za kuhanje in delež vsakega (po njegovi energiji), »Pojedli smo vsi« vpiše obrok vsem, nakupovalni seznam je lahko za vso družino.
- **Vožnja po srčnem utripu:** trenažer v ERG sam prilagaja moč, da ostaneš v izbrani coni (npr. cona 2), na poti, z videom ali v vadbah »Cona 2 po utripu« (60/90/120 min). 3 minute ogrevanja, nato popravek vsakih 10 s; meje moči in zdravstvene omejitve veljajo; brez signala utripa moč ostane. Cone iz maks. ali pražnega utripa (izbira v profilu).
- **Zdravje** (v Nastavitvah, za vsakega kolesarja): omejitve zdravnika (najvišji utrip, moč, naklon; brez visoke intenzivnosti; beta blokatorji) in stanja (povišan tlak, sladkorna bolezen tip 2, holesterol, protin, kolena/hrbet, astma, nosečnost). Med vožnjo opozorilo ob meji utripa, v ERG samodejno zmanjšanje moči, na poti prepolovljen naklon; naklon in moč omejena; priporočila in jedilnik se prilagodijo. Pri stanjih, ki potrebujejo osebni načrt (ledvice, srce, ritem, inzulin, motnje hranjenja), se hujšanje in intenzivne vadbe izklopijo. Program ne postavlja diagnoz.
- **PIN za kolesarja**: ob izbiri kolesarja program vpraša za PIN (zaščita v družini, ne pred vdorom).
- **Statistika** za vsakega kolesarja, v petih zavihkih:
  - **Pregled:** seštevki (ta teden, mesec, leto, vse) s primerjavo z enakim delom prejšnjega obdobja; forma danes z barvno lestvico (preobremenjen, trening deluje, ravnovesje, svež) in oceno, čez koliko dni boš spočit; **priporočilo za danes** (vadba iz knjižnice, lažja možnost, pot ali počitek, z napovedjo forme za jutri); graf kondicije, utrujenosti in forme (6 tednov, 3 mesece, 1 leto); mesečni koledar voženj; obremenitev po tednih in conah moči s priporočenim razponom; krivulja moči in ocena FTP;
  - **Napredek:** letni cilji (razdalja, vzpon, FTP) z napovedjo; teža in W/kg skozi čas; jutranji utrip v mirovanju z opozorilom, ko je več dni višji od običajnega; mejniki (rekordi moči, kilometri, vzponi, W/kg, rednost);
  - **Kakovost vožnje:** aerobni razkorak utripa in moči pri enakomernih vožnjah; ravnovesje leva/desna noga; kadenca (porazdelitev, v hrib, na ravnem); čas v conah moči in utripa z razmerjem lahko/trdo;
  - **Poti:** vsi poskusi na izbrani poti, samodejno najdeni vzponi z rekordom in povprečjem;
  - **Moč in FTP:** razvoj FTP (samodejna ocena iz zadnjih 6 tednov), krivulja moči, rekordi, čas v conah, prevožene poti, seznam vseh voženj, podrobnosti in izvoz TCX za Strava.
- **Starost se upošteva:** utrujenost se pri starejših računa iz daljšega obdobja (7 dni do 35 let, 9 dni pri 46 letih, največ 10), meja preobremenitve je prej (od −30 do −20), maks. utrip po formuli Tanaka (208 − 0,7 × starost), priporočena tedenska obremenitev je nižja.
- **Uvoz voženj s Karooja** (FIT): štejejo se v formo, rekorde, oceno FTP in koledar; ista datoteka lahko postane tudi pot. Vožnje brez merilca moči dobijo obremenitev iz srčnega utripa (hrTSS), kalorije pa oceno iz utripa.
- **Vadbe v načinu ERG** (trenažer drži ciljno moč):
  - 23 vgrajenih vadb: testi FTP (20 min, ramp), hujšanje, vzdržljivost, sweet spot, prag, VO2max (tudi 30/15 po Rønnestadu), šprint, regeneracija;
  - moč v % FTP, zato vsaka vadba ustreza vsem kolesarjem;
  - urejevalnik lastnih vadb in uvoz datotek Zwift (.zwo) ter ERG/MRC;
  - med vadbo: težavnost ±5 %, preskok intervala, preklop na način naklona, izenačevanje moči z merilcem moči;
  - vadba po izbrani poti ali po ravni krožni cesti;
  - po testu program izračuna FTP in ga ponudi v posodobitev.
- **Video poti** (preizkusna različica): k poti iz Karooja dodaš video (npr. DJI Osmo Action), ki se med vožnjo predvaja tako hitro, kot voziš. Usklajevanje s Karoojem je samodejno iz časa snemanja, z ročnim popravkom; pot lahko obrežeš (npr. začetek brez signala GPS). Videi so na NAS-u v mapi za videe. Pred vožnjo izbereš zaslon **Z videom** (video čez cel zaslon, podatki čez sliko) ali **Brez videa** (navaden zaslon); med vožnjo lahko preklopiš. Pri obratni smeri se video ne predvaja.
- **Testni način** brez naprav (moč z drsnikom; pri vadbah sledi cilju).

## Namestitev na NAS (ZimaOS ali drug Docker)

Na NAS-u tečeta dva kontejnerja (`docker-compose.yml`):
- **trenazer-app** (Node.js, `server.js`): streže program in shranjuje podatke družine (kolesarji, poti, vadbe, arhiv) v mapo na NAS-u, zato so enaki na vseh računalnikih;
- **trenazer-https** (Caddy): doda varno povezavo **https**, brez katere Chrome ne dovoli Bluetootha.

1. Na NAS-u ustvari mapo `/DATA/AppData/trenazer-https/www` in vanjo skopiraj `trenazer.html` in `server.js`.
2. V `docker-compose.yml` zamenjaj `192.168.1.50` z IP naslovom NAS-a (trikrat). Caddy se do strežnika poveže prek vrat 8086 na NAS-u (ZimaOS kontejnerjev ne poveže po imenu).
3. Namesti kot aplikacijo po meri (ZimaOS: App Store → **+** → **Install a customized app**).
4. Odpri `https://<IP NAS-a>:9443`.
5. **Na vsakem računalniku enkrat namesti certifikat**: z NAS-a prenesi `/DATA/AppData/trenazer-https/data/caddy/pki/authorities/local/root.crt`, ga dvoklikni → *Namesti potrdilo* → *Lokalni računalnik* → **Zaupanja vredni korenski overitelji potrdil**, nato `chrome://restart`.

Nova verzija: v mapi `www` zamenjaš `trenazer.html` in pritisneš Ctrl + F5 (ob spremembi `server.js` še ponovno zaženeš `trenazer-app`). Podatki so v `/DATA/AppData/trenazer-https/podatki` (navadne JSON datoteke). V *Nastavitve → O programu* piše, ali se podatki shranjujejo na NAS.

## Zavihek NAS

- **Posodobitev programa:** izberi novo `trenazer.html` (in po potrebi `server.js`) in klikni **Posodobi**. Program datoteko preveri, prejšnjo verzijo shrani (gumb **Povrni prejšnji program**) in se sam znova naloži. Strežnik se po posodobitvi `server.js` sam znova zažene.
- **Naloži video:** izberi originalne datoteke s kamere; program jih naloži na NAS in jih tam pretvori za trenažer (H.264, 1080p, 60 sličic), več delov združi v en video in po želji izbriše originale. Napredek nalaganja in pretvorbe je viden v programu.
- **Videi na NAS-u:** seznam s trajanjem, velikostjo, obliko in potmi, ki video uporabljajo; pretvorba in brisanje.

Za to mora biti v `docker-compose.yml` mapa programa in mapa za videe zapisljiva, kontejner `trenazer-app` ob zagonu namesti `ffmpeg`, Caddy pa sprejme velike datoteke (`max_size 100GB`).

## Video poti

1. Video naloži v zavihku **NAS** (ali ga kopiraj v `/DATA/Media/trenazer-video`, v Windows `\\<IP NAS-a>\Media\trenazer-video`).
2. V **Knjižnica → Poti** izberi pot (FIT iz Karooja iste vožnje) in klikni **Dodaj video**. Izberi video, preveri usklajenost na prepoznavnem mestu (če ura na kameri ni bila prava, vpiši zamik ali klikni **Začela sta hkrati**) in po želji obreži pot.

## Kje so podatki

Če program odpreš z NAS-a (`server.js`), so vsi podatki na NAS-u in skupni vsem računalnikom: kolesarji, poti, vadbe, vožnje, nastavitve in nedokončane vožnje. Brskalnik hrani le kopijo za primer, ko NAS ni dosegljiv; vadiš lahko nemoteno, spremembe pa se samodejno pošljejo na NAS, ko je spet dosegljiv. Če ga odpreš kot datoteko, so samo v brskalniku tega računalnika. Na GitHub se podatki nikoli ne nalagajo.

Datoteke voženj (`.fit`, `.gpx`, `.tcx`) so v `.gitignore`, da se po pomoti ne naložijo v repozitorij.

## Za razvoj

Izvorne datoteke so v mapi `src/`:

| Datoteka | Vsebina |
|---|---|
| `fit.js` | branje FIT datotek |
| `route.js` | obdelava poti (glajenje višine, naklon) in fizika hitrosti |
| `app.js` | program: zasloni, Bluetooth, vožnja |
| `food.js` | prehrana: živila (hranilne vrednosti, sezona) in jedi |
| `nutrition.js` | prehrana: energija, hujšanje, jedilnik, beleženje, seznam za nakup |
| `health.js` | zdravje: omejitve zdravnika, stanja, prilagoditve vadbe in prehrane, PIN |
| `video.js` | video poti: predvajanje po hitrosti, usklajevanje, obrezovanje |
| `stats.js` | statistika: forma, starost, priporočila, napredek, kakovost, poti, uvoz s Karooja |
| `app.css` | izgled |
| `body.html` | HTML zaslonov |

`trenazer.html` sestaviš z ukazom:

```
python3 src/build.py
```

## Načrt

- **Aplikacija za telefon z dnevnim obvestilom** (še ni izdelana): ob nastavljeni uri (ali dan prej) pokaže jedilnik, vadbo in cilj za ta dan iz NAS-a za izbranega kolesarja; možnost označiti, kaj je pojedeno. Verjetno skupaj z Android APK (PWA/Capacitor, lokalna obvestila).

**Statistika in trening**
- [x] Uvoz zunanjih voženj s Karooja v statistiko (FIT z močjo, utripom in kadenco se šteje v formo, rekorde in oceno FTP; ista datoteka lahko postane tudi pot)
- [x] TSS iz srčnega utripa (hrTSS) za vožnje brez merilca moči
- [x] Priporočilo za danes glede na formo (npr. utrujen → regeneracija, spočit → VO2max), z gumbom za začetek vadbe
- [x] Upoštevanje starosti: regeneracija in priporočila prilagojena starosti, natančnejša formula za maks. utrip (Tanaka)
- [x] Preglednejša statistika: barvna lestvica forme (preobremenjen – trening deluje – optimalno – svež), lepši grafi kondicije in utrujenosti, koledar voženj, cone po tednih, trendi
- [ ] Načrt treninga po tednih (npr. 8 tednov za dvig FTP ali hujšanje)

**Drugo**
- [ ] Aplikacija za Android (APK): obstoječi program v Capacitorju, Bluetooth prek Androida, podatki na NAS-u, APK izdela GitHub
- [ ] Rekord na vzponu med vožnjo (najboljši čas in razlika v živo)
- [ ] PIN za zavihek NAS (PIN za kolesarja je narejen)
- [ ] Predpomnilnik za dolge videe (nekaj deset sekund vnaprej)
- [x] Video poti, ki se predvaja glede na hitrost (posnetek z DJI Osmo Action 4 + sled s Karooja; videi v mapi na NAS-u)
- [ ] Izvoz in uvoz vseh podatkov v eno datoteko (varnostna kopija)
- [ ] Samodejni uvoz voženj s Hammerhead Dashboarda (uradni API; zaenkrat ročno)
