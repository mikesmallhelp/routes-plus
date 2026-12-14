# Tehoreitit – Sovellusmäärittely (`routes-plus`)

## 1. Tarkoitus
**Tehoreitit** on HSL-alueen joukkoliikenteen matka-avustaja, johon käyttäjä tallentaa säännölliset matkansa ja jonka avulla matkan etenemistä sekä vaihtoyhteyksiä seurataan reaaliaikaisesti sijaintitiedon perusteella.

---

## 2. Teknologiapino ja ympäristö
- **Runko:** Next.js (`pnpm create next-app@canary`, noudatetaan generoitua `AGENTS.md`:tä), React 19, TypeScript
- **Tyylit ja UI:** Tailwind CSS v4, shadcn/ui (`base-nova`, neutraali vihreäsävyinen teema), `lucide-react`
- **Tietokanta ja auth:** Prisma ORM + PostgreSQL, Auth.js / NextAuth (Google OAuth)
- **Tiedonhaku ja reaaliaika:** SWR, Digitransit Geocoding v1 & Routing v2 (GraphQL), `gtfs-realtime-bindings` (HSL GTFS-RT mock-ajoneuvotuki)

Projekti luodaan komennolla `pnpm create next-app@canary`, ja sen generoiman `AGENTS.md`-tiedoston ohjeita noudatetaan koko toteutuksessa. Paketinhallintaan ja skriptien ajoon käytetään `pnpm`:ää (`pnpm install`, `pnpm dev`, `pnpm build`). Käytetään uusimpia yhteensopivia kirjastoversioita. Normaalikäytössä sijainti haetaan selaimen Geolocation API:sta; kehityksessä sijainnin voi ohittaa kiinteällä pysäkillä (`NEXT_PUBLIC_MOCK_STOP`) tai GTFS-RT-ajoneuvoa seuraavalla mockilla (`NEXT_PUBLIC_MOCK_VEHICLE_STOP_FIRST` / `..._LAST`).

### Ympäristömuuttujat (`.env.example`)
| Muuttuja | Kuvaus |
|---|---|
| `DIGITRANSIT_API_KEY` | Digitransit API -tilausavain |
| `PRISMA_DATABASE_URL` | PostgreSQL-yhteysosoite |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth -tunnisteet |
| `AUTH_SECRET` | Auth.js-allekirjoitusavain |
| `ADMIN` | Valinnainen yhden admin-käyttäjän sähköpostiosoite käyttötilastoille |
| `DIGITRANSIT_LOG` | `true` lokittaa API-kutsut palvelimella |
| `NEXT_PUBLIC_MOCK_STOP` | Kehitystilan kiinteä pysäkkikoodi (esim. `E6311`) |
| `NEXT_PUBLIC_MOCK_VEHICLE_STOP_FIRST`, `NEXT_PUBLIC_MOCK_VEHICLE_STOP_LAST` | Kehitystilan liikkuva ajoneuvo pysäkkivälillä |

### Mock-testaus
Kehitystyössä ja testauksessa käyttäjän sijainti voidaan simuloida `.env.local`-muuttujilla ilman oikeaa liikkumista (palvelin palauttaa sijainnin `/api/mock-user-position`-reitistä):
- **Liikkuva ajoneuvo (`NEXT_PUBLIC_MOCK_VEHICLE_STOP_FIRST` ja `NEXT_PUBLIC_MOCK_VEHICLE_STOP_LAST`):** Asetetaan välin alku- ja loppupysäkkikoodi (esim. `E6311` → `V1307`). Sovellus etsii HSL:n GTFS-RT-ajoneuvoseurannasta kyseisen pysäkkivälin kautta kulkevan aktiivisen vuoron suodattaen suunnan (`directionId`) ja lähtöajan (`startTime`) mukaan, ja päivittää käyttäjän sijainniksi ajoneuvon reaaliaikaisen GPS-sijainnin. Ensimmäisenä osunut ajoneuvo lukitaan (`tripKey` / `vehicleId`), jotta mock-seuranta pysyy samassa bussissa koko välin ajan eikä hyppää toiseen saman linjan vuoroon. Tämä menee etusijalle kiinteään pysäkkimockiin nähden.
- **Kiinteä pysäkki (`NEXT_PUBLIC_MOCK_STOP`):** Asetetaan yhden pysäkin koodi (esim. `E6311`), jolloin käyttäjän sijainti lukitaan pysäkin koordinaatteihin odotustilan testaamista varten.
- Jos kumpikaan muuttuja ei ole asetettu, käytetään selaimen omaa Geolocation API -sijaintia.

---

## 3. Käyttöliittymäkuvat

Kuvat ovat mobiilipainotteisia rautalankamalleja (kapea yksipalstainen asettelu, vihreä pääväri, korttipohjainen näkymä). Rautalankakuvissa käytetään emojeja (`🚶`, `🚌`, `🚆`) luettavuuden vuoksi, mutta varsinaisessa sovelluksessa kaikki kulkuneuvo- ja kävelyikonit toteutetaan yhtenäisinä oikealle osoittavina ikoneina (`lucide-react` ja tarvittaessa pienet inline-SVG:t). Kirjautumisen jälkeen sovelluksen ylätunniste (`Tehoreitit`, käyttäjätunnus ja `Ulos`-painike) sekä alalaidan versiotunniste (`Versio <versio>, <pp.kk.vvvv hh:mm>`) näkyvät kaikissa näkymissä. Jos `ADMIN`-ympäristömuuttujassa määritelty käyttäjä on kirjautuneena, alalaidassa näytetään myös viimeisen 24 tunnin ja 30 vuorokauden 5 eniten Digitransit-kutsuja tehnyttä käyttäjää. Jos tallennettuja matkoja ei vielä ole, käyttäjä ohjataan suoraan matkan lisäykseen (3.2); muuten avautuu reaaliaikainen seuranta (3.4–3.6).

### 3.1 Kirjautuminen (`/`)
```text
┌───────────────────────────────────────┐
│                                       │
│              Tehoreitit               │
│                                       │
│  Seuraa joukkoliikenteen reittejä     │
│           reaaliaikaisesti            │
│                                       │
│  [       Kirjaudu Google-tilillä    ] │
│                                       │
│  Kirjautumalla hyväksyt               │
│  tietosuojaselosteen                  │
└───────────────────────────────────────┘
```
- Kirjautumaton käyttäjä näkee vain tämän kortin; kaikki matka- ja seurantatiedot vaativat voimassa olevan Google-istunnon.
- Linkki `/privacy` avaa suomenkielisen tietosuojaselosteen.

### 3.2 Matkan lisäys (osoitehaku)
```text
┌───────────────────────────────────────┐
│ Tehoreitit      nimi@esimerkki  [Ulos]│
├───────────────────────────────────────┤
│ Tallennetut matkat:                   │
│ ┌───────────────────────────────────┐ │
│ │ Kivilammentie 1 → Talvelantie 6 × │ │
│ │ Kaikki: [530] [560]               │ │
│ └───────────────────────────────────┘ │
│                                       │
│ Lisää matka                           │
│ Lähtöpaikka                           │
│ [ esim. Kaivokatu 1                 ] │
│ Määränpää                             │
│ [ esim. Nuuksiontie 84              ] │
│ [            Hae reitit             ] │
│ [     Näytä reaaliaikaiset reitit   ] │
└───────────────────────────────────────┘
```
- Osoitekenttien automaattinen täydennys aktivoituu vähintään 2 merkillä ja rajaa ehdotukset HSL-kuntiin. Ehdotuksen valinta tallentaa sekä osoitetekstin että koordinaatit.
- Yläosassa listataan tallennetut matkat linjasuodattimineen; `×`-painike poistaa matkan.
- `Hae reitit` hakee yhteydet ja avaa näkymän 3.3. `Näytä reaaliaikaiset reitit` näkyy, kun matkoja on vähintään yksi, ja siirtää seurantanäkymään.

### 3.3 Reittitulokset ja liikennevälinesuodatus
```text
┌───────────────────────────────────────┐
│ Tehoreitit      nimi@esimerkki  [Ulos]│
├───────────────────────────────────────┤
│ Kaivokatu 1 → Nuuksiontie 84          │
│                                       │
│ Valitse liikennevälineet napauttamalla│
│ 1× sisällytä · 2× poista · 3× tyhjennä│
│ [ ✓ 245 ]  [ E ]  [ ✕ 243 ]           │
│                                       │
│ Näytä reitit joissa on:               │
│ (●) Kaikki valitut  ( ) Jokin valit.  │
│                                       │
│ [ Keskeytä ]          [ Matka valmis ]│
│                                       │
│ ┌───────────────────────────────────┐ │
│ │ 1. Yhteys                         │ │
│ │ 🚶 Kaivokatu 1 → Kävely     21.24 │ │
│ │ 🚆 H0064 Helsinki [E]       21.27 │ │
│ │    E6038 Espoo              21.52 │ │
│ │ 🚶 Kävely                         │ │
│ │ 🚌 E6027 Espoon as. [245]   21.55 │ │
│ │    E6938 Haltia             22.18 │ │
│ │ 🚶 Kävely → Nuuksiontie 84  22.19 │ │
│ └───────────────────────────────────┘ │
└───────────────────────────────────────┘
```
- Linjanappia napauttamalla tila kiertää järjestyksessä: `ei valintaa → sisällytä (vihreä ✓) → poista (punainen yliviivattu ✕) → ei valintaa`.
- `Kaikki valitut` (`AND`) vaatii, että kaikki vihreät linjat ovat yhteydessä; `Jokin valituista` (`OR`) vaatii vähintään yhden. Punaisella poistetut linjat suljetaan aina pois.
- `Yhteys`-kortit näyttävät haetut reitit (tavoitteena enintään 15 seuraavaa yhteyttä) ja päivittyvät heti suodattimien mukaan (kulkuneuvoikoni, lähtö- ja poistumispysäkki koodeineen, linja ja kellonajat).
- `Keskeytä` palaa lisäämättä matkaa. `Matka valmis` tallentaa matkan suodattimineen, minkä jälkeen voi lisätä uuden matkan tai siirtyä reaaliaikaiseen seurantaan.

### 3.4 Reaaliaikainen seuranta – yleisnäkymä
```text
┌───────────────────────────────────────┐
│ Tehoreitit      nimi@esimerkki  [Ulos]│
├───────────────────────────────────────┤
│ Reitit    [Päivitä reitit] [ Muokkaa ]│
│ Päivitetty 20.38                      │
│                                       │
│ Kaivokatu 1 → Nuuksiontie 84        × │
│ Kaikki: [245]                         │
│                                       │
│ ┌───────────────────────────────────┐ │
│ │ 1. Yhteys                         │ │
│ │ 🚶 Kaivokatu 1 → Kävely     21.24 │ │
│ │ 🚆 H0064 Helsinki [E]       21.27 │ │
│ │    E6038 Espoo              21.52 │ │
│ │ 🚶 Kävely                         │ │
│ │ 🚌 E6027 Espoon as. [245]   21.55 │ │
│ │    E6938 Haltia             22.18 │ │
│ │ 🚶 Kävely → Nuuksiontie 84  22.19 │ │
│ └───────────────────────────────────┘ │
│ ┌───────────────────────────────────┐ │
│ │ 2. Yhteys                         │ │
│ │ 🚶 Kaivokatu 1 → Kävely     21.54 │ │
│ │ 🚆 H0064 Helsinki [U]       21.57 │ │
│ │    E6038 Espoo              22.22 │ │
│ │ 🚶 Kävely                         │ │
│ │ 🚌 E6027 Espoon as. [245]   22.25 │ │
│ │    E6938 Haltia             22.48 │ │
│ │ 🚶 Kävely → Nuuksiontie 84  22.49 │ │
│ └───────────────────────────────────┘ │
└───────────────────────────────────────┘
```
- Kun mikään tallennettu matka ei ole aktiivisessa odotus- tai matkatilassa, näytetään yleisnäkymä: kaikki tallennetut matkat järjestetään käyttäjän sijainnin mukaan (lähin lähtöpaikka ensin) ja jokaiselle listataan suodattimia vastaavat tulevat yhteydet (`1. Yhteys`, `2. Yhteys`, ...).
- `Päivitä reitit` hakee ajantasaiset yhteydet heti uudelleen (muuten päivitys tapahtuu automaattisesti 30 s välein), ja `Muokkaa` avaa matkojen lisäys- ja poistonäkymän (3.2).

### 3.5 Reaaliaikainen seuranta – odotustila pysäkillä
```text
┌───────────────────────────────────────┐
│ Tehoreitit      nimi@esimerkki  [Ulos]│
├───────────────────────────────────────┤
│ Reitit                     [ Muokkaa ]│
│ Päivitetty 12.40.15                   │
│                                       │
│ Kivilammentie 1 → Talvelantie 6       │
│ Kaikki: [530] [560]                   │
│                                       │
│ ┌─(vaaleanharmaa, himmennetty)──────┐ │
│ │ Matkustettu                       │ │
│ │ 🚶 Kävely →  Kolmperänristi 11.55 │ │
│ │  ⋮                               │ │
│ │ 🚶 Kävely →  Ikea Espoo     12.22 │ │
│ └───────────────────────────────────┘ │
│ ┌─(sininen reunus)──────────────────┐ │
│ │ Saapuu pysäkille                  │ │
│ │ Ikea Espoo (E6307)                │ │
│ │ 🚌 [530] → Myyrmäki         3 min │ │
│ └───────────────────────────────────┘ │
│ ┌─(sininen reunus)──────────────────┐ │
│ │ Edellinen lähtö: 12.31            │ │
│ │ 🚌 [530] → Myyrmäki    12.25–13.02│ │
│ │ ○ Ikea Espoo                12.25 │ │
│ │ ⋮ 12 välipysäkkiä                │ │
│ │ ○ Iskostie                  13.02 │ │
│ └───────────────────────────────────┘ │
│ ┌─(harmaa reunus)───────────────────┐ │
│ │ 🕒 Odotus: Iskostie   5 min 13.02–│ │
│ └───────────────────────────────────┘ │
│ ┌─(sininen reunus)──────────────────┐ │
│ │ 🚌 [560] → Rastila (M) 13.07–13.21│ │
│ │ ○ Iskostie                  13.07 │ │
│ │ ...                               │ │
│ └───────────────────────────────────┘ │
│ ┌─(harmaa reunus)───────────────────┐ │
│ │ 🚶 Kävely: Pysäkki → Talvel. 13.23│ │
│ └───────────────────────────────────┘ │
└───────────────────────────────────────┘
```
- Tiedot päivittyvät automaattisesti 30 sekunnin välein (`Päivitetty HH.MM.SS`).
- Jos matkasta on jo kuljettu aiempia osuuksia ennen odotettavaa linjaa, ylinnä näytetään kiinteä vaaleanharmaa ja himmennetty tiivistelmälaatikko (`Matkustettu`), jossa maksimissaan 2 edellistä matkan osaa, välissä `⋮` jos väliin jää osuuksia.
- Sininen reunus merkitsee tulevia joukkoliikenneosuuksia: ylin `Saapuu pysäkille` -kortti näyttää pysäkin nimen ja koodin, linjan, suunnan sekä reaaliaikaisen saapumisajan minuutteina. Sen alla näytetään odotetun osuuden pysäkkilista sekä matkan loput osuudet (harmaa reunus = odotus tai kävely, sininen reunus = jatkolinja) kohteeseen asti. Kulkuneuvoista, joissa käyttäjä ei vielä ole, näytetään enintään 6 ensimmäistä pysäkkiä, välissä kolme pistettä (`⋮`) sekä viimeinen pysäkki.
- `Edellinen lähtö: HH.MM` näytetään vain, jos saman linjan edellinen vuoro on aikataulunsa tai reaaliaikatietonsa perusteella yhä ehdittävä.
- `Muokkaa` avaa matkojen lisäys- ja poistonäkymän (3.2).

### 3.6 Reaaliaikainen seuranta – ajoneuvossa ja jatkoreitti
```text
┌───────────────────────────────────────┐
│ Tehoreitit      nimi@esimerkki  [Ulos]│
├───────────────────────────────────────┤
│ Reitit                     [ Muokkaa ]│
│ Päivitetty 13.06.01                   │
│                                       │
│ Kivilammentie 1 → Talvelantie 6       │
│ Kaikki: [530] [560]                   │
│                                       │
│ ┌─(vaaleanharmaa, himmennetty)──────┐ │
│ │ Matkustettu                       │ │
│ │ 🚶 Kävely →  Kolmperänristi 11.55 │ │
│ │  ⋮                               │ │
│ │ 🚶 Kävely →  Ikea Espoo     12.22 │ │
│ └───────────────────────────────────┘ │
│ ┌─(vihreä reunus)───────────────────┐ │
│ │ 🚌 [530] → Myyrmäki      Matkalla │ │
│ │                     7 min myöhässä│ │
│ │  ● Ikea Espoo               12.25 │ │
│ │  ⋮                               │ │
│ │  ● Auroran koulu            13.01 │ │
│ │  ◉ Vilniemi (nykyinen)      13.02 │ │
│ │  ○ Lähderannanristi         13.05 │ │
│ │  ⋮ 10 välipysäkkiä               │ │
│ │  ○ Iskostie                 13.20 │ │
│ └───────────────────────────────────┘ │
│ ┌─(harmaa reunus)───────────────────┐ │
│ │ 🕒 Odotus: Iskostie   4 min 13.20–│ │
│ └───────────────────────────────────┘ │
│ ┌─(sininen reunus)──────────────────┐ │
│ │ 🚌 [560] → Rastila (M) 13.24–13.38│ │
│ │  ○ Iskostie                 13.24 │ │
│ │  ...                              │ │
│ └───────────────────────────────────┘ │
│ ┌─(harmaa reunus)───────────────────┐ │
│ │ 🚶 Kävely: Pysäkki → Talvel. 13.40│ │
│ └───────────────────────────────────┘ │
└───────────────────────────────────────┘
```
- Jos matkasta on jo kuljettu aiempia osuuksia ennen nykyistä ajoneuvoa, ylinnä näytetään kiinteä vaaleanharmaa ja himmennetty `Matkustettu`-laatikko.
- Vihreä reunus merkitsee nykyistä ajoneuvoa (`Matkalla`-tila ja reaaliaikainen poikkeama esim. `7 min myöhässä`). Pysäkkilistassa `●` on ohitettu, `◉` nykyinen ja `○` tuleva pysäkki; pitkiä osuuksia tiivistetään `⋮ N välipysäkkiä` -rivillä niin, että alku-, lähi- ja vaihtopysäkit näkyvät.
- Lähestyttäessä seuraavaa pysäkkiä (pysäkkivälin puolivälin jälkeen, etäisyys pysäkkiin > 80 m) pysäkkipiste vilkkuu (animaatio). Kun pysäkki on saavutettu, piste muuttuu staattiseksi vihreäksi eikä palaa enää vilkkumaan; vasta kun ajoneuvo etenee seuraavan pysäkin puolelle, edellinen pysäkki muuttuu harmaaksi ja seuraava alkaa vilkkua.
- Harmaa reunus merkitsee odotusta (`Odotus: Pysäkki`) tai kävelyosuutta, ja sininen reunus jatkoreitin joukkoliikenneosuutta (enintään 6 ensimmäistä pysäkkiä + `⋮` + viimeinen pysäkki). Jatkoreitti alkaa nykyisen osuuden vaihtopysäkiltä.
- Kun käyttäjä on saapunut viimeiselle pysäkille, näytetään vihreäreunainen ilmoitus: `Saavuit viimeiselle pysäkille.` + `Hyvää kävelyä kohteeseen!` (jos lopussa on kävelyä) tai `Hyvää päivän jatkoa!`.

---

## 4. Tietomalli (Prisma)
- **Auth.js-mallit:** `User` (sisältää lisäksi `lastLoginAt` (`DateTime?`), johon tallennetaan viimeisin kirjautuminen ja sovelluksen avaus voimassa olevalla istunnolla), `Account`, `Session`, `VerificationToken` (`@auth/prisma-adapter`-yhteensopiva rakenne).
- **`FilterMode`-enum:** `AND` | `OR`.
- **`Trip`-malli:**
  - `id` (cuid), `userId` (relaatio `User`, `onDelete: Cascade`, indeksoitu)
  - `originLabel`, `destinationLabel` (`String`)
  - `originLat`, `originLon`, `destLat`, `destLon` (`Float`)
  - `includedVehicles`, `excludedVehicles` (`String[]`)
  - `filterMode` (`FilterMode`, oletus `AND`)
  - `createdAt`, `updatedAt`
- **`DigitransitApiCall`-malli:**
  - `id` (cuid), `userId` (relaatio `User`, `onDelete: Cascade`)
  - `count` (`Int`, oletus `1`) – palvelinpyynnön tekemien `api.digitransit.fi`-HTTP-kutsujen määrä
  - `createdAt` (`DateTime`, indeksoitu `[createdAt]` ja `[userId, createdAt]`)

`includedVehicles` ja `excludedVehicles` tallentavat linjatunnukset (esim. `"530"`, `"E"`), ja `filterMode` määrittää vaaditaanko sisällytetyistä linjoista kaikki (`AND`) vai vähintään yksi (`OR`). Käyttäjän GPS-sijaintia tai reaaliaikaista matkatilaa ei tallenneta tietokantaan.

---

## 5. Kaksivaiheinen matkan seuranta
Matkat järjestetään käyttäjän etäisyyden mukaan (lähin lähtöpiste ensin) ja aktiivinen matka laajennetaan automaattisesti. 

Esimerkissä: tallennettu matka `Kivilammentie 1 → Talvelantie 6`, käyttäjä on bussissa `530`.

Matkan seurannassa on neljä tilaa: `yleisnäkymä` (ei aktiivista osumaa), `odottaa pysäkillä`, `ajoneuvossa` ja `päätepysäkillä` (viimeisellä joukkoliikennepysäkillä, jolloin näytetään `Saavuit viimeiselle pysäkille.` sekä mahdollinen loppukävely). Tila päätellään selkeässä tilakoneessa ilman monimutkaisia fallback-polkuja. Jos selaimen sijaintia ei saada (lupa evätty tai virhe), näytetään selkeä virheilmoitus `Sijaintia ei saatavilla`.

### Vaihe 1 – Menneen ja nykyisen osuuden tunnistus
1. Haetaan matkalle reittivaihtoehdot sekä historiasta (`-120, -90, -60, -30, -15 min`) että nykyhetkestä (`planConnection`), esim. `Kävely → 247 → 530 (vaihto Ikea Espoo) → 560 (vaihto Iskostie) → Kävely`. Historiallinen haku tarvitaan, koska nykyhetken haku ei palauta jo liikkeellä olevia vuoroja.
2. Tunnistetaan käyttäjän tila puhtaassa tilakoneessa yhdistämällä:
   - Ajoneuvon reaaliaikainen sijainti (`vehiclePosition`) vs. käyttäjän sijainti
   - Käyttäjän etäisyys reitin pysäkkeihin sekä kahden peräkkäisen pysäkin väliseen viivaan (pysäkkiväliin) yhdistettynä siihen, osuuko nykyinen kellonaika kyseisen osuuden aikataulu- tai reaaliaikaikkunaan
   - Odotustila lähtö- tai vaihtopysäkillä (säde ≤ 150 m mitattuna suoraan nousupysäkin koordinaateista, ei edeltävän kävelyn lähtöosoitteesta) sekä päätepysäkille saapuminen.
3. Pysäkki- ja tilavalinnassa estetään näkymän edestakainen hyppiminen (hystereesi): kun pysäkki on kerran ohitettu, eteneminen lukitaan vain eteenpäin, eikä seuraavaan pysäkkiin vaihdeta ennen kuin uusi pysäkki on selvästi lähempänä ja sopii aikatauluun. Lisäksi lyhyen GPS-katkon aikana aktiivinen ajoneuvo-osuus pidetään hetken lukittuna, ja jo lukittuna olevalle vuorolle annetaan etusija (sekä 4 min jousto osuuden lopussa), jotta tiheä seuraava vuoro ei kaappaa tilaa kesken matkan.
4. Tuloksena tunnistetaan esim., että käyttäjä on bussissa `530`, ja saadaan sen poistumis-/vaihtopysäkki (`Iskostie`) sekä arvioitu saapumisaika.

### Vaihe 2 – Jatkoreitin haku vaihtopysäkiltä tai odotuspysäkiltä eteenpäin
1. Kun vaihe 1 tunnistaa käyttäjän olevan kulkuvälineessä (`530`), käynnistetään toinen reittihaku (`planConnection`) osuuden poistumispysäkin koordinaateista (`Iskostie`) lopulliseen määränpäähän (`Talvelantie 6`) lähtöaikana poistumispysäkin reaaliaikainen saapumisaika.
2. Kun vaihe 1 tunnistaa käyttäjän olevan `odottaa pysäkillä` -tilassa, Vaihe 2 tarkistaa reitin suoraan odotuspysäkiltä nykyhetkestä (lookback `-10 min`) alkaen. Näin aiempi ehdittävä vuoro ja sen täsmällinen jatkoreitti nousevat ensisijaiseksi näytettäväksi ja seurattavaksi reitiksi, vaikka koko matkan haku olisi ehdottanut myöhempää lähtöä. Jos vuoro on hieman myöhässä, `/api/vehicle-approach` tarkistaa `stoptimesForServiceDate`-ennusteen ja HSL:n GTFS-RT-ajoneuvosijainnin (`trip.stoptimes`) perusteella, onko ajoneuvo vasta tulossa pysäkkiä edeltävällä reitillä (säilytetään aktiivisena jopa 10 min) vai jo ohittanut pysäkin.
3. Jatkohaku palauttaa tarkan tulevan ketjun kyseiseltä pysäkiltä (esim. `Odotus: Iskostie`, bussi `560` ja loppukävely), mikä reagoi myöhästymisiin ja reittimuutoksiin ilman riippuvuutta alkuperäisen haun vanhoihin jatkoyhteyksiin. Huomioi, että kulkuvälineen vaihdoissa voi tulla kävely toiselle pysäkille (esim. juna-asemalta metroon tai tien yli toiselle pysäkille, eri pysäkkikoodi), jolloin kävely näytetään kävelykorttina ennen mahdollista kävelyn jälkeistä odotusaikaa. Samalla pysäkillä vaihdettaessa näytetään suoraan odotuskortti.
4. Jatko-osuudet suodatetaan tiukasti tallennetun matkan liikennevälinevalintojen mukaan (`AND`-tilassa vaaditaan jäljellä olevat valitut linjat; poissuljetut linjat rajataan aina pois).

---

## 6. Rajapinnat (API-reitit ja Digitransit)
Kaikki Digitransit-kutsut tehdään palvelimen API-reittien kautta, jotta `DIGITRANSIT_API_KEY` ei koskaan vuoda selaimeen.

- **Digitransit Routing v2:** `planConnection` (haetaan osuuden jokaisen pysäkin tarkat aikataulu- ja reaaliajat suoraan `Leg.stopCalls`-kentästä sen sijaan, että välipysäkkien aikoja arvioitaisiin matkan pituuden mukaan, sekä `pattern.vehiclePositions` ajoneuvon sijaintiin), `stop.stoptimesForServiceDate` (pysäkin seuraavat ja edelliset lähdöt), `trip.stoptimes` (vuoron pysäkkiketju myöhästyneen ajoneuvon lähestymistarkistukseen).
- **Digitransit Geocoding v1:** `/autocomplete` (kirjoituskenttien HSL-kuntarajattu haku), `/search` (tarkka osoite- ja pysäkkigeokoodaus).
- **Sisäiset API-reitit:**
  - `/api/auth/[...nextauth]` – Google OAuth -kirjautuminen ja istunnonhallinta
  - `/api/trips` (`GET`, `POST`) ja `/api/trips/[id]` (`DELETE`) – kirjautuneen käyttäjän tallennettujen matkojen listaus, tallennus ja poisto
  - `/api/autocomplete` – välittää osoite-ehdotukset HSL-kunnista
  - `/api/geocode` – geokoodaa osoitetekstin koordinaateiksi
  - `/api/routes` – hakee reittiyhteydet nykyhetkellä tai annetulla kellonajalla
  - `/api/stop-departures` – palauttaa pysäkin tulevat aikataulu- ja reaaliaikalähdöt
  - `/api/previous-departure` – palauttaa annetun linjan edellisen lähdön pysäkiltä (`Edellinen lähtö` -tarkistukseen)
  - `/api/vehicle-approach` (`POST`) – tarkistaa odotettavien vuorojen lähestymistilan (`approaching` / `passed` / `unknown`) pysäkkien reaaliaikatiedoista ja HSL GTFS-RT-ajoneuvosijainnista
  - `/api/admin/usage` (`GET`) – palauttaa vain `ADMIN`-käyttäjälle (`403` muille) 24 h ja 30 vrk Top 5 Digitransit-kutsutilastot
  - `/api/mock-user-position` – kehitystilan kiinteä pysäkki- tai GTFS-RT-ajoneuvomock.
