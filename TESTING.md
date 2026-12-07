# Testisuunnitelma (`routes-plus`)

## Esivalmistelut ja Chromium-etädebuggaus

1. Varmista, että tietokannassa on tallennettu matka linjoilla `530` ja `560` (esim. `Nimismiehenpelto 4b → Talvelantie 6`, `Kaikki: 530, 560`).
2. Avaa Chromium etädebuggaustilaan:
   ```bash
   chromium --remote-debugging-port=9222 --user-data-dir=/tmp/routes-plus-chrome-debug http://localhost:3000
   ```
3. Tarkista tarvittaessa, että etädebuggaus vastaa osoitteessa `http://localhost:9222/json/version`.
4. Kirjaudu avautuvassa ikkunassa Google-tilillä (istunto säilyy profiilikansiossa `/tmp/routes-plus-chrome-debug`).
5. Jokaisen testitapauksen kohdalla päivitä `.env.local`-tiedoston `NEXT_PUBLIC_MOCK_*`-asetukset ja käynnistä `pnpm dev` uudelleen, jotta ympäristömuuttujat tulevat voimaan.

---

## Testitapaukset

### 1. Mikkelänkallion pysäkki

```env
# Mikkelänkallio
NEXT_PUBLIC_MOCK_STOP=E6225
```

Ollaan kaukana reitistä.

Tarkista käyttöliittymästä:
- [ ] Näytetään `Nimismiehenpelto 4b → Talvelantie 6` tulevat yhteydet.
- [ ] Ei olla matkalla odottamassa pysäkillä, liikennevälineessä jne.

### 2. Lehtimäki pysäkki

```env
# Lehtimäki
NEXT_PUBLIC_MOCK_STOP=E6003
```

Tarkista käyttöliittymästä:
- [ ] Matkustettu: `Kävely → Lehtimäki`.
- [ ] Päivitetty kellonaika on ennen bussin lähtöaikaa.
- [ ] Odotetaan `530`-bussia Lehtimäessä.
- [ ] Seuraavaksi avattuna on `530`-bussi.
- [ ] Avatun `530`-bussin Lehtimäen pysäkkiaikataulu täsmää `Saapuu pysäkille` -kortin odotusaikaan.
- [ ] Päivitetty kellonaika lisättynä odotusajalla pitää täsmätä Lehtimäen pysäkkiaikatauluun.
- [ ] Tulevista kulkuvälineistä (`530`, `560`) näytetään enintään 6 ensimmäistä pysäkkiä, välissä kolme pistettä (`⋮`) ja viimeinen pysäkki.
- [ ] `530`-bussin jälkeen Iskostiellä näkyy odotusaika.
- [ ] `560`-bussi lähtee `530`-bussin jälkeen.
- [ ] `530`-bussin saapumisaika Iskostielle + odotusaika = `560`-lähtöaika.
- [ ] `560`-bussin jälkeen näkyy kävely, jonka alkuaika on sama kuin viimeiselle pysäkille saapumisaika.

---

### 3. 530-bussissa

```env
# Fallåker
NEXT_PUBLIC_MOCK_VEHICLE_STOP_FIRST=E6311
# Vapaalanpolku
NEXT_PUBLIC_MOCK_VEHICLE_STOP_LAST=V1307
```

Tarkista käyttöliittymästä:
- [ ] Matkustettu: `Kävely → Lehtimäki`.
- [ ] `530`-bussi avattuna `Matkalla`-tilassa.
- [ ] Näkyy joku `530`-bussin pysäkki joko staattisena tai vilkkuvana vihreänä. Tämän pysäkin aika pitää olla lähellä päivitettyä kellonaikaa.
- [ ] Näkyy odotusaika Iskostiellä.
- [ ] `560` näkyy `530`:n jälkeen (enintään 6 ensimmäistä pysäkkiä + `⋮` + viimeinen pysäkki).
- [ ] `530`-bussin saapumisaika Iskostielle + odotusaika = `560`-lähtöaika.
- [ ] `560`-bussin jälkeen näkyy kävely, jonka alkuaika on sama kuin viimeiselle pysäkille saapumisaika.

---

### 4. Iskostien pysäkki

```env
# Iskostie
NEXT_PUBLIC_MOCK_STOP=V1597
```

Tarkista käyttöliittymästä:
- [ ] Matkustettu: `Kävely → Lehtimäki` ja `530 Lehtimäki → Iskostie`.
- [ ] Päivitetty kellonaika on ennen bussin lähtöaikaa. Päivitetty kellonaika lisättynä odotusajalla pitää vastata Iskostien pysäkkiaikaa.
- [ ] Odotetaan `560`-bussia Iskostiellä.
- [ ] Seuraavaksi avattuna on `560`-bussi.
- [ ] Avatun `560`-bussin Iskostien pysäkkiaikataulu täsmää `Saapuu pysäkille` -kortin odotusaikaan (enintään 6 ensimmäistä pysäkkiä + `⋮` + viimeinen pysäkki).
- [ ] `560`-bussin jälkeen näkyy kävely, jonka alkuaika on sama kuin viimeiselle pysäkille saapumisaika.

---

### 5. 560-bussissa

```env
# Myyrmäen asema
NEXT_PUBLIC_MOCK_VEHICLE_STOP_FIRST=V1565
# Malmin sairaala
NEXT_PUBLIC_MOCK_VEHICLE_STOP_LAST=H3266
```

Tarkista käyttöliittymästä:
- [ ] Matkustettu: `Kävely → Lehtimäki` ja `530 Lehtimäki → Iskostie`.
- [ ] `560`-bussi avattuna `Matkalla`-tilassa.
- [ ] Näkyy joku `560`-bussin pysäkki joko staattisena tai vilkkuvana vihreänä. Tämän pysäkin aika pitää olla lähellä päivitettyä kellonaikaa.
- [ ] `560`-bussin jälkeen näkyy kävely, jonka alkuaika on sama kuin viimeiselle pysäkille saapumisaika.

### 6. Malmin sairaalan pysäkki

```env
# Malmin sairaala
NEXT_PUBLIC_MOCK_STOP=H3266
```

Päätepysäkillä.

Tarkista käyttöliittymästä:
- [ ] Matkustettu: `Kävely → Lehtimäki`, `⋮` ja `560 Iskostie → Malmin sairaala`.
- [ ] Käyttäjälle esitetään teksti: `Saavuit viimeiselle pysäkille. Hyvää kävelyä kohteeseen!`

---

### 7. Tavallinen käyttäjä – admin-tilastot eivät näy (ilman mockia)

Varmista, että `.env.local`-tiedostossa ei ole `NEXT_PUBLIC_MOCK_*`-muuttujia ja että kirjautunut käyttäjä on tavallinen käyttäjä (sähköposti ≠ `ADMIN`).

Tarkista käyttöliittymästä ja rajapinnasta:
- [ ] Pääsivun alalaidassa näkyy versiotunniste, mutta `Digitransit-kutsut (Top 5)` -admin-tilastoja **ei näytetä**.
- [ ] `GET /api/admin/usage` palauttaa statuksen `403` (`Forbidden`).



