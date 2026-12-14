// Laskenta ilman käyttöliittymää: kestot, aikataulu, arviot, hälytykset ja vianetsintä.
// Ajat ovat millisekunteja. Testit: node test.mjs
import { FLOURS } from './recipes.js';
export const H = 36e5, M = 6e4;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const fi = (v, d = 1) => (+v).toLocaleString('fi-FI', { maximumFractionDigits: d });
const DAYS = ['su', 'ma', 'ti', 'ke', 'to', 'pe', 'la'];
export const klo = (t, now = Date.now()) => {
  const d = new Date(t), k = 'klo ' + d.getHours() + '.' + String(d.getMinutes()).padStart(2, '0');
  if (d.toDateString() === new Date(now).toDateString()) return k;
  return DAYS[d.getDay()] + (Math.abs(t - now) > 6 * 24 * H ? ' ' + d.getDate() + '.' + (d.getMonth() + 1) + '.' : '') + ' ' + k;
};
// Kellonaika vapaasta tekstistä: 8, 800, 0800, 8.00, 8:00
export function hhmm(s) {
  s = String(s ?? '').trim(); const m = s.match(/^(\d{1,2})(?:\s*[.:, ]\s*(\d{2}))?$/) || s.match(/^(\d{1,2})(\d{2})$/); if (!m) return null;
  const h = +m[1], mi = +(m[2] || 0); return h < 24 && mi < 60 ? [h, mi] : null;
}
export const pvm = t => { const d = new Date(t); return d.getDate() + '.' + (d.getMonth() + 1) + '.' + d.getFullYear(); };
export const dur = ms => { const m = Math.max(0, Math.round(ms / M)), h = Math.floor(m / 60); return h ? h + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min'; };

/* ---------- Taikina ---------- */
// ratio r tarkoittaa ruokintaa 1 : r : r
// Ruokintasuhteet 1 : n : n. Mitä enemmän ruokaa, sitä pidempään juuri kasvaa: aika seuraa laimennuksen logaritmia.
export const RATIOS = [1, 2, 3, 6, 10];
const ratioF = r => Math.log(1 + 2 * (r || 1)) / Math.log(3);
// Ruokinnan ainekset, kun juurta tarvitaan need grammaa. Vähän jää aina talteen.
export function feedMix(need, r) {
  const p = (need * 1.05 + 15) / (1 + 2 * r), s = p >= 20 ? 5 : 1, part = Math.max(5, Math.ceil(p / s) * s);
  return [part, part * r, part * r];
}
// Omat mitat [juuri, vesi, jauhot] grammoina. Nousuaika riippuu eniten siitä, paljonko jauhoja juuri saa syötäväkseen.
export const ownFeed = m => Array.isArray(m) && m.length === 3 && m.every(v => typeof v === 'number' && v > 0 && v <= 5000) ? m : null;
export const ownRatio = m => clamp(m[2] / m[0], .2, 50);
export function amounts(r) {
  const F = r.flour * r.loaves, water = F * r.hyd / 100, starter = F * r.st / 100, salt = F * r.salt / 100;
  // Vanhoissa merkinnöissä on vain täysjyvän osuus ja laji, uusissa koko jauhoseos
  const mix = Array.isArray(r.mix) ? r.mix.map(x => ({ n: FLOURS[x.k]?.g || String(x.k), p: +x.p || 0 })) : r.wg ? [{ n: 'täysjyvää' + (r.wgn ? ', ' + r.wgn : ''), p: r.wg }] : [];
  const gr = x => ({ n: String(x.n), v: F * (+x.p || 0) / 100 }), sum = L => L.reduce((s, x) => s + x.v, 0), parts = mix.map(gr), add = (Array.isArray(r.add) ? r.add : []).map(gr), wg = sum(parts);
  return { flour: F, white: F - wg, wg, parts, add, water, starter, salt, total: F + water + starter + salt + sum(add), real: (water + starter / 2) / (F + starter / 2) * 100, feed: ownFeed(r.feed) || feedMix(starter, r.ratio) };
}

// Sämpylöiden määrä muuttuu, koko pysyy: jauhot seuraavat kappalemäärää. per = jauhoja kappaletta kohti, jotta pyöristykset eivät kerry.
export function resize(flour, pieces, n, per) {
  if (!(per > 0) || Math.round(per * pieces) !== Math.round(flour)) per = flour / pieces;
  return { pieces: n, flour: Math.round(per * n), per };
}
export const mixText = r => Array.isArray(r.mix) ? r.mix.map(x => `${FLOURS[x.k]?.n || x.k} ${fi(x.p)} %`).join(', ') : r.wg > 0 ? `täysjyvää ${fi(r.wg)} %${r.wgn ? ' (' + r.wgn + ')' : ''}` : '';

/* ---------- Kestot ---------- */
// Nousutavoite, kun omia mittauksia ei vielä ole
export const GOAL = 30;
export const bulkH = (temp, goal, st = 20) => 4.5 * 2 ** ((26 - temp) / 5.5) * Math.sqrt(goal / 50) * Math.sqrt(20 / st);
// pc = oman juuren tahti
export const starterH = (temp, ratio, pc = 1) => 4 * 2 ** ((25 - temp) / 6) * ratioF(ratio) * pc;
export const proofH = temp => clamp(1.5 * 2 ** ((24 - temp) / 8), 1, 3.5);
export const FOLDS = [30, 60, 90], REST = 30 * M, PRE = 45 * M;
// Lepo ennen suolaa, lepo esimuotoilun jälkeen ja muotoillun leivän aika pöydällä ennen jääkaappia
export const AUTO = H, BENCH = 30 * M, ROOM = 30 * M;
// Tekemättömät taittelut. Lepo lasketaan edellisestä tehdystä taittelusta, joten väli on aina vähintään puoli tuntia.
// Viimeisenkin jälkeen taikina ehtii levätä ennen nousun loppua, muuten taittelu jätetään pois.
export function folds(t, mix, end) {
  const k = t.fold.filter(Boolean).length, from = k ? Math.max(mix, ...t.fold.filter(Boolean)) : mix;
  return FOLDS.map((_, i) => ({ i, at: from + (i - k + 1) * REST })).filter(x => x.i >= k && (x.i === 0 || x.at <= end - REST));
}
// Leipä paistetaan padassa kannen alla, sämpylät pellillä
export const KIND = {
  loaf: { n: 'Leipä', hot: 250, low: 220, bake: 40 * M, lid: 20 * M, core: 35 * M, cool: H },
  rolls: { n: 'Sämpylät', rolls: true, bake: 17 * M, lid: 0, core: 14 * M, cool: 45 * M },
};
// Resepti voi tuoda leivälle omat uuniajat: { hot, low, lid, bake, drop }. Ajat minuutteina, drop = lämpö alas heti.
export function ovenOf(type, o) {
  const k = KIND[type] || KIND.loaf; if (k.rolls || !(o?.lid > 0 && o.bake > o.lid)) return k;
  return { ...k, hot: +o.hot || k.hot, low: +o.low || k.low, lid: o.lid * M, bake: o.bake * M, core: (o.bake - 5) * M, drop: !!o.drop };
}
export const kind = b => ovenOf(b.recipe?.type, b.recipe?.oven);
// Sämpylät eivät mahdu muotoiltuina jääkaappiin, joten yön yli sinne menee taikina astiassaan (cold).
// Leipä menee jääkaappiin muotoiltuna kohotuskorissa. Lämmin taikina nousee jäähtyessään vielä, joten tavoite on matalampi.
export const inBowl = (type, proof) => type === 'rolls' && proof === 'cold';
export const bowl = b => inBowl(b.recipe?.type, b.proof);
export const bowlTarget = g => Math.min(g, Math.max(35, g - 15));
// Anturi ja taikina voivat olla nousemassa uunissa valon alla
export const EMPTY = 'Ota anturi, taikina ja liinat pois uunista.';
// Lisäaika kertyy: uusi painallus jatkaa vielä tulossa olevaa muistutusta
export const addMore = (b, min, now) => { const f = phase(b); return { f, at: (b.more?.f === f && b.more.at > now ? b.more.at : now) + min * M }; };
export const COLDUP = .75; // kylmä taikina kohoaa hitaammin, h
// Pisin jääkaappiaika tunteina
const coldMax = rolls => rolls ? 16 : 24;

// Kasvu oletetaan kiihtyväksi: kasvu = tavoite · (aika / kesto)²
export function eta(t0, last, goal, tp) {
  if (!last) return t0 + tp * H;
  const e = Math.max(.1, (last.t - t0) / H), p = last.p;
  if (p < 5) return t0 + Math.max(tp, e / Math.sqrt(5 / goal)) * H;
  const w = Math.min(1, p / 30), tg = tp ** (1 - w) * (e / Math.sqrt(p / goal)) ** w;
  return last.t + Math.max(0, tg * (1 - Math.sqrt(p / goal))) * H;
}
export const nextCheck = (base, end) => base + clamp((end - base) * .6, 15 * M, 2 * H);
export const rise = (b, h) => (h / b.h0 - 1) * 100;
export const finalRise = b => { const r = b.readings?.at(-1); return r && b.h0 ? Math.round(rise(b, r.h)) : null; };
const tempOf = x => x.tempAvg ?? x.temp;

// Taikinan nousun pituus suolan lisäyksestä siihen, kun taikina siirtyi jääkaappiin, esimuotoiluun tai muotoiluun
export const bulkRun = b => { const e = b.t.fridge || b.t.ball || b.t.shape; return b.t.mix && e > b.t.mix ? e - b.t.mix : null; };
// Yöllä valmistunut ja vasta aamulla huomattu ei kerro oikeaa kestoa
const morning = t => { const d = new Date(t); d.setHours(6, 0, 0, 0); if (d <= t) d.setDate(d.getDate() + 1); return +d; };
export const overslept = (end, t) => night(end) && t >= morning(end) && t - end > H;
// Voiko siirtymisestä oppia? 'ask' = siirtyi selvästi arviota aiemmin eikä merkkejä ole kirjattu, 'no' = valmistui yöllä
export function learnFlag(b, now, pc, signs) {
  if (finalRise(b) >= 20) return null;
  const end = judgeDough(b, now, pc).end; return overslept(end, now) ? 'no' : signs < 2 && now < b.t.mix + .8 * (end - b.t.mix) ? 'ask' : null;
}
// Yhden leivonnan tahti: toteutunut kesto / arvio. Mittaus on tarkin. Ilman sitä taikina katsotaan valmiiksi silloin, kun se siirtyi eteenpäin.
// Arvioitu sisus korjaa tätä: tiivis taikina olisi tarvinnut lisää aikaa, levinnyt vähemmän. Unohtuneet painallukset jätetään pois.
export function doughPace(b) {
  const run = bulkRun(b); if (!run) return null;
  const p = finalRise(b); if (p >= 20) return (b.readings.at(-1).t - b.t.mix) / H / bulkH(tempOf(b), p, b.recipe.st);
  const k = run / H / bulkH(tempOf(b), b.target, b.recipe.st); if (b.learn || run < H || k < .4 || k > 2.5) return null;
  return k * (b.crumb === 'dense' || b.crumb === 'tunnel' ? 1.15 : b.crumb === 'flat' ? .87 : 1);
}
// Oman keittiön tahti: mediaani viimeisistä kuudesta
const paces = bakes => bakes.map(b => ({ at: b.t.mix, k: doughPace(b) })).filter(x => x.k).sort((a, b) => a.at - b.at).slice(-6).map(x => x.k).sort((a, b) => a - b);
export const paceN = bakes => paces(bakes).length;
export function pace(bakes) { const r = paces(bakes); return r.length ? clamp(r[r.length >> 1], .5, 2) : 1; }

// Juuren tahti: toteutunut aika / arvio. Aika on joko valmiiksi kuitattu hetki tai ensimmäinen mittaus, jossa juuri oli tuplaantunut.
export function starterPace(feeds) {
  const r = feeds.map(f => { const t = f.ripe ?? (f.h0 ? f.checks.find(c => c.h >= 2 * f.h0)?.t : null); return t && t - f.fedAt > H / 2 && !overslept(feedEnd(f), t) ? { at: f.fedAt, k: (t - f.fedAt) / H / starterH(tempOf(f), f.ratio) } : null; })
    .filter(Boolean).sort((a, b) => a.at - b.at).slice(-6).map(x => x.k).sort((a, b) => a - b);
  return { k: r.length ? clamp(r[r.length >> 1], .5, 2) : 1, n: r.length };
}
export const feedEnd = f => f.fedAt + starterH(tempOf(f), f.ratio, f.pace) * H;
// Suhteet taulukoksi. Joko ruokinta tapahtuu hetkellä at, tai juuren pitää olla valmis hetkellä to.
export function ratioTable({ temp, pc = 1, at, to, now, own }) {
  const L = [...RATIOS.map(r => ({ r })), ...(own > 0 ? [{ r: own, own: true }] : [])].map(({ r, own }) => { const h = starterH(temp, r, pc), feed = to != null ? to - h * H : at, end = feed + h * H; return { r, own, h, feed, end, from: end - .15 * h * H, till: end + .2 * h * H, ok: to == null || feed >= now - 10 * M, late: night(to != null ? feed : end) }; });
  // Paras on se, jossa odottelua on vähiten eikä mitään tarvitse tehdä yöllä
  const best = to == null ? null : L.filter(x => x.ok && !x.late && !x.own).sort((a, b) => a.feed - b.feed)[0];
  return L.map(x => ({ ...x, best: x === best }));
}

/* ---------- Aikataulu taaksepäin ---------- */
export const night = t => { const d = new Date(t), h = d.getHours() + d.getMinutes() / 60; return h >= 23 || h < 6; };
// o: {temp, target, st, ratio, proof:'cold'|'room', skipFeed, pace}
export function plan(ready, o, now) {
  const { bake: BAKE, cool: COOL, rolls } = ovenOf(o.type, o.oven), bench = rolls ? 0 : BENCH;
  const bw = inBowl(o.type, o.proof), target = bw ? bowlTarget(o.target) : o.target, up = proofH(o.temp) + COLDUP;
  const bulk = bulkH(o.temp, target, o.st) * (o.pace || 1) * H, start = starterH(o.temp, o.ratio, o.space) * H;
  const back = ph => {
    const out = ready - COOL, oven = out - BAKE, shape = oven - (bw ? up : ph) * H, fridge = bw ? shape - ph * H : null, ball = rolls ? null : shape - bench, mix = (fridge ?? ball ?? shape) - bulk, wet = mix - AUTO, feed = o.skipFeed ? null : wet - start;
    const hands = [['juuren ruokinta', feed], ['taikinan teko', wet], ['suolan lisäys', mix], ['taittelu', mix + FOLDS.at(-1) * M], ['jääkaappiin laitto', fridge], ['muotoilu', shape], ['uunin lämmitys', oven - PRE], ['paisto', out]].filter(x => x[1] != null && night(x[1]));
    return { feed, wet, mix, fridge, ball, shape, target, riseH: bw ? up : ph, pre: oven - PRE, oven, out, cut: ready, proofH: ph, nights: hands.length, late: hands, start: feed ?? wet };
  };
  let opts = [proofH(o.temp)];
  if (o.proof === 'cold') { opts = []; for (let h = 8; h <= coldMax(rolls); h += .5) opts.push(h); }
  const all = opts.map(back), ok = all.filter(p => p.start >= now - 10 * M);
  const best = (ok.length ? ok : all).sort((a, b) => a.nights - b.nights || Math.abs(a.proofH - 12) - Math.abs(b.proofH - 12))[0];
  const least = (o.skipFeed ? 0 : start) + AUTO + bulk + bench + opts[0] * H + (bw ? up * H : 0) + BAKE + COOL;
  return { ...best, feasible: ok.length > 0, earliest: Math.ceil((now + least) / (30 * M)) * 30 * M };
}

// Kuinka hyvin suunnitelma sopii arkeen: pienempi on parempi
const overnight = p => { const a = p.fridge ?? p.shape, d = new Date(a); d.setHours(3, 0, 0, 0); if (d <= a) d.setDate(d.getDate() + 1); return +d < (p.fridge ? p.shape : p.oven); };
export function cost(p, o, now) {
  const e = new Date(p.cut), eh = e.getHours() + e.getMinutes() / 60;
  return p.nights * 3 + (eh > 21.5 || eh < 6 ? 2 : 0) // valmis leipä myöhään illalla ei ilahduta ketään
    + (o.proof === 'cold' && !overnight(p) ? 4 : 0) // jääkaapista on hyötyä vasta yön yli
    + (o.skipFeed ? Math.max(0, (p.wet - now) / H - 1) * 2 : 0); // huipulla oleva juuri ei odota
}
// Valitsee viimeisen nousun tavan ja tarvittaessa valmistumisajan. o.proof: 'auto' | 'cold' | 'room'
export function suggest(o, now, ready) {
  let best = null;
  for (const proof of o.proof === 'auto' ? ['room', 'cold'] : [o.proof]) {
    const q = { ...o, proof }, from = ready ?? plan(now, q, now).earliest;
    for (let t = from; t <= (ready ?? from + 24 * H); t += 30 * M) {
      const p = plan(t, q, now), c = cost(p, q, now) + (t - now) / H * .05 + (p.feasible ? 0 : 1e3);
      if (!best || c < best.c) best = { t, proof, p, c };
    }
  }
  return best;
}

/* ---------- Vaihe ja eteneminen ---------- */
export function phase(b) {
  const t = b.t;
  if (t.out) return b.ratedAt ? 'done' : 'cool';
  if (t.oven) return 'oven';
  if (t.shape) return 'proof';
  if (t.ball) return 'bench';
  if (t.fridge) return 'chill';
  if (t.mix) return 'bulk';
  if (t.wet) return 'rest';
  return t.feed || b.skipFeed ? 'starter' : 'feed';
}
// Juuren korkeus kuvaan lähtökorkeuden kerrannaisena. Mittausten välissä korkeus arvioidaan samalla nousukäyrällä kuin valmistumisaika.
export function starterLevel(f, now) {
  const l = f.checks.at(-1), m = l && f.h0 ? l.h / f.h0 : 1, j = judgeStarter(f, now);
  if (f.ripe) return { r: Math.max(2, m), est: m < 2 };
  if (l && (j.stop || m >= 2 || now - l.t < 10 * M)) return { r: m, est: false };
  const t0 = l ? l.t : f.fedAt, s0 = Math.sqrt(clamp(m - 1, 0, 1)), q = clamp((now - t0) / Math.max(M, j.end - t0), 0, 1);
  return { r: Math.max(m, 1 + (s0 + (1 - s0) * q) ** 2), est: true };
}
export function judgeStarter(f, now) {
  const l = f.checks.at(-1), hrs = starterH(tempOf(f), f.ratio, f.pace);
  if (f.ripe) { const past = now - f.ripe > Math.max(2, hrs * .35) * H; return past ? { end: f.ripe, next: f.ripe, ready: false, stop: true, big: '', h: 'Juuren huippu on jo ohi', p: 'Jos juuri on alkanut laskea, ruoki se uudelleen ennen leivontaa.' } : { end: f.ripe, next: f.ripe, ready: true, stop: true, big: '', h: 'Juuri on valmis', p: 'Tee taikina nyt, kun juuri on voimakkaimmillaan.' }; }
  const end = f.h0 ? eta(f.fedAt, l && { t: l.t, p: (l.h / f.h0 - 1) * 100 }, 100, hrs) : f.fedAt + hrs * H;
  const nx = nextCheck(l?.t || f.fedAt, end), when = nx <= now ? 'Mittaa nyt.' : `Katso uudelleen ${klo(nx, now)}.`, o = { end, next: nx, ready: false, big: '' };
  if (!l) return now < end - M ? { ...o, h: 'Juuri nousee', p: `Valmis arviolta ${klo(end, now)}.` }
    : now < end + Math.max(2, hrs * .35) * H ? { ...o, check: true, h: 'Katso juurta nyt', p: 'Arvion mukaan juuri on valmis. Onko se tuplaantunut ja täynnä kuplia?' }
      : { ...o, check: true, late: true, h: 'Huippu on voinut mennä ohi', p: 'Jos juuri on yhä kupera ja kupliva, voit leipoa. Jos se on laskenut, ruoki se uudelleen.' };
  const pk = Math.max(f.h0, ...f.checks.map(c => c.h)), r = l.h / f.h0, pr = pk / f.h0, fell = l.surf === 2 || l.h < pk * .95;
  o.big = fi(r) + ' ×';
  if (fell && pr >= 2) return { ...o, h: 'Huippu meni jo ohi', p: 'Juuri jaksoi tuplaantua. Jos se alkoi laskea vasta äsken, voit vielä leipoa. Muuten ruoki se uudelleen.', stop: true };
  if (fell) return { ...o, h: 'Ruoki vielä uudelleen', p: 'Juuri laskeutui ennen kuin tuplaantui. Anna sille 1–2 ruokintaa lämpimässä ennen leivontaa.', stop: true };
  if (now - l.t > 3 * H) return { ...o, h: 'Mittaa juuri uudelleen', p: `Edellinen mittaus on tehty ${klo(l.t, now)}, joten tilanne on voinut muuttua.` };
  if (r >= 2 && l.bub) return { ...o, h: 'Juuri on valmis', p: 'Se on vähintään tuplaantunut ja kuplii. Tee taikina nyt, ennen kuin pinta painuu.', ready: true, stop: true };
  if (r >= 2) return { ...o, h: 'Melkein valmis', p: 'Korkeus riittää, mutta kuplia on vähän. Katso uudelleen puolen tunnin päästä.', next: l.t + 30 * M };
  return { ...o, h: 'Odota vielä', p: `${when} Tuplana arviolta ${klo(Math.max(end, now), now)}.` };
}
export function judgeDough(b, now, pc = 1) {
  const l = b.h0 ? b.readings.at(-1) : null, T = b.target, p = l ? Math.round(rise(b, l.h)) : 0;
  const end = eta(b.t.mix, l && { t: l.t, p }, T, bulkH(tempOf(b), T, b.recipe.st) * pc), nx = nextCheck(l?.t || b.t.mix, end);
  const when = nx <= now ? 'Mittaa nyt.' : `Mittaa uudelleen ${klo(nx, now)}.`, o = { end, next: nx, ready: false, big: l ? p + ' %' : '', p0: p };
  if (!l) return { ...o, h: 'Nousu on alkanut', p: `${when} Valmis arviolta ${klo(Math.max(end, now), now)}. Arvio tarkentuu mittauksista.` };
  const pk = Math.max(b.h0, ...b.readings.map(r => r.h)), fell = l.h < pk * .95, s = l.s.filter(Boolean).length;
  if (bowl(b) && p >= T) return { ...o, ready: true, h: p >= T + 25 ? 'Laita heti jääkaappiin' : 'Valmis jääkaappiin', p: 'Peitä astia kannella. Taikina nousee vielä hieman jäähtyessään, joten jätä sille tilaa.' };
  if (p >= T + 25 || (fell && rise(b, pk) >= T)) return { ...o, ready: true, h: 'Muotoile heti', p: 'Nousu on tavoitteen yli tai taikina on alkanut laskea. Käsittele sitä kevyesti.' };
  if (p >= T && s >= 2) return { ...o, ready: true, h: 'Valmis muotoiltavaksi', p: 'Tavoite on täynnä, ja merkit ovat kohdallaan.' };
  if (p >= T) return { ...o, ready: true, h: 'Tavoite on täynnä', p: 'Merkkejä on vielä vähän. Jos taikina tuntuu tiiviiltä, anna sille 20 minuuttia. Jos se hyllyy, muotoile.' };
  if (p >= T - 10 && s === 3) return { ...o, ready: true, h: 'Voit jo muotoilla', p: `Kaikki merkit näkyvät, vaikka tavoitteeseen on vielä ${T - p} prosenttiyksikköä.` };
  return { ...o, h: 'Odota vielä', p: `${when} Valmis arviolta ${klo(Math.max(end, now), now)}.` + (fell ? ' Pinta laski edellisestä, mikä on normaalia taittelun jälkeen.' : '') };
}

// Toteutuneet ajat + arviot niiden jatkoksi. Viivästys siirtää loppuja, kylmänousu joustaa 8 tunnista ylöspäin.
export function forward(b, now, feed, pc = 1) {
  const { bake: BAKE, cool: COOL, n: N, rolls } = kind(b), t = b.t, p = b.plan, at = (real, est) => real ?? Math.max(est, now);
  const tFeed = b.skipFeed ? null : at(t.feed, p.feed);
  const tWet = at(t.wet ?? t.mix, b.skipFeed ? p.wet ?? p.mix - AUTO : t.feed && feed ? judgeStarter(feed, now).end : tFeed + starterH(tempOf(b), b.recipe.ratio, b.space) * H);
  const tMix = at(t.mix, tWet + AUTO);
  const tUp = t.mix ? judgeDough(b, now, pc).end : tMix + bulkH(tempOf(b), b.target, b.recipe.st) * pc * H, bw = bowl(b) && !(t.shape && !t.fridge);
  const tFridge = bw ? at(t.fridge, tUp) : null, tBall = rolls ? null : at(t.ball ?? t.shape, tUp), tShape = at(t.shape, bw ? clamp(p.shape, tFridge + 8 * H, tFridge + 16 * H) : rolls ? tUp : tBall + BENCH);
  const tOven = at(t.oven, bowl(b) ? tShape + (proofH(b.temp) + (t.shape && !t.fridge ? 0 : COLDUP)) * H : b.proof === 'cold' ? clamp(p.oven, tShape + 8 * H, tShape + coldMax(rolls) * H) : tShape + proofH(b.temp) * H);
  const tOut = at(t.out, tOven + BAKE), tCut = at(t.cut, tOut + COOL);
  const L = [];
  const add = (k, n, v, done) => L.push({ k, n, t: v, done: !!done });
  if (!b.skipFeed) add('feed', 'Ruoki juuri', tFeed, t.feed);
  if (t.wet || !t.mix) add('wet', 'Sekoita taikina', tWet, t.wet);
  add('mix', 'Lisää suola', tMix, t.mix);
  t.fold.forEach((x, i) => { if (x) add('fold' + i, `Taittele ${i + 1}/${FOLDS.length}`, x, x); });
  const F = t.shape || t.ball || t.fridge ? [] : folds(t, tMix, tUp).filter(x => x.at > now - 45 * M), wait = F[0] ? Math.max(0, now - F[0].at) : 0;
  F.forEach(x => add('fold' + x.i, `Taittele ${x.i + 1}/${FOLDS.length}`, x.at + wait));
  if (bw) add('fridge', 'Taikina jääkaappiin', tFridge, t.fridge);
  if (!rolls && (t.ball || !t.shape)) add('ball', 'Esimuotoile', tBall, t.ball);
  add('shape', b.proof === 'cold' && !bowl(b) ? 'Muotoile, sitten jääkaappiin' : 'Muotoile ja jätä kohoamaan', tShape, t.shape);
  if (!t.oven) add('pre', 'Uuni kuumenemaan', Math.max(tOven - PRE, t.shape ? 0 : tShape), false);
  add('oven', `${N} uuniin`, tOven, t.oven);
  add('out', 'Ota uunista', tOut, t.out);
  add('cut', 'Valmis syötäväksi', tCut, t.cut);
  return { list: L, at: { feed: tFeed, wet: tWet, mix: tMix, ball: tBall, shape: tShape, oven: tOven, out: tOut, cut: tCut }, late: tCut - b.readyAt };
}

/* ---------- Hälytykset ---------- */
// Vain käynnissä olevan vaiheen ajat: ne eivät liiku itsestään, joten listaa ei kirjoiteta turhaan.
// feed = leivonnan juuri, last = viimeisin ruokinta
export function alarms(b, feed, now, pc, every, last = feed) {
  const A = [], add = (k, at, msg) => { at = Math.round(at / M) * M; if (at > now + 20e3 && !A.some(a => Math.abs(a.at - at) < 5 * M && a.msg === msg)) A.push({ k, at, msg }); };
  const f = b && phase(b);
  if (f === 'feed') add('feed', b.plan.feed, 'Ruoki juuri leipää varten');
  if (f === 'starter' && b.skipFeed) add('wet', b.plan.wet ?? b.plan.mix - AUTO, 'Sekoita taikina');
  if (f === 'rest') add('salt', b.t.wet + AUTO, 'Lisää suola taikinaan');
  if (f === 'bench') add('shape', b.t.ball + BENCH, 'Muotoile leipä');
  if (f === 'proof' && b.proof === 'cold' && !bowl(b)) add('cold', b.t.shape + ROOM, 'Laita leipä jääkaappiin');
  const active = feed && !feed.usedAt && (f === 'starter' && !b.skipFeed || !f || f === 'feed' || f === 'cool');
  if (active && now - feed.fedAt < 48 * H) { const j = judgeStarter(feed, now); if (!j.stop) { if (feed.h0 && j.end - j.next > 20 * M && !night(j.next)) add('jcheck', j.next, 'Mittaa juuri'); add('jripe', j.end, 'Juuri on arviolta valmis. Katso, onko se tuplaantunut ja kuplii'); } }
  if (f === 'bulk') {
    const j = judgeDough(b, now, pc);
    folds(b.t, b.t.mix, j.end).forEach(x => add('fold' + x.i, x.at, `Taittele taikina (${x.i + 1}/${FOLDS.length})`));
    if (!j.ready) { const nom = !b.h0; if (!nom && j.end - j.next > 20 * M && !night(j.next)) add('dcheck', j.next, 'Mittaa taikina'); add('dripe', j.end, nom ? 'Taikina on arviolta valmis, katso merkit' : 'Taikina on arviolta valmis, mittaa se'); }
  }
  if (b?.more && b.more.f === f) add('more', b.more.at, f === 'proof' ? 'Lisäaika on täynnä. Tee painallustesti uudelleen' : bowl(b) ? 'Lisäaika on täynnä. Katso taikina ja laita se jääkaappiin' : 'Lisäaika on täynnä. Katso taikinan merkit');
  if (f === 'chill') add('shape', forward(b, now, feed, pc).at.shape, 'Ota taikina jääkaapista ja muotoile sämpylät');
  if (f === 'proof') { const o = forward(b, now, feed, pc).at.oven; if (o > now + M) { add('pre', o - PRE, `${EMPTY} Laita sitten ${kind(b).rolls ? 'uuni' : 'uuni ja pata'} kuumenemaan`); add('oven', o, `Tee painallustesti. ${kind(b).n} uuniin`); } }
  if (f === 'oven') { const k = kind(b); if (k.lid) add('lid', b.t.oven + k.lid, k.drop ? 'Ota kansi pois' : `Ota kansi pois ja laske lämpö ${k.low} asteeseen`); add('core', b.t.oven + k.core, 'Mittaa sisälämpötila'); }
  if (f === 'cool' && !b.t.cut) add('cut', b.t.out + kind(b).cool, kind(b).rolls ? 'Sämpylät ovat jäähtyneet' : 'Leivän saa nyt leikata');
  if (every && last) add('refeed', last.fedAt + every * H, 'Ruoki hapanjuuri');
  return A.sort((a, b) => a.at - b.at);
}

// Kaksi seuraavaa hälytystä aiheineen, loput lukumääränä
export const alarmText = (w, now = Date.now()) => w.slice(0, 2).map((a, i) => `${i ? 'Sen jälkeen' : 'Seuraava hälytys'} ${klo(a.at, now)}: ${a.msg}.`).join(' ') + (w.length > 2 ? ` Lisäksi ${w.length - 2} ${w.length === 3 ? 'muu' : 'muuta'}.` : '');

/* ---------- Vianetsintä ---------- */
export const CRUMB = { good: 'Hyvä', gummy: 'Taikinainen', dense: 'Tiivis', tunnel: 'Isoja onkaloita, muuten tiivis', flat: 'Litteä, levisi' };
export const CRUST = { good: 'Hyvä', hard: 'Liian kova', soft: 'Pehmeä', pale: 'Vaalea' };
export const EXTRA = { bottom: 'Pohja paloi', sour: 'Liian hapan', bland: 'Mieto maku' };
const SYM = { gummy: { core: 3, under: 3, cut: 3, wet: 1 }, dense: { under: 3, weak: 3 }, tunnel: { under: 3, shape: 2 }, flat: { over: 3, shape: 2, wet: 2 }, hard: { hot: 3, steam: 2 }, soft: { open: 3 }, pale: { open: 3, over: 1 }, bottom: { floor: 3 }, sour: { acid: 3, over: 1 }, bland: { quick: 3 } };
const ORDER = ['core', 'under', 'cut', 'weak', 'over', 'shape', 'wet', 'hot', 'steam', 'open', 'floor', 'acid', 'quick'];
const CAUSE = {
  core: ['Sisus ei ehtinyt kypsyä', 'Paista sisälämpötilaan 96–98 °C', 'Mittaa leivän paksuimmasta kohdasta. Suojaa kuori foliolla, jos se tummuu ennen kuin keskusta on kypsä.'],
  under: ['Nousu jäi lyhyeksi', 'Anna taikinan nousta pidempään', 'Mittaa kasvu suorareunaisesta astiasta ja muotoile vasta, kun tavoite on täynnä.'],
  cut: ['Leipä leikattiin lämpimänä', 'Anna jäähtyä vähintään tunti', 'Sisus kypsyy ja kuivahtaa loppuun jäähtyessä. Pidä muu ennallaan.'],
  weak: ['Juuri ei ollut huipulla', 'Vahvista juurta ensin', 'Ruoki juurta, kunnes se tuplaantuu selvästi, ja tee taikina juuren ollessa huipulla.'],
  over: ['Nousu meni pitkäksi', 'Lyhennä nousua', 'Muotoile aiemmin kuin viimeksi ja pidä muu ennallaan.'],
  shape: ['Muotoilu jäi löysäksi', 'Kiristä muotoilua', 'Esimuotoile, anna levätä puoli tuntia ja kiristä pinta vetämällä taikinaa pöytää vasten.'],
  wet: ['Taikinassa on paljon vettä', 'Vähennä vettä hieman', 'Kokeile 5 prosenttiyksikköä pienempää vesimäärää.'],
  hot: ['Loppupaisto oli kuuma tai pitkä', 'Laske loppulämpöä 10–20 astetta', 'Lopeta paisto mittarin mukaan ja kääri jäähtynyt leipä pyyhkeeseen.'],
  steam: ['Alusta puuttui höyry', 'Paista alku kannen alla', 'Esikuumenna pata ja pidä kansi päällä ensimmäiset 20 minuuttia.'],
  open: ['Kuori sai vähän kuivaa lämpöä', 'Paista 5 min pidempään ilman kantta', 'Kuori saa väriä ja rapeutuu vasta, kun kansi on pois.'],
  floor: ['Pohja sai liikaa lämpöä', 'Suojaa pohja', 'Laita padan alle uunipelti tai siirrä pata tasoa ylemmäs.'],
  acid: ['Pitkä kylmänousu tai nälkäinen juuri', 'Lyhennä kylmänousua', 'Pidä jääkaappinousu 8–10 tunnissa ja ruoki juuri kahdesti ennen leivontaa.'],
  quick: ['Maku ei ehtinyt kehittyä', 'Pidennä kylmänousua', 'Pidä taikina jääkaapissa 14–16 tuntia tai vaihda osa jauhoista täysjyvään.'],
};
export function diagnose(sym, b) {
  const S = {}, why = {}, crumb = sym.some(s => s in CRUMB && s !== 'good');
  for (const s of sym) for (const [c, w] of Object.entries(SYM[s] || {})) S[c] = (S[c] || 0) + (crumb && !(s in CRUMB) ? w / 2 : w);
  let goal = b?.target ?? null;
  const add = (c, w, t) => { if (c in S) { S[c] += w; why[c] = t; } };
  if (b) {
    const p = finalRise(b), T = b.target, core = b.core?.at(-1)?.c, cut = b.t.cut && b.t.out ? b.t.cut - b.t.out : null;
    if (core != null) core < 96 ? add('core', 3, `Sisälämpötila jäi ${fi(core)} asteeseen.`) : add('core', -4, `Mittasit ${fi(core)} °C, joten tämä on epätodennäköinen.`);
    if (cut != null) cut < kind(b).cool - 5 * M ? add('cut', 3, `Leikkasit leivän ${dur(cut)} uunista ottamisen jälkeen.`) : add('cut', -4, '');
    if (p == null) add('under', 0, 'Nousua ei mitattu, joten tätä ei voi sulkea pois.');
    else if (p < T - 5) add('under', 3, `Nousu jäi ${p} prosenttiin, kun tavoite oli ${T} %.`);
    else if (p >= 85) add('under', -4, '');
    else add('under', -1, `Nousu oli ${p} %, mikä ei välttämättä vielä riittänyt.`);
    if (p != null && p > T + 15) add('over', 2, `Nousu meni ${p} prosenttiin.`);
    if (b.starterPeak != null) b.starterPeak < 2 ? add('weak', 3, `Juuri ehti kasvaa vain ${fi(b.starterPeak)}-kertaiseksi.`) : add('weak', -2, `Juuri oli ${fi(b.starterPeak)}-kertainen.`);
    const hy = b.recipe?.hyd; if (hy) hy >= 78 ? add('wet', 2, `Vettä oli ${fi(hy)} % jauhoista.`) : hy <= 70 && add('wet', -1, '');
    const cold = bowl(b) ? b.t.fridge && b.t.shape - b.t.fridge : b.proof === 'cold' && b.t.oven - b.t.shape; if (cold > 0) add('acid', 1, `Kylmänousu kesti ${dur(cold)}.`);
  }
  const L = ORDER.filter(c => S[c] > 0).sort((a, c) => S[c] - S[a]).map(c => ({ c, cause: CAUSE[c][0], h: CAUSE[c][1], p: CAUSE[c][2], why: why[c] || '' }));
  const ct = L.find(x => x.c === 'cut'); if (ct && b) ct.h = `Anna jäähtyä ${dur(kind(b).cool)}`;
  // Sämpylöissä ei ole kantta
  if (b && kind(b).rolls) for (const x of L) { if (x.c === 'hot') { x.h = 'Lyhennä paistoa'; x.p = 'Ota sämpylät uunista heti, kun keskellä on 96 °C, ja jäähdytä pyyhkeen alla.'; } if (x.c === 'steam') { x.h = 'Lisää höyryä alkuun'; x.p = 'Kaada puoli desiä vettä kuumalle uunipellille, kun laitat sämpylät uuniin.'; } if (x.c === 'open') { x.h = 'Paista pari minuuttia pidempään'; x.p = 'Kuori saa väriä vasta paiston lopussa.'; } }
  if (b && L[0]) {
    const p = finalRise(b), T = b.target;
    if (L[0].c === 'under') goal = p != null && p >= T - 5 ? Math.min(90, T + 10) : T;
    if (L[0].c === 'over') goal = Math.max(20, (p == null ? T : Math.min(T, p)) - 10);
    if (L[0].c === 'under') L[0].h = `Nosta ${goal} prosenttiin asti`;
    if (L[0].c === 'over') L[0].h = `Muotoile jo ${goal} prosentissa`;
  }
  return { list: L, goal };
}
export function advise(b) {
  const sym = [b.crumb, b.crust, ...(b.extra || [])].filter(s => s && s !== 'good'), d = diagnose(sym, b), p = finalRise(b);
  if (d.list[0]) return { ...d.list[0], g: b.crumb === 'good' && p != null ? clamp(Math.round(p / 5) * 5, 20, 90) : d.goal };
  const g = p == null ? b.target : clamp(Math.round(p / 5) * 5, 20, 90);
  return { h: 'Toista sama uudelleen', p: `Tämä onnistui. Tavoittele jälleen ${g} prosentin nousua.`, why: '', g };
}
// Mikä muuttui edelliseen leipään verrattuna
export function changes(b, a) {
  if (!a) return [];
  const L = [], c = (n, x, y, f, min) => { if (x != null && y != null && Math.abs(y - x) >= min) L.push(`${n} ${f(x)} → ${f(y)}`); }, pr = v => fi(v, 0) + ' %', D = (x, i, j) => x.t[i] && x.t[j] ? x.t[j] - x.t[i] : null;
  c('nousu', finalRise(a), finalRise(b), pr, 5); c('täysjyvä', a.recipe.wg || 0, b.recipe.wg || 0, pr, 1);
  if (Array.isArray(a.recipe.mix) && Array.isArray(b.recipe.mix) && Math.abs((a.recipe.wg || 0) - (b.recipe.wg || 0)) < 1 && mixText(a.recipe) !== mixText(b.recipe)) L.push(`jauhot ${mixText(a.recipe) || 'vehnä'} → ${mixText(b.recipe) || 'vehnä'}`);
  c('vesi', a.recipe.hyd, b.recipe.hyd, pr, 1); c('juuri', a.recipe.st, b.recipe.st, pr, 1); c('suola', a.recipe.salt, b.recipe.salt, v => fi(v) + ' %', .1);
  c('lämpötila', tempOf(a), tempOf(b), v => fi(v) + ' °C', 1); c('sisälämpö', a.core?.at(-1)?.c, b.core?.at(-1)?.c, v => fi(v, 0) + ' °C', 1);
  if (a.proof !== b.proof) L.push(b.proof === 'cold' ? 'kylmänousu huonenousun tilalle' : 'huonenousu kylmänousun tilalle'); else c('viimeinen nousu', D(a, 'shape', 'oven'), D(b, 'shape', 'oven'), dur, H); c('lepo ennen suolaa', D(a, 'wet', 'mix'), D(b, 'wet', 'mix'), dur, 20 * M);
  c('jäähdytys', D(a, 'out', 'cut'), D(b, 'out', 'cut'), dur, 20 * M);
  return L;
}

/* ---------- Yhdistäminen laitteiden välillä: uudempi voittaa tietueittain ---------- */
export function merge(a, b) {
  const o = { ...a }; let changed = false;
  for (const [i, r] of Object.entries(b || {})) if (r && typeof r === 'object' && (!o[i] || (r.upd || 0) > (o[i].upd || 0))) { o[i] = r; changed = true; }
  return { recs: o, changed };
}
