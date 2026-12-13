# Hapanjuuri

Puhelimeen asennettava appi hapanjuurileivän leipomiseen: https://jiippari.github.io/hapanjuuri/

- **Nyt**: yksi vaihe kerrallaan isolla tekstillä. Nousu arvioidaan mitatusta korkeudesta.
- **Juuri**: tuplaantumisen seuranta ja ruokintamuistutus
- **Aikataulu**: laskee vaiheet taaksepäin valmistumisajasta ja ainesten määrät grammoina
- **Reseptit** (Aikataulu-välilehdeltä): valmiit taikinat ja opas eri jauhojen osuuksiin
- **Päiväkirja**: kuvat, arviot, muutokset edelliseen leipään ja vianetsintä

Asennus Androidissa: avaa osoite Chromessa ja paina Asenna Hapanjuuri, tai valikosta ⋮ Lisää aloitusnäytölle.

## Home Assistant (valinnainen)

Appi lukee lämpötilan anturista, ajastaa hälytykset ja tallentaa merkinnät HA:n käyttäjätietoihin.
Tarvitset HA:n https-osoitteen, esim. Home Assistant Cloudin kautta.

1. Lisää integraatio *Paikallinen tehtävälista* nimellä Hapanjuuri.
2. Tuo pohja `homeassistant/hapanjuuri_halytykset.yaml` ja luo siitä automaatio. Valitse lista ja puhelin.
3. Kirjaudu apin asetuksissa HA:han, valitse anturi ja lista ja lähetä testihälytys.

HA:n osoite ja kirjautuminen tallentuvat vain laitteen selaimeen, eivät tähän repoon.

## Kehitys

Ei käännösvaihetta. `logic.js` sisältää laskennan, `recipes.js` reseptit ja jauhojen ohjearvot, `ha.js` HA-yhteyden ja `app.js` käyttöliittymän.
Testit: `node test.mjs`
