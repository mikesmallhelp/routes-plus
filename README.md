# Tehoreitit (`routes-plus`)

HSL-alueen joukkoliikenteen matka-avustaja. Käyttäjä tallentaa säännölliset matkansa linjasuodattimineen ja seuraa matkan etenemistä sekä jatkoyhteyksiä reaaliaikaisesti sijaintitiedon perusteella.

Tarkempi arkkitehtuuri, käyttöliittymäkuvaukset, tietomalli ja rajapinnat löytyvät tiedostosta [`SPEC.md`](SPEC.md). Testausohjeet ja -tapaukset ovat tiedostossa [`TESTING.md`](TESTING.md).

![](doc/picture1.png)
![](doc/picture2.png)
![](doc/picture3.png)
![](doc/picture4.png)
![](doc/picture5.png)

## Käyttöönotto

### 1. Asennus
```bash
pnpm install
```

### 2. Ympäristömuuttujat
Kopioi `.env.example` tiedostoksi `.env.local` ja täytä arvot (ks. tarkempi kuvaus [`SPEC.md`](SPEC.md)):
- **`DIGITRANSIT_API_KEY`**: [Digitransit API -portaalista](https://portal-api.digitransit.fi/)
- **`PRISMA_DATABASE_URL`**: PostgreSQL-yhteysosoite (suositellaan pooled-yhteyttä)
- **`GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`**: Google Cloud Consolen OAuth 2.0 Web-tunnisteet (redirect URI: `http://localhost:3000/api/auth/callback/google`)
- **`AUTH_SECRET`**: Generoi komennolla `pnpm dlx auth secret`
- **`ADMIN`** *(valinnainen)*: Yhden ylläpitäjän sähköpostiosoite alalaidan käyttötilastoille
- **`NEXT_PUBLIC_MOCK_*`** *(valinnainen)*: Kehitystilan pysäkki- ja ajoneuvomockaus (ks. `SPEC.md` ja `TESTING.md`)

### 3. Tietokanta
Vie Prisma-skeema PostgreSQL-tietokantaan:
```bash
pnpm exec prisma db push
```

### 4. Kehitys ja testaus
```bash
pnpm dev      # Kehityspalvelin (http://localhost:3000)
pnpm test     # Yksikkötestit (Vitest)
pnpm lint     # ESLint
pnpm build    # Prisma generate + Next.js-tuotantokäännös
```

### 5. Julkaisu (Vercel)

Tuotantoon omat ympäristömuuttujat suositeltuja.

1. Aja `PRISMA_DATABASE_URL="<tuotantokanta>"` arvo komennolla `pnpm exec prisma db push` tuotantotietokantaan.
2. Lisää ympäristömuuttujat Vercelin projektiasetuksiin (ilman lainausmerkkejä) ja lisää Google Cloud Consolen asetuksiin tuotannon callback-osoite `https://<domain>/api/auth/callback/google`.
3. Julkaise projekti (`git push` / Vercel Deploy).

