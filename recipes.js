// Jauhot ja reseptit. Kaikki osuudet ovat prosentteja jauhojen painosta, loput jauhoista on vehnää.
// from = hyvä aloitusosuus, max = raja, jonka jälkeen sitko kärsii selvästi, w = lasketaan täysjyväksi, weak = heikko sitko
export const FLOURS = {
  wwheat: { n: 'täysjyvävehnä', g: 'täysjyvävehnäjauhoja', from: 20, max: 50, w: 1, p: 'Helpoin tapa lisätä täysjyvää. Imee paljon vettä, joten taikina saa tuntua alussa löysältä.' },
  graham: { n: 'graham', g: 'grahamjauhoja', from: 20, max: 40, w: 1, p: 'Karkeaa täysjyvävehnää. Maku on pähkinäinen ja rakenne hieman tiiviimpi.' },
  spelt: { n: 'täysjyväspeltti', g: 'täysjyväspelttijauhoja', from: 20, max: 50, w: 1, p: 'Sitko on venyvä mutta hauras, joten taittele varovasti. Tarvitsee hieman vähemmän vettä kuin vehnä.' },
  rye: { n: 'ruis', g: 'ruisjauhoja', from: 10, max: 25, w: 1, weak: 1, p: 'Tuo makua jo pienenä määränä ja nopeuttaa nousua. Tekee taikinasta tahmean, joten kostuta kädet.' },
  barley: { n: 'ohra', g: 'ohrajauhoja', from: 15, max: 25, w: 1, weak: 1, p: 'Mieto ja makea maku. Sitko on heikko, joten iso osuus tekee leivästä tiiviin ja murenevan.' },
  oat: { n: 'kaura', g: 'kaurajauhoja', from: 15, max: 25, w: 1, weak: 1, p: 'Pehmeä ja mehevä sisus. Ei muodosta sitkoa, joten vehnän pitää kantaa rakenne.' },
  durum: { n: 'durum', g: 'durumjauhoja', from: 20, max: 40, w: 0, p: 'Keltainen sisus ja rapea kuori. Taikina venyy huonommin kuin tavallinen vehnä.' },
  other: { n: 'muu jauho', g: 'muuta jauhoa', from: 10, max: 25, w: 1, weak: 1, p: '' },
};
const name = x => FLOURS[x.k]?.n || x.k;
export const wgOf = mix => mix.reduce((s, x) => s + (FLOURS[x.k]?.w ? x.p : 0), 0);
export const mixNames = mix => mix.map(name).join(', ');

// Neuvot, kun osuudet kasvavat liian suuriksi
export function mixNotes(mix) {
  const L = mix.filter(x => x.p > (FLOURS[x.k]?.max ?? 100)).map(x => `${name(x)[0].toUpperCase() + name(x).slice(1)}: enintään ${FLOURS[x.k].max} % on turvallinen osuus. Aloita ${FLOURS[x.k].from} prosentista.`);
  const weak = mix.filter(x => FLOURS[x.k]?.weak), s = weak.reduce((a, x) => a + x.p, 0);
  if (!L.length && weak.length > 1 && s > 25) L.push(`Ruista, ohraa ja kauraa on yhteensä ${s} %. Pidä ne yhteensä enintään 25 prosentissa, jotta sitko kantaa.`);
  if (!L.length && wgOf(mix) > 50) L.push('Yli puolet jauhoista on täysjyvää. Leivästä tulee tiivis, joten kokeile ensin pienempää osuutta.');
  return L;
}

const oil = p => ({ n: 'rypsiöljyä', p }), honey = p => ({ n: 'hunajaa', p });
export const RECIPES = [
  { id: 'perus', n: 'Ensimmäinen leipä', type: 'loaf', lvl: 1, mix: [], add: [], hyd: 68, d: 'Pelkkää vehnää ja maltillisesti vettä. Taikinaa on helppo käsitellä, joten opit tunnistamaan oikean nousun.', tip: 'Valitse vehnäjauho, jossa on proteiinia vähintään 12 g / 100 g.' },
  { id: 'maalais', n: 'Maalaisleipä', type: 'loaf', lvl: 1, mix: [{ k: 'wwheat', p: 10 }, { k: 'rye', p: 10 }], add: [], hyd: 71, d: 'Vaalea leipä, jossa on enemmän makua. Hyvä toinen leipä, kun perusleipä onnistuu.', tip: 'Ruis nopeuttaa nousua, joten mittaa taikina hieman tavallista aiemmin.' },
  { id: 'graham', n: 'Grahamleipä', type: 'loaf', lvl: 2, mix: [{ k: 'graham', p: 35 }], add: [], hyd: 74, d: 'Runsaasti täysjyvää, mutta vehnä pitää rakenteen koossa.', tip: 'Graham imee vettä hitaasti. Älä tingi levosta ennen suolan lisäämistä, niin taikinasta tulee sitkeämpi.' },
  { id: 'siemen', n: 'Siemenleipä', type: 'loaf', lvl: 2, mix: [{ k: 'wwheat', p: 15 }], add: [{ n: 'siemeniä', p: 15 }, { n: 'vettä siementen liotukseen', p: 15 }], hyd: 70, d: 'Auringonkukan-, pellavan- tai kurpitsansiemeniä. Pysyy pitkään mehevänä.', tip: 'Liota siemeniä niille varatussa vedessä vähintään 2 tuntia. Lisää ne taikinaan ensimmäisen taittelun yhteydessä.' },
  { id: 'kaura', n: 'Kauraleipä', type: 'loaf', lvl: 2, mix: [{ k: 'oat', p: 15 }], add: [honey(2)], hyd: 70, d: 'Pehmeä ja mieto leipä, josta lapsetkin yleensä pitävät.', tip: 'Taikina tuntuu tahmealta. Älä lisää jauhoja, vaan kostuta kädet.' },
  { id: 'speltti', n: 'Spelttileipä', type: 'loaf', lvl: 3, mix: [{ k: 'spelt', p: 30 }], add: [], hyd: 67, d: 'Pähkinäinen maku. Taikina löystyy helposti, joten tarkkuus palkitaan.', tip: 'Taittele kevyesti ja muotoile heti, kun tavoite täyttyy. Speltti ei kestä ylinousua.' },
  { id: 'vehnasampyla', n: 'Pehmeät vehnäsämpylät', type: 'rolls', lvl: 1, mix: [], add: [oil(4), honey(2)], hyd: 66, d: 'Vaaleat ja pehmeät sämpylät. Helpoin sämpylätaikina muotoilla.', tip: 'Öljy pitää kuoren pehmeänä. Peitä sämpylät pyyhkeellä heti uunista oton jälkeen.' },
  { id: 'ohrasampyla', n: 'Ohrasämpylät', type: 'rolls', lvl: 1, mix: [{ k: 'barley', p: 20 }], add: [oil(3)], hyd: 68, d: 'Viidennes ohraa tuo makua, mutta sämpylät pysyvät kuohkeina.', tip: 'Ohra imee vettä hitaasti. Arvioi vasta levon jälkeen, tarvitaanko lisää vettä.' },
  { id: 'kaurasampyla', n: 'Kaurasämpylät', type: 'rolls', lvl: 1, mix: [{ k: 'oat', p: 15 }], add: [oil(3), honey(2)], hyd: 69, d: 'Mehevät aamiaissämpylät. Pinnalle sopivat kaurahiutaleet.', tip: 'Kostuta sämpylöiden pinta ja painele ne kaurahiutaleisiin ennen kohotusta.' },
  { id: 'ruissampyla', n: 'Ruis-vehnäsämpylät', type: 'rolls', lvl: 2, mix: [{ k: 'rye', p: 20 }], add: [oil(2), { n: 'siirappia', p: 3 }], hyd: 70, d: 'Tummemmat sämpylät, joissa on selvä rukiin maku.', tip: 'Taikina on tahmea ja nousee nopeasti. Mittaa se hieman tavallista aiemmin.' },
  { id: 'moni', n: 'Moniviljasämpylät', type: 'rolls', lvl: 2, mix: [{ k: 'graham', p: 15 }, { k: 'rye', p: 5 }, { k: 'oat', p: 10 }], add: [oil(3)], hyd: 71, d: 'Kolmea viljaa vehnän lisäksi. Hyvä esimerkki siitä, miten pienet osuudet yhdistetään.', tip: 'Sekoita kaikki jauhot keskenään ennen veden lisäämistä.' },
].map(r => ({ st: 20, salt: 2, ...r }));
// Oma resepti grammoista, esim. kirjan sivulta. Prosentit lasketaan kaikista jauhoista ilman juuren jauhoja.
export function fromGrams(x) {
  const F = x.white + x.mix.reduce((s, m) => s + m.p, 0), c = v => Math.round(v / F * 1e4) / 100;
  if (!(F > 0)) return null;
  return { n: x.n, type: x.type, flour: Math.round(F / (x.type === 'loaf' ? x.count : 1)), count: x.count, mix: x.mix.filter(m => m.p).map(m => ({ k: m.k, p: c(m.p) })), add: x.add.filter(m => m.p && m.n).map(m => ({ n: m.n, p: c(m.p) })), hyd: c(x.water), st: c(x.starter), salt: c(x.salt), ...(x.target > 0 && { target: x.target }), note: x.note, grams: x };
}
// Ainekset tunnistetaan nimestä, jotta omatkin reseptit toimivat.
const KINDS = { soak: /liotu/i, seed: /siemen/i, fat: /öljy|^voi|rasva|margariini/i, wet: /hunaj|siirap|soker|maito|piimä|jogur/i };
const sort = a => a.add.filter(x => x.v > 0).reduce((o, x) => { const k = Object.keys(KINDS).find(k => KINDS[k].test(x.n)) || 'dry'; (o[k] ||= []).push(x); return o; }, {});
const join = L => L.length < 2 ? L.join('') : L.slice(0, -1).join(', ') + ' ja ' + L.at(-1);
// Juuren ruokinta, sama ohje Juuri-sivulla ja leivonnassa
export const FEED = [
  'Jääkaapissa ollut juuri ruokitaan kahdesti: ensin edellisenä iltana ja toisen kerran ennen leivontaa. Huoneenlämmössä pidetylle riittää yksi kerta.',
  'Anna vettä ja jauhoja kumpaakin vähintään yhtä paljon kuin juurta on. Mitä enemmän ruokaa, sitä pidempään juuri nousee. Juuri-sivu laskee ajan.',
  'Merkitse pinta kuminauhalla. Juuri on valmis, kun se on tuplaantunut ja täynnä kuplia.',
  'Säästä aina osa juuresta seuraavaa kertaa varten.',
];
// Juuren hoito -osiot: [avain, otsikko, lista tai otsikko-selitys-parit]
export const CARE = [
  ['ruok', 'Näin ruokit juuren', FEED],
  ['suhde', 'Minkä suhteen valitsen?', {
    '1 : 1 : 1': 'Nopein. Sopii, kun haluat leipoa samana päivänä tai virkistät jääkaappijuurta.',
    '1 : 2 : 2 ja 1 : 3 : 3': 'Hyvä arkisuhde, kun ruokit aamulla ja leivot iltapäivällä tai illalla.',
    '1 : 6 : 6 ja 1 : 10 : 10': 'Hidas. Sopii yön yli, ja juuren maku pysyy miedompana.',
    'Omat mitat': 'Aika lasketaan siitä, paljonko jauhoja on juureen verrattuna. Jos vettä on selvästi jauhoja enemmän, juuri jää löysäksi eikä ehkä tuplaannu. Katso silloin kuplia.' }],
  ['valmis', 'Mistä tunnistan valmiin juuren?', [
    'Juuri on vähintään tuplaantunut, ja kuplia näkyy joka puolella lasia.',
    'Pinta on kupera tai juuri tasoittunut. Kun keskelle tulee kuoppa, huippu on ohi.',
    'Tuoksu on raikkaan hapan, ei pistävä.',
    'Kun juuri tuplaantuu kahdella peräkkäisellä ruokinnalla, se on leivontakunnossa.']],
  ['jaa', 'Säilytys jääkaapissa', [
    'Ruoki juuri, anna sen nousta tunti tai pari huoneenlämmössä ja siirrä se sitten kannellisessa lasissa jääkaappiin.',
    'Älä kierrä kantta tiukasti kiinni, jotta kaasu pääsee ulos.',
    'Ruoki juuri noin kerran viikossa, vaikka et leipoisi.',
    'Ennen leivontaa ruoki se kahdesti huoneenlämmössä, esimerkiksi illalla ja aamulla.']],
  ['ong', 'Jos jokin on vialla', {
    'Pinnalla on tummaa nestettä': 'Juuri on nälkäinen. Kaada neste pois ja ruoki juuri.',
    'Haisee asetonilta tai etikalta': 'Juuri tarvitsee ruokaa. Kokeile suurempaa suhdetta, esimerkiksi 1 : 3 : 3.',
    'Nousee hitaasti': 'Siirrä juuri lämpimämpään ja ruoki se kahdesti peräkkäin. Pieni määrä ruista auttaa.',
    'Näkyy hometta tai vaaleanpunaista väriä': 'Heitä juuri pois. Sitä ei voi pelastaa.' }],
];
export const hasSeeds = a => !!sort(a).seed;
// Perusohje on sama kaikille resepteille. p = vaihe, jossa kohta näkyy leivonnan aikana.
// a = amounts(), g = grammojen muotoilu, o: { rolls, pieces, loaves, target, oven, proof }. Ilman proof-tietoa näytetään molemmat kohotustavat.
export function guide(a, g, o) {
  const k = sort(a), t = L => join(L.map(x => `${g(x.v)} ${x.n}`)), keep = Math.max(5, Math.round(a.flour * .04 / 5) * 5), R = o.rolls, K = o.oven, cold = o.proof !== 'room', room = o.proof !== 'cold', both = cold && room;
  const oil = (k.fat || []).filter(x => /öljy/i.test(x.n)), fat = (k.fat || []).filter(x => !/öljy/i.test(x.n));
  return [
    { p: 'feed', n: 'Juuren ruokinta', t: [
      `Sekoita ${a.feed[0]} g juurta, ${a.feed[1]} g vettä ja ${a.feed[2]} g vehnäjauhoja.`, ...FEED] },
    { p: 'starter', n: 'Sekoitus', t: [
      k.seed && `Laita siemenet likoamaan pari tuntia etukäteen: ${t([...k.seed, ...(k.soak || [])])}.`,
      `Mittaa kulhoon ${g(a.water - keep)} vettä ja sekoita siihen ${t([{ n: 'juurta', v: a.starter }, ...(k.wet || [])])}. Jätä ${g(keep)} vettä sivuun.`,
      `Lisää jauhot${k.dry ? ` sekä ${t(k.dry)}` : ''}. Sekoita vain niin kauan, ettei kuivia jauhoja näy. Älä vaivaa, äläkä lisää vielä suolaa.`,
      'Kaavi kulhon reunat puhtaiksi ja peitä.'] },
    { p: 'rest', n: 'Lepo', t: [
      'Anna taikinan levätä peitettynä noin tunti. Jauhot imevät veden, ja sitko alkaa muodostua ilman vaivaamista.',
      'Pelkälle vehnälle riittää puoli tuntia. Jos täysjyvää on paljon, lepo saa kestää kaksikin tuntia.'] },
    { p: 'rest', n: 'Suola', t: [
      a.salt > 0 ? `Ripottele taikinalle ${g(a.salt)} suolaa ja kaada päälle loput vedestä. Puristele sekaisin märin käsin.` : 'Kaada päälle loput vedestä ja puristele sekaisin märin käsin.',
      fat.length && `Puristele samalla joukkoon ${t(fat)}.`,
      'Käännä reunoja keskelle, kunnes taikina tuntuu kimmoisalta. Lopeta, jos se alkaa repeillä.',
      oil.length ? `Kaada ${t(oil)} läpinäkyvän astian pohjalle ja siirrä taikina siihen. Öljy sekoittuu taitellessa.` : 'Siirrä taikina läpinäkyvään astiaan, jonka pohja on kostutettu.'] },
    { p: 'bulk', n: 'Nousu ja taittelut', t: [
      `Taittele 3 kertaa puolen tunnin välein. Nosta reunaa märin käsin, kunnes se vastustaa, ja taita se keskelle. Kierrä astiaa ja toista joka puolelta.${k.seed ? ' Lisää siemenet ensimmäisessä taittelussa.' : ''}`,
      'Lopeta taittelu, kun taikina ei enää anna periksi.',
      `Anna sen jälkeen nousta rauhassa, kunnes kasvua on noin ${o.target} % ja taikina tuntuu ilmavalta. Katso taikinaa, älä kelloa.`,
      R && cold && `${both ? 'Jos paistat vasta aamulla, laita' : 'Laita'} taikina kannellisessa astiassa yöksi jääkaappiin.`] },
    !R && { p: 'bulk', n: 'Esimuotoilu', t: [
      'Kumoa taikina pöydälle, jota ei ole jauhotettu. Jauhota kädet ja taikinan pinta.',
      `${o.loaves > 1 ? `Jaa taikina ${o.loaves} osaan ja pyöritä ne palloiksi` : 'Pyöritä taikina palloksi'}, kunnes pinta on kireä. Löysää taikinaa on helpointa kääntää lastalla.`] },
    !R && { p: 'bench', n: 'Pöytälepo', t: [
      'Anna pallon levätä puoli tuntia, jotta se rentoutuu. Älä odota pidempään, ettei se leviä.',
      'Vuoraa kori liinalla ja jauhota se hyvin. Riisijauho estää tarttumisen parhaiten.'] },
    R ? { p: o.proof === 'room' ? 'bulk' : 'chill', n: 'Muotoilu', t: [
      `Kumoa taikina jauhotetulle pöydälle${o.proof === 'cold' ? ' suoraan jääkaapista' : ''}. Älä vaivaa sitä uudelleen.`,
      `Jaa se ${o.pieces} palaan, noin ${g(a.total / o.pieces)} kukin. Voit jättää palat sellaisiksi tai pyörittää pinnan kireäksi. Mitä vähemmän käsittelet, sitä enemmän kuplia säilyy.`,
      'Nosta palat pellille leivinpaperin päälle ja peitä liinalla.'] }
      : { p: 'bench', n: 'Muotoilu', t: [
      'Jauhota pallo, käännä se ylösalaisin ja venytä sitä varovasti.',
      'Taita takareuna ja etureuna keskelle, sitten sivut samalla tavalla.',
      'Käännä sauma alas ja kiristä pinta pyörittämällä. Nosta leipä koriin sauma ylöspäin.'] },
    { p: 'proof', n: 'Kohotus', t: R ? [
      'Kohota liinan alla, kunnes sämpylät ovat selvästi pulleampia. Kylmästä taikinasta siihen menee 2–3 tuntia, viileässä keittiössä pidempään.']
      : [cold && `${both ? 'Yön yli: pidä' : 'Pidä'} koria huoneenlämmössä puolesta tunnista tuntiin, kunnes leipä alkaa nousta. Laita se sitten suojattuna jääkaapin alahyllylle.`,
        cold && 'Leipä odottaa jääkaapissa aamuun tai seuraavaan iltapäivään, tarvittaessa pari vuorokautta. Paista se suoraan kylmänä.',
        room && `${both ? 'Samana päivänä: kohota' : 'Kohota'} liinan alla huoneenlämmössä 2–4 tuntia.`] },
    { p: 'proof', n: R ? 'Uuni kuumaksi' : 'Uuni ja viillot', t: R ? [
      'Kuumenna uuni 225 asteeseen ja jätä tyhjä pelti alatasolle höyryä varten.']
      : [`Kuumenna uuni ja pata ${K.hot} asteeseen. Varaa siihen vähintään 45 minuuttia.`,
        'Kumoa leipä leivinpaperille ja viillä se juuri ennen paistoa. Pidä terää noin 45 asteen kulmassa.',
        'Vähän noussut leipä tarvitsee syvän viillon, hyvin nousseelle riittää matala.'] },
    { p: 'oven', n: 'Paisto', t: R ? [
      'Kaada puoli desiä vettä kuumalle alapellille heti, kun sämpylät ovat uunissa. Varo höyryä.',
      'Paista 15–18 minuuttia. Sämpylät ovat kypsiä, kun suurimman keskellä on 96 °C ja pohja kumisee.']
      : [`Nosta leipä paperin avulla kuumaan pataan ja laita kansi kiinni.${K.drop ? ` Laske lämpö heti ${K.low} asteeseen.` : ''}`,
        `Ota kansi pois, kun leipä on ollut uunissa ${K.lid / 6e4} minuuttia${K.drop ? '' : `, ja laske lämpö ${K.low} asteeseen`}.`,
        `Paistoaika on yhteensä noin ${K.bake / 6e4} minuuttia. Leipä on kypsä, kun sisällä on 96–98 °C ja pohja kumisee.`,
        'Ilman pataa: paista kuumalla pellillä ja pidä alussa uunissa teräsastiaa, jossa on kiehuvaa vettä.'] },
    { p: 'cool', n: 'Jäähdytys', t: R ? [
      'Nosta sämpylät ritilälle puhtaan pyyhkeen alle noin 45 minuutiksi. Kuori jää silloin pehmeäksi.']
      : ['Jäähdytä leipä ritilällä ilman liinaa vähintään tunti. Sisus kypsyy loppuun vasta jäähtyessä.'] },
    { p: 'cool', n: 'Säilytys', t: [
      R ? 'Säilytä huoneenlämmössä paperipussissa tai pyyhkeessä, ei muovipussissa.' : 'Säilytä huoneenlämmössä leikkuupinta alaspäin ja pyyhkeellä peitettynä, ei muovipussissa.',
      'Pakasta se, mitä et syö parissa päivässä.'] },
  ].filter(Boolean).map((s, i) => ({ ...s, i: i + 1, t: s.t.filter(Boolean) }));
}
export const LEVEL = { 1: 'Helppo', 2: 'Keskitaso', 3: 'Vaativa' };
export const byId = id => RECIPES.find(r => r.id === id) || null;
