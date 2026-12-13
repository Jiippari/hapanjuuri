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
  { id: 'ohrasampyla', n: 'Ohrasämpylät', type: 'rolls', lvl: 1, mix: [{ k: 'barley', p: 20 }], add: [oil(3)], hyd: 68, d: 'Viidennes ohraa tuo makua, mutta sämpylät pysyvät kuohkeina.', tip: 'Ohra imee vettä hitaasti. Anna taikinan levätä 30 minuuttia, ennen kuin arvioit, tarvitaanko lisää vettä.' },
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
// Sekoitusjärjestys. a = amounts(), g = grammojen muotoilu. Ainekset tunnistetaan nimestä, jotta omatkin reseptit toimivat.
const KINDS = { soak: /liotu/i, seed: /siemen/i, fat: /öljy|^voi|rasva|margariini/i, wet: /hunaj|siirap|soker|maito|piimä|jogur/i };
const sort = a => a.add.filter(x => x.v > 0).reduce((o, x) => { const k = Object.keys(KINDS).find(k => KINDS[k].test(x.n)) || 'dry'; (o[k] ||= []).push(x); return o; }, {});
const join = L => L.length < 2 ? L.join('') : L.slice(0, -1).join(', ') + ' ja ' + L.at(-1);
export const hasSeeds = a => !!sort(a).seed;
export function mixSteps(a, g) {
  const k = sort(a), t = L => join(L.map(x => `${g(x.v)} ${x.n}`)), keep = Math.max(5, Math.round(a.flour * .04 / 5) * 5);
  return [
    k.seed && `Laita siemenet ajoissa likoamaan: ${t([...k.seed, ...(k.soak || [])])}.`,
    `Mittaa kulhoon ${g(a.water - keep)} vettä ja sekoita siihen ${t([{ n: 'juurta', v: a.starter }, ...(k.wet || [])])}. Jätä ${g(keep)} vettä sivuun.`,
    `Lisää jauhot${k.dry ? ` sekä ${t(k.dry)}` : ''}. Sekoita, kunnes kuivia jauhoja ei näy.`,
    'Peitä ja anna levätä 30 minuuttia. Jauhot imevät veden, ja sitko alkaa muodostua.',
    a.salt > 0 ? `Lisää ${g(a.salt)} suolaa ja loput vedestä. Purista sekaisin märin käsin.` : 'Lisää loput vedestä ja purista sekaisin märin käsin.',
    k.fat ? `Lisää ${t(k.fat)} ja vaivaa muutama minuutti. Taikina tuntuu ensin liukkaalta, mutta tasoittuu pian.` : 'Vaivaa muutama minuutti, kunnes taikina on sileämpi.',
    'Siirrä taikina suorareunaiseen astiaan, kuittaa se sekoitetuksi ja mittaa korkeus.' + (k.seed ? ' Lisää siemenet ensimmäisessä taittelussa.' : ''),
  ].filter(Boolean);
}
export const LEVEL = { 1: 'Helppo', 2: 'Keskitaso', 3: 'Vaativa' };
export const byId = id => RECIPES.find(r => r.id === id) || null;
