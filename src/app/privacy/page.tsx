import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { ContactEmail } from "./contact-email";

export const metadata: Metadata = {
  title: "Tietosuojaseloste – Tehoreitit",
};

async function AdminContact() {
  await connection();
  const admin = process.env.ADMIN?.trim() ?? "";
  const atIndex = admin.indexOf("@");
  if (atIndex <= 0 || atIndex === admin.length - 1) {
    return null;
  }
  const user = admin.slice(0, atIndex);
  const domain = admin.slice(atIndex + 1);
  return <ContactEmail user={user} domain={domain} />;
}

export default function PrivacyPage() {
  return (
    <div className="min-h-screen max-w-lg mx-auto px-4 py-10">
      <h1 className="text-2xl font-bold mb-6">Tietosuojaseloste</h1>

      <div className="space-y-6 text-sm text-muted-foreground">
        <section>
          <h2 className="text-base font-semibold text-foreground mb-2">
            Kerättävät tiedot
          </h2>
          <p>
            Sovellus kerää kirjautumisen yhteydessä Google-tililtäsi seuraavat
            tiedot: nimi, sähköpostiosoite ja profiilikuva. Lisäksi tallennetaan
            käyttäjän luomat matkat (lähtöpaikka, määränpää sekä valitut ja
            poisrajatut liikennevälineet) ja Digitransit-rajapintakutsujen
            määrät palvelun käytön seuraamiseksi.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-foreground mb-2">
            Tietojen käyttötarkoitus
          </h2>
          <p>
            Tietoja käytetään ainoastaan sovelluksen toiminnan mahdollistamiseen:
            käyttäjän tunnistamiseen, tallennettujen matkojen näyttämiseen ja
            rajapintakäytön seurantaan. Tietoja ei luovuteta kolmansille
            osapuolille eikä käytetä markkinointiin.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-foreground mb-2">
            Sijaintitiedot
          </h2>
          <p>
            Sovellus voi pyytää selaimen sijaintitietoa matkojen järjestämiseksi
            etäisyyden mukaan sekä reittiseurannan näyttämiseksi. Sijaintitietoa
            ei tallenneta tietokantaan.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-foreground mb-2">
            Evästeet
          </h2>
          <p>
            Sovellus käyttää ainoastaan kirjautumiseen tarvittavia
            istuntoevästeitä. Analytiikka- tai mainosevästeitä ei käytetä.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-foreground mb-2">
            Tietojen poistaminen
          </h2>
          <p>
            Voit poistaa tallennetut matkasi sovelluksen kautta. Jos haluat
            poistaa kaikki tietosi kokonaan, ota yhteyttä ylläpitäjään.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-foreground mb-2">
            Tietojen säilytys
          </h2>
          <p>
            Henkilötietoja säilytetään Euroopassa (EU-alueella) sijaitsevassa
            tietokannassa. Sovellusta ajetaan Vercelissä, ja Vercel sekä Google
            voivat käsitellä tietoja myös Yhdysvalloissa
            EU-US-tietosuojamekanismien (mm. SCC ja DPA) nojalla.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-foreground mb-2">
            Yhteystiedot
          </h2>
          <p>
            Ylläpitäjä:{" "}
            <Suspense fallback={null}>
              <AdminContact />
            </Suspense>
          </p>
        </section>
      </div>

      <div className="mt-8">
        <Link href="/" className="text-sm text-primary hover:underline">
          ← Takaisin
        </Link>
      </div>
    </div>
  );
}
