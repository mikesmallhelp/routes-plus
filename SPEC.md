# Tehoreitit – Sovellusmäärittely (`routes-plus`)

## 1. Tarkoitus
**Tehoreitit** on HSL-alueen joukkoliikenteen matka-avustaja, johon käyttäjä tallentaa säännölliset matkansa ja jonka avulla matkan etenemistä sekä vaihtoyhteyksiä seurataan reaaliaikaisesti sijaintitiedon perusteella.

---

## 2. Teknologiapino ja ympäristö
- **Runko:** Next.js (`pnpm create next-app@canary`, noudatetaan generoitua `AGENTS.md`:tä), React 19, TypeScript
- **Tyylit ja UI:** Tailwind CSS v4, shadcn/ui (`base-nova`, neutraali vihreäsävyinen teema), `lucide-react`
- **Tietokanta ja auth:** Prisma ORM + PostgreSQL, Auth.js / NextAuth (Google OAuth)
- **Tiedonhaku ja reaaliaika:** SWR, Digitransit Geocoding v1 & Routing v2 (GraphQL), `gtfs-realtime-bindings` (HSL GTFS-RT mock-ajoneuvotuki)

### Ympäristömuuttujat (`.env.example`)
| Muuttuja | Kuvaus |
|---|---|
| `DIGITRANSIT_API_KEY` | Digitransit API -tilausavain |
| `PRISMA_DATABASE_URL` | PostgreSQL-yhteysosoite |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth -tunnisteet |
| `AUTH_SECRET` | Auth.js-allekirjoitusavain |
| `DIGITRANSIT_LOG` | `true` lokittaa API-kutsut palvelimella |
| `NEXT_PUBLIC_MOCK_STOP` | Kehitystilan kiinteä pysäkkikoodi (esim. `E6311`) |
| `NEXT_PUBLIC_MOCK_VEHICLE_STOP_FIRST`, `NEXT_PUBLIC_MOCK_VEHICLE_STOP_LAST` | Kehitystilan liikkuva ajoneuvo pysäkkivälillä |

---

## 3. Käyttöliittymäkuvat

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
- Osoite-ehdotukset rajataan HSL-kuntiin.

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

### 3.4 Reaaliaikainen seuranta – odotustila pysäkillä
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
│ ┌─(sininen reunus)──────────────────┐ │
│ │ Saapuu pysäkille                  │ │
│ │ Iskostie (V1307)                  │ │
│ │ 🚌 [560] → Rastila (M)      3 min │ │
│ └───────────────────────────────────┘ │
│ ┌─(sininen reunus)──────────────────┐ │
│ │ Edellinen lähtö: 12.31            │ │
│ │ 🚌 [560] → Rastila (M) 12.43–13.02│ │
│ │ ○ Iskostie                  12.43 │ │
│ │ ○ Myyrmäen asema            12.45 │ │
│ │ ...                               │ │
│ └───────────────────────────────────┘ │
└───────────────────────────────────────┘
```

### 3.5 Reaaliaikainen seuranta – ajoneuvossa ja jatkoreitti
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
│ ┌─(vihreä reunus)───────────────────┐ │
│ │ 🚌 [530] → Myyrmäki      Matkalla │ │
│ │                     7 min myöhässä│ │
│ │  ● Lehtimäki                12.51 │ │
│ │  ⋮                                │ │
│ │  ● Auroran koulu            13.01 │ │
│ │  ◉ Vilniemi (nykyinen)      13.02 │ │
│ │  ○ Lähderannanristi         13.05 │ │
│ │  ⋮ 10 välipysäkkiä                │ │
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
- Kun käyttäjä on saapunut viimeiselle pysäkille, näytetään vihreäreunainen ilmoitus: `Saavuit viimeiselle pysäkille.` + `Hyvää kävelyä kohteeseen!` / `Hyvää päivän jatkoa!`.
- Lähestyttäessä seuraavaa pysäkkiä pysäkkipiste vilkkuu (animaatio).

---

## 4. Tietomalli (Prisma, tyhjältä pöydältä)
- **Auth.js-mallit:** `User`, `Account`, `Session`, `VerificationToken` (`@auth/prisma-adapter`-yhteensopiva rakenne).
- **`FilterMode`-enum:** `AND` | `OR`.
- **`Trip`-malli:**
  - `id` (cuid), `userId` (relaatio `User`, `onDelete: Cascade`, indeksoitu)
  - `originLabel`, `destinationLabel` (`String`)
  - `originLat`, `originLon`, `destLat`, `destLon` (`Float`)
  - `includedVehicles`, `excludedVehicles` (`String[]`)
  - `filterMode` (`FilterMode`, oletus `AND`)
  - `createdAt`, `updatedAt`

---

## 5. Kaksivaiheinen matkan seuranta
Matkat järjestetään käyttäjän etäisyyden mukaan (lähin lähtöpiste ensin) ja aktiivinen matka laajennetaan automaattisesti. Esimerkki: tallennettu matka `Kivilammentie 1 → Talvelantie 6`, käyttäjä on bussissa `530`.

### Vaihe 1 – Menneen ja nykyisen osuuden tunnistus
1. Haetaan matkalle reittivaihtoehdot sekä historiasta (`-120, -90, -60, -30 min`) että nykyhetkestä (`planConnection`), esim. `Kävely → 247 → 530 (vaihto Ikea Espoo) → 560 (vaihto Iskostie) → Kävely`.
2. Tunnistetaan käyttäjän tila puhtaassa tilakoneessa yhdistämällä:
   - Ajoneuvon reaaliaikainen sijainti (`vehiclePosition`) vs. käyttäjän sijainti
   - Pysäkkiketjun ja reittisegmentin geometrinen etäisyys sekä aikaikkuna
   - Odotustila lähtö- tai vaihtopysäkillä (säde ≤ 150 m) sekä maaliin saapuminen.
3. Tilasiirtymissä ja pysäkkivalinnassa käytetään hystereesiä (pysäkkilukitus eteenpäin), jotta näkymä ei hypi GPS-kohinan vuoksi.
4. Tuloksena tunnistetaan esim., että käyttäjä on bussissa `530`, ja saadaan sen poistumis-/vaihtopysäkki (`Iskostie`) sekä arvioitu saapumisaika.

### Vaihe 2 – Jatkoreitin haku vaihtopysäkiltä eteenpäin
1. Kun vaihe 1 tunnistaa käyttäjän olevan kulkuvälineessä (`530`), käynnistetään toinen reittihaku (`planConnection`) osuuden poistumispysäkin koordinaateista (`Iskostie`) lopulliseen määränpäähän (`Talvelantie 6`) lähtöaikana poistumispysäkin reaaliaikainen saapumisaika.
2. Jatkohaku palauttaa tarkan tulevan ketjun kyseiseltä pysäkiltä (esim. tarvittava kävely pysäkiltä toiselle, `Odotus: Iskostie`, bussi `560` ja loppukävely), mikä reagoi myöhästymisiin ja reittimuutoksiin.
3. Jatko-osuudet suodatetaan tiukasti tallennetun matkan liikennevälinevalintojen mukaan (`AND`-tilassa vaaditaan jäljellä olevat valitut linjat; poissuljetut linjat rajataan aina pois).

---

## 6. Rajapinnat (API-reitit ja Digitransit)
- **Digitransit Routing v2:** `planConnection` (käytetään `Leg.stopCalls` pysäkkikohtaisiin aikataulu- ja reaaliaikatietoihin ilman etäisyysinterpolointia sekä `pattern.vehiclePositions`), `stop.stoptimesForServiceDate` (seuraavat ja edelliset lähdöt).
- **Digitransit Geocoding v1:** `/autocomplete` (HSL-kunnat), `/search` (osoite- ja pysäkkigeokoodaus).
- **Sisäiset API-reitit:**
  - `/api/auth/[...nextauth]` – Google OAuth
  - `/api/trips` (`GET`, `POST`) ja `/api/trips/[id]` (`DELETE`) – tallennetut matkat
  - `/api/autocomplete`, `/api/geocode`, `/api/routes`, `/api/stop-departures`, `/api/previous-departure`
  - `/api/mock-user-position` – kehitystilan sijainti- ja ajoneuvomock (GTFS-RT).
