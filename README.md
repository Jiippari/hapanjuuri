# Hapanjuuri

Puhelimeen asennettava appi hapanjuurileivän leipomiseen: https://jiippari.github.io/hapanjuuri/

- **Leivonta**: resepti, juuren tila ja valmistumisaika, sitten ohjeet yksi vaihe kerrallaan ja aikataulu
- **Juuri**: ruokintasuhteet ja arviot siitä, milloin juuri on leivontavalmis, ruokintamuistutus ja hoito-ohjeet
- **Reseptit**: valmiit ja omat reseptit, perusohje ja jauho-opas
- **Päiväkirja**: kuvat, arviot, muutokset edelliseen leivontaan ja vianetsintä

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
