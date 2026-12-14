import assert from 'node:assert/strict';
import * as L from './logic.js';
import * as C from './recipes.js';
const { H, M } = L, now = +new Date(2026, 11, 14, 9, 0);
const R = { flour: 500, loaves: 2, hyd: 70, st: 20, salt: 2, ratio: 1 };
const o = { temp: 21, target: 70, st: 20, ratio: 1, proof: 'cold', skipFeed: false, pace: 1 };
const T = (n, f) => { f(); console.log('ok', n); };
const bake = x => ({ id: 'b', kind: 'bake', created: now, recipe: R, temp: 21, target: 70, proof: 'cold', skipFeed: false, h0: 7, readings: [], core: [], t: { fold: [] }, ...x });

T('taikinalaskuri', () => { const a = L.amounts(R); assert.deepEqual([a.flour, a.water, a.starter, a.salt], [1000, 700, 200, 20]); assert.equal(Math.round(a.real), 73); assert.ok(a.feed[0] * 3 >= 220); });
T('aikataulu päättyy annettuun hetkeen ja välttää yön', () => {
  const ready = +new Date(2026, 11, 20, 10, 0), p = L.plan(ready, o, now); assert.equal(p.cut, ready); assert.ok(p.feasible && p.proofH >= 8 && p.proofH <= 16);
  assert.ok(p.feed < p.mix && p.mix < p.shape && p.shape < p.oven && p.oven < p.out); assert.ok(Math.abs(p.wet - p.feed - L.starterH(21, 1) * H) < 1); assert.equal(p.mix - p.wet, H); assert.equal(p.shape - p.ball, 30 * M);
});
T('liian tiukka aika hylätään, ehdotettu aika käy', () => { const p = L.plan(now + 5 * H, o, now); assert.ok(!p.feasible); assert.ok(L.plan(p.earliest, o, now).feasible); });
T('lämpimässä nousee nopeammin', () => { const r = L.bulkH(21, 50) / L.bulkH(26, 50); assert.ok(r > 1.7 && r < 2.1); });
T('viivästys siirtää loppuja, kylmänousu joustaa', () => {
  const p = L.plan(now + 40 * H, o, now), b = bake({ readyAt: p.cut, plan: p, t: { fold: [], feed: p.feed, mix: p.mix } }), a = L.forward(b, p.mix, null);
  assert.ok(Math.abs(a.late) < M); const s = p.shape + 2 * H, c = L.forward({ ...b, t: { ...b.t, shape: s } }, s, null); assert.ok(c.late <= Math.max(0, (s + 8 * H) - p.oven) + M);
  const z = p.shape + 14 * H; assert.ok(L.forward({ ...b, t: { ...b.t, shape: z } }, z, null).late > H);
});
T('huonenousussa viive siirtyy suoraan', () => { const q = { ...o, proof: 'room' }, p = L.plan(now + 40 * H, q, now), b = bake({ proof: 'room', readyAt: p.cut, plan: p, t: { fold: [], feed: p.feed, mix: p.mix, shape: p.shape + 2 * H } }); assert.ok(Math.abs(L.forward(b, p.shape + 2 * H, null).late - 2 * H) < M); });
T('juuren arviot', () => {
  const f = { fedAt: now, h0: 4, temp: 22, ratio: 1, checks: [] }, J = c => L.judgeStarter({ ...f, checks: c }, c.at(-1).t);
  assert.equal(J([{ t: now + 3 * H, h: 5.5, surf: 0, bub: 1 }]).h, 'Odota vielä'); assert.ok(J([{ t: now + 6 * H, h: 8.5, surf: 0, bub: 1 }]).ready);
  assert.equal(J([{ t: now + 6 * H, h: 8.5, surf: 0, bub: 1 }, { t: now + 8 * H, h: 7, surf: 2, bub: 1 }]).h, 'Huippu meni jo ohi'); assert.equal(J([{ t: now + 6 * H, h: 5.5, surf: 2, bub: 0 }]).h, 'Ruoki vielä uudelleen');
});
T('taikinan arviot', () => {
  const J = (h, s) => L.judgeDough(bake({ t: { fold: [], mix: now }, readings: [{ t: now + 7 * H, h, s }] }), now + 7 * H);
  assert.equal(J(9, [1, 0, 0]).h, 'Odota vielä'); assert.equal(J(12, [1, 1, 0]).h, 'Valmis muotoiltavaksi'); assert.equal(J(12, [0, 0, 0]).h, 'Tavoite on täynnä'); assert.equal(J(14, [1, 1, 1]).h, 'Muotoile heti');
});
T('hälytykset koskevat vain käynnissä olevaa vaihetta eivätkä liiku itsestään', () => {
  const b = bake({ readyAt: now + 40 * H, plan: L.plan(now + 40 * H, o, now), t: { fold: [], mix: now } }), x = L.alarms(b, null, now, 1, 0), y = L.alarms(b, null, now + 10 * M, 1, 0);
  assert.deepEqual(x.map(a => a.k), ['fold0', 'fold1', 'fold2', 'dcheck', 'dripe']); assert.deepEqual(x, y);
  const c = { ...b, t: { fold: [], mix: now, shape: now, oven: now } }; assert.deepEqual(L.alarms(c, null, now, 1, 0).map(a => a.k), ['lid', 'core']);
  assert.deepEqual(L.alarms({ ...c, t: { ...c.t, out: now } }, null, now, 1, 0).map(a => a.at), [now + H]);
  assert.equal(L.alarms(null, { fedAt: now, h0: 4, temp: 21, ratio: 1, checks: [] }, now, 1, 24).at(-1).at, now + 24 * H);
});
T('vianetsintä: yksi muutos kerrallaan', () => {
  const t = { fold: [], mix: now, shape: now + 6 * H, oven: now + 18 * H, out: now + 19 * H, cut: now + 22 * H }, r = h => [{ t: now + 6 * H, h, s: [] }], D = x => L.advise(bake({ t, crumb: 'gummy', crust: 'hard', core: [{ t: 0, c: 97 }], readings: r(12), ...x }));
  let a = D({ readings: r(9.4) }); assert.equal(a.c, 'under'); assert.equal(a.g, 70); assert.equal(D({ core: [{ t: 0, c: 92 }] }).c, 'core'); assert.equal(D({ t: { ...t, cut: t.out + 30 * M } }).c, 'cut');
  a = D({}); assert.equal(a.c, 'under'); assert.equal(a.g, 80); assert.equal(D({ crumb: 'good' }).c, 'hot'); assert.equal(D({ crumb: 'good', crust: 'good' }).h, 'Toista sama uudelleen');
  a = D({ crumb: 'flat', crust: 'good', readings: r(13.5) }); assert.equal(a.c, 'over'); assert.equal(a.g, 60); assert.equal(D({ crumb: 'dense', starterPeak: 1.5 }).c, 'weak');
});
T('muutokset edelliseen', () => { const a = bake({ readings: [{ t: 1, h: 9.4, s: [] }] }), b = bake({ readings: [{ t: 1, h: 11.5, s: [] }], recipe: { ...R, hyd: 65 } }); assert.deepEqual(L.changes(b, a), ['nousu 34 %'.replace(' ', ' ') + ' → 64 %', 'vesi 70 % → 65 %']); });
T('yhdistäminen: uudempi voittaa, poisto säilyy', () => { const m = L.merge({ a: { upd: 2, v: 1 }, b: { upd: 1 } }, { a: { upd: 1, v: 0 }, b: { upd: 3, del: true } }); assert.equal(m.recs.a.v, 1); assert.ok(m.recs.b.del && m.changed); });
T('sämpylät ja täysjyvä', () => {
  const r = { ...R, loaves: 1, type: 'rolls', wg: 20 }, a = L.amounts(r); assert.deepEqual([a.white, a.wg, a.water], [400, 100, 350]);
  const p = L.plan(now + 40 * H, { ...o, type: 'rolls' }, now); assert.equal(p.cut - p.oven, 62 * M);
  const b = bake({ recipe: r, readyAt: p.cut, plan: p, t: { fold: [], mix: now, shape: now, oven: now } }); assert.deepEqual(L.alarms(b, null, now, 1, 0).map(x => x.k), ['core']); assert.equal(L.forward(b, now, null).at.cut, now + 62 * M);
  const c = { ...b, crumb: 'gummy', crust: 'good', readings: [{ t: now, h: 12, s: [] }], core: [{ t: 0, c: 97 }], t: { ...b.t, out: now, cut: now + 50 * M } }; assert.notEqual(L.advise(c).c, 'cut');
});
T('ehdotus: yön yli pöydällä ei enää jääkaappiin, illalla muotoiltu kyllä', () => {
  const at = (d, h, m) => +new Date(2026, 11, d, h, m), q = { type: 'rolls', temp: 20.3, target: 75, st: 20, ratio: 1, proof: 'auto', skipFeed: true, pace: 1 };
  const a = L.suggest(q, at(13, 19, 42)); assert.equal(a.proof, 'room'); assert.ok(a.t < at(14, 12, 0), L.klo(a.t)); assert.equal(a.p.nights, 0); assert.ok(a.p.wet - at(13, 19, 42) < H);
  const b = L.suggest({ ...q, temp: 25, target: 50 }, at(13, 15, 0)); assert.equal(b.proof, 'cold'); assert.equal(b.p.nights, 0); assert.ok(new Date(b.p.fridge).getHours() < 23 && b.p.shape - b.p.fridge >= 8 * H && b.p.oven - b.p.shape < 4 * H && b.p.target === 35 && b.t < at(14, 12, 0), L.klo(b.t));
  assert.equal(L.suggest({ ...q, proof: 'cold' }, at(13, 19, 42)).proof, 'cold');
});
T('kellonaika tekstistä', () => { assert.deepEqual(['800', '8', '0800', '8.05', '8:05', '8,30', '1615', ' 16.15 '].map(L.hhmm), [[8, 0], [8, 0], [8, 0], [8, 5], [8, 5], [8, 30], [16, 15], [16, 15]]); assert.deepEqual(['', '25', '2460', '8.5', 'abc', '8:99'].map(L.hhmm), [null, null, null, null, null, null]); });
T('sämpylätaikina jääkaapissa: vaiheet, jousto ja hälytys', () => {
  const at = (d, h) => +new Date(2026, 11, d, h, 0), q = { type: 'rolls', temp: 25, target: 50, st: 20, ratio: 1, proof: 'cold', skipFeed: true, pace: 1 }, s = L.suggest(q, at(13, 16)), p = s.p;
  const b = bake({ recipe: { ...R, type: 'rolls' }, temp: 25, target: p.target, skipFeed: true, readyAt: s.t, plan: p, t: { fold: [], mix: p.mix } });
  assert.ok(Math.abs(L.forward(b, p.mix, null).late) < M); assert.equal(L.phase(b), 'bulk');
  const f = { ...b, t: { ...b.t, fridge: p.fridge + H } }; assert.equal(L.phase(f), 'chill'); assert.ok(L.forward(f, p.fridge + H, null).late <= H + M);
  assert.deepEqual(L.alarms(f, null, p.fridge + H, 1, 0).map(a => a.k), ['shape']);
  const g = { ...f, t: { ...f.t, shape: p.shape } }; assert.ok(Math.abs(L.forward(g, p.shape, null).at.oven - p.oven) < M); assert.deepEqual(L.alarms(g, null, p.shape, 1, 0).map(a => a.k), ['pre', 'oven']); assert.match(L.alarms(g, null, p.shape, 1, 0)[0].msg, /^Ota anturi.*uuni kuumenemaan$/);
  const d = { ...b, t: { ...b.t, shape: p.fridge } }, w = L.forward(d, p.fridge, null); assert.ok(!w.list.some(x => x.k === 'fridge')); assert.ok(w.at.oven - p.fridge < 2 * H);
});
T('reseptit noudattavat omia ohjearvoja ja määrät täsmäävät', () => {
  assert.equal(new Set(C.RECIPES.map(r => r.id)).size, C.RECIPES.length);
  for (const r of C.RECIPES) {
    assert.deepEqual(C.mixNotes(r.mix), [], r.n); assert.ok(L.KIND[r.type] && C.LEVEL[r.lvl] && r.tip && r.d, r.n);
    const a = L.amounts({ ...r, flour: 500, loaves: 1, ratio: 1 }), s = x => x.reduce((t, y) => t + y.v, 0);
    assert.ok(Math.abs(a.white + s(a.parts) - 500) < 1e-9 && Math.abs(a.total - 500 - a.water - a.starter - a.salt - s(a.add)) < 1e-9, r.n); assert.ok(a.real <= 76 + C.wgOf(r.mix) * .1, r.n + ' ' + a.real);
  }
});
T('jauhojen neuvot ja vanhat merkinnät', () => {
  assert.equal(C.mixNotes([{ k: 'barley', p: 40 }]).length, 1); assert.equal(C.mixNotes([{ k: 'rye', p: 15 }, { k: 'oat', p: 15 }]).length, 1); assert.equal(C.mixNotes([{ k: 'wwheat', p: 30 }]).length, 0); assert.equal(C.wgOf([{ k: 'durum', p: 30 }, { k: 'rye', p: 10 }]), 10);
  const old = L.amounts({ ...R, loaves: 1, wg: 20, wgn: 'ohra' }); assert.deepEqual(old.parts, [{ n: 'täysjyvää, ohra', v: 100 }]); assert.equal(L.mixText({ wg: 20, wgn: 'ohra' }), 'täysjyvää 20 % (ohra)');
});
T('oma resepti grammoista palautuu samoiksi grammoiksi', () => {
  const G = { n: 'Koe', type: 'loaf', count: 2, white: 800, water: 730, starter: 210, salt: 21, mix: [{ k: 'rye', p: 150 }, { k: 'other', p: 50 }], add: [{ n: 'hunajaa', p: 30 }], note: '' }, r = C.fromGrams(G), a = L.amounts({ ...r, loaves: 2, ratio: 1 });
  assert.equal(r.flour, 500); assert.deepEqual([a.white, a.water, a.starter, a.salt, a.parts[0].v, a.add[0].v].map(Math.round), [800, 730, 210, 21, 150, 30]); assert.equal(C.fromGrams({ ...G, white: 0, mix: [] }), null);
});
T('perusohje on sama kaikille, vain määrät ja sämpylöiden vaiheet vaihtuvat', () => {
  const G = (id, o) => { const r = C.byId(id), x = { ...r, flour: 500, loaves: 1, ratio: 1 }; return C.guide(L.amounts(x), v => Math.round(v) + ' g', { rolls: r.type === 'rolls', pieces: 12, loaves: 1, target: 30, oven: L.KIND[r.type], ...o }); }, txt = S => S.flatMap(s => s.t).join('\n'), step = (S, n) => S.find(s => s.n === n).t.join('\n');
  const loaf = G('perus'); assert.deepEqual(loaf.map(s => s.n), ['Juuren ruokinta', 'Sekoitus', 'Lepo', 'Suola', 'Nousu ja taittelut', 'Esimuotoilu', 'Pöytälepo', 'Muotoilu', 'Kohotus', 'Uuni ja viillot', 'Paisto', 'Jäähdytys', 'Säilytys']);
  for (const r of C.RECIPES) for (const proof of ['cold', 'room', undefined]) { const S = G(r.id, { proof }); assert.ok(S.every(s => s.t.length && s.t.every(Boolean)), r.n); assert.ok(!/undefined|NaN|null|false/.test(txt(S)), r.n); assert.equal(S.length, r.type === 'rolls' ? 11 : 13); }
  let x = G('ohrasampyla'); assert.match(step(x, 'Sekoitus'), /320 g vettä.*100 g juurta\. Jätä 20 g/); assert.match(step(x, 'Suola'), /10 g suolaa[\s\S]*15 g rypsiöljyä/); assert.ok(!/öljy/i.test(txt(loaf)));
  assert.match(step(G('kaurasampyla'), 'Sekoitus'), /100 g juurta ja 10 g hunajaa/); x = G('siemen'); assert.match(step(x, 'Sekoitus'), /75 g siemeniä ja 75 g vettä/); assert.match(step(x, 'Nousu ja taittelut'), /ensimmäisessä taittelussa/);
  assert.match(step(loaf, 'Paisto'), /20 minuuttia, ja laske lämpö 220/); assert.match(step(loaf, 'Uuni ja viillot'), /250 asteeseen/);
  assert.equal(G('ohrasampyla', { proof: 'room' }).find(s => s.n === 'Muotoilu').p, 'bulk'); assert.equal(G('ohrasampyla', { proof: 'cold' }).find(s => s.n === 'Muotoilu').p, 'chill');
});
T('lepo, suola, esimuotoilu ja jääkaappi hälyttävät omalla vuorollaan', () => {
  const p = L.plan(now + 40 * H, o, now), b = t => bake({ skipFeed: true, readyAt: p.cut, plan: p, t: { fold: [], ...t } }), A = (t, at = now) => L.alarms(b(t), null, at, 1, 0).map(a => [a.k, Math.round((a.at - now) / M)]), P = t => L.phase(b(t));
  assert.equal(P({ wet: now }), 'rest'); assert.deepEqual(A({ wet: now }), [['salt', 60]]);
  assert.equal(P({ wet: now - H, mix: now }), 'bulk'); assert.equal(P({ wet: now, mix: now, ball: now }), 'bench'); assert.deepEqual(A({ wet: now - 9 * H, mix: now - 8 * H, ball: now }), [['shape', 30]]);
  assert.deepEqual(A({ wet: now - 9 * H, mix: now - 8 * H, ball: now - H / 2, shape: now })[0], ['cold', 30]);
  const list = t => L.forward(b(t), now, null).list.map(x => x.k); assert.deepEqual(list({}).filter(k => !/^fold/.test(k)), ['wet', 'mix', 'ball', 'shape', 'pre', 'oven', 'out', 'cut']);
  assert.ok(!list({ mix: now - 8 * H, shape: now }).some(k => k === 'ball' || k === 'wet')); // vanha leivonta ilman uusia kuittauksia
  const old = { ...b({}), plan: { feed: null, mix: now + 5 * H, shape: p.shape, oven: p.oven } }; assert.equal(L.forward(old, now, null).at.wet, now + 4 * H); assert.equal(L.alarms(old, null, now, 1, 0)[0].at, now + 4 * H);
  assert.ok(Math.abs(L.forward(b({}), now, null).late) < M);
});
T('ilman mittausta ei pyydetä mittaamaan, ja muistutus lasketaan uusimmasta ruokinnasta', () => {
  const b = bake({ h0: null, nom: true, readyAt: now + 40 * H, plan: L.plan(now + 40 * H, o, now), t: { fold: [], mix: now } }), f = t => ({ fedAt: t, h0: 4, temp: 21, ratio: 1, checks: [] }), x = L.alarms(b, f(now - 6 * H), now, 1, 12, f(now));
  assert.deepEqual(x.map(a => a.k), ['fold0', 'fold1', 'fold2', 'dripe', 'refeed'].sort((p, q) => x.findIndex(a => a.k === p) - x.findIndex(a => a.k === q))); assert.ok(!x.some(a => /mittaa/i.test(a.msg))); assert.equal(x.find(a => a.k === 'refeed').at, now + 12 * H);
});
T('taittelujen väli on aina vähintään puoli tuntia', () => {
  const b = f => bake({ readyAt: now + 40 * H, plan: L.plan(now + 40 * H, o, now), t: { fold: f, mix: now } }), at = (f, t) => L.alarms(b(f), null, t, 1, 0).filter(a => /^fold/.test(a.k)).map(a => [a.k, (a.at - now) / M]);
  assert.deepEqual(at([], now), [['fold0', 30], ['fold1', 60], ['fold2', 90]]);
  assert.deepEqual(at([now + 50 * M], now + 50 * M), [['fold1', 80], ['fold2', 110]]); // ensimmäinen 20 min myöhässä
  assert.deepEqual(at([now + 30 * M, now + 75 * M], now + 75 * M), [['fold2', 105]]);
  assert.deepEqual(L.forward(b([now + 50 * M]), now + 50 * M, null).list.filter(x => /^fold/.test(x.k)).map(x => (x.t - now) / M), [50, 80, 110]);
  assert.deepEqual(L.forward(b([]), now + 45 * M, null).list.filter(x => /^fold/.test(x.k)).map(x => (x.t - now) / M), [45, 75, 105]); // myöhässä ja kuittaamatta
  assert.deepEqual(L.folds({ fold: [now + 60 * M] }, now, now + 2.2 * H).map(x => x.i), [1]); // viimeinen ei ehdi enää levätä
});
T('lisäaika antaa oman muistutuksen vain siinä vaiheessa, jossa se pyydettiin', () => {
  const o = { type: 'rolls', proof: 'cold', temp: 24, target: 60, st: 20, skipFeed: true }, b = bake({ h0: null, nom: true, readyAt: now + 40 * H, plan: L.plan(now + 40 * H, o, now), t: { fold: [], mix: now - 4 * H }, more: { f: 'bulk', at: now + 30 * M } });
  const a = x => L.alarms(x, null, now, 1, 0).filter(y => y.k === 'more').map(y => Math.round((y.at - now) / M));
  assert.deepEqual(a(b), [30]); assert.deepEqual(a({ ...b, t: { ...b.t, fridge: now } }), []); assert.deepEqual(a({ ...b, more: undefined }), []); assert.deepEqual(a(undefined), []); assert.deepEqual(a(null), []);
});
T('hälytysteksti kertoo aiheen', () => {
  const n = new Date(2026, 11, 13, 18, 20).getTime(), w = [{ at: n + 100 * M, msg: 'Ruoki hapanjuuri' }, { at: n + 709 * M, msg: 'Muotoile sämpylät' }, { at: n + 900 * M, msg: 'x' }];
  const s = x => L.alarmText(x, n).replace(/\u00a0/g, ' ');
  assert.equal(s(w.slice(0, 1)), 'Seuraava hälytys klo 20.00: Ruoki hapanjuuri.');
  assert.match(s(w), /^Seuraava hälytys klo 20\.00: Ruoki hapanjuuri\. Sen jälkeen .*6\.09: Muotoile sämpylät\. Lisäksi 1 muu\.$/);
});
T('oman reseptin nousutavoite säilyy', () => {
  const G = { n: 'Koe', type: 'loaf', count: 1, white: 500, water: 350, starter: 100, salt: 10, mix: [], add: [], note: '' };
  assert.equal(C.fromGrams({ ...G, target: 30 }).target, 30); assert.ok(!('target' in C.fromGrams({ ...G, target: 0 }))); assert.ok(!('target' in C.fromGrams(G)));
});
T('reseptin omat uuniajat ohjaavat paistoa ja hälytyksiä, sämpylöihin ne eivät vaikuta', () => {
  const oven = { hot: 250, low: 220, lid: 20, bake: 40 }, t = { fold: [], mix: now - 9 * H, shape: now - 2 * H, oven: now }, o = { type: 'loaf', proof: 'room', temp: 24, target: 30, st: 20, skipFeed: true };
  const p = L.plan(now + 20 * H, { ...o, oven }, now), q = L.plan(now + 20 * H, o, now), x = r => L.alarms(bake({ recipe: { type: 'loaf', st: 20, ...r }, readyAt: p.cut, plan: p, t }), null, now, 1, 0);
  assert.equal(p.out - p.oven, 40 * M); assert.equal(q.out - q.oven, 40 * M);
  assert.deepEqual(x({ oven }).map(a => [Math.round((a.at - now) / M), a.msg]), [[20, 'Ota kansi pois ja laske lämpö 220 asteeseen'], [35, 'Mittaa sisälämpötila']]);
  assert.equal(x({ oven: { ...oven, drop: true } })[0].msg, 'Ota kansi pois'); assert.match(x({})[0].msg, /220/); assert.match(x({ oven: { lid: 0 } })[0].msg, /220/); assert.equal(x({ oven: { ...oven, bake: 50 } })[1].at, now + 45 * M);
  assert.equal(L.kind({ recipe: { type: 'rolls', oven } }), L.KIND.rolls);
});
T('lisäajan painallukset lasketaan yhteen', () => {
  const b = bake({ recipe: { type: 'rolls', st: 20 }, t: { fold: [], mix: now - 9 * H, fridge: now - 8 * H, shape: now - H } }), x = L.addMore(b, 30, now);
  assert.deepEqual(x, { f: 'proof', at: now + 30 * M });
  assert.equal(L.addMore({ ...b, more: x }, 30, now + M).at, now + 60 * M);
  assert.equal(L.addMore({ ...b, more: x }, 15, now + 40 * M).at, now + 55 * M);
  assert.equal(L.addMore({ ...b, more: { f: 'bulk', at: now + 5 * H } }, 30, now).at, now + 30 * M);
});
T('ruokintasuhteet: isompi suhde kestää pidempään, ainekset riittävät ja oma tahti vaikuttaa', () => {
  const h = L.RATIOS.map(r => L.starterH(22, r)); assert.ok(h.every((x, i) => !i || x > h[i - 1])); assert.ok(L.starterH(25, 1) === 4 && L.starterH(20, 1) > L.starterH(25, 1)); assert.equal(L.starterH(22, 2, 1.5), L.starterH(22, 2) * 1.5);
  for (const need of [20, 100, 200, 600]) for (const r of L.RATIOS) { const m = L.feedMix(need, r); assert.ok(m[0] + m[1] + m[2] >= need + 15, need + ' ' + r); assert.ok(m[1] === m[0] * r && m[2] === m[1]); }
});
T('ruokinta-aika lasketaan taaksepäin, ja paras suhde ei osu yöhön', () => {
  const n = +new Date(2026, 0, 10, 12), to = +new Date(2026, 0, 11, 9), R = L.ratioTable({ temp: 22, to, now: n }); assert.ok(R.every(x => Math.abs(x.end - to) < 1)); const b = R.filter(x => x.best); assert.equal(b.length, 1); assert.ok(b[0].ok && !b[0].late && b[0].feed >= n);
  const S = L.ratioTable({ temp: 22, to: n + 6 * H, now: n }); assert.deepEqual(S.map(x => x.ok), [true, false, false, false, false]);
  const N = L.ratioTable({ temp: 22, at: n, now: n }); assert.ok(N.every(x => x.feed === n && x.from < x.end && x.till > x.end && !x.best));
});
T('valmiiksi kuitattu juuri opettaa tahdin ja lopettaa hälytyksen', () => {
  const n = Date.now(), f = { id: 'a', kind: 'feed', fedAt: n - 8 * H, h0: null, temp: 25, ratio: 1, checks: [] }; assert.equal(L.starterPace([]).k, 1); const p = L.starterPace([{ ...f, ripe: n - 2 * H }]); assert.ok(Math.abs(p.k - 1.5) < .01 && p.n === 1);
  assert.equal(L.judgeStarter({ ...f, fedAt: n - H }, n).ready, false); assert.equal(L.judgeStarter({ ...f, fedAt: n - 4 * H }, n).check, true); assert.equal(L.judgeStarter({ ...f, fedAt: n - 4 * H, ripe: n }, n).ready, true);
  assert.deepEqual(L.alarms(null, { ...f, fedAt: n - H }, n, 1, 0).map(a => a.k), ['jripe']); assert.equal(L.alarms(null, { ...f, fedAt: n - H, ripe: n }, n, 1, 0).length, 0);
});
T('sämpylöiden määrä muuttaa aineksia, koko pysyy eikä pyöristys kerry', () => {
  assert.equal(L.resize(500, 12, 15).flour, 625); let x = { flour: 500, pieces: 12 }; for (const n of [13, 14, 15, 16, 17, 16, 15, 14, 13, 12]) x = L.resize(x.flour, x.pieces, n, x.per); assert.deepEqual([x.flour, x.pieces], [500, 12]);
  assert.equal(L.resize(600, 12, 24, 500 / 12).flour, 1200); // itse muutettu jauhomäärä on uusi lähtökohta
});
T('omat ruokintamitat: aika jauhojen ja juuren suhteesta, grammat säilyvät', () => {
  const n = +new Date(2026, 0, 10, 12), t = L.ratioTable({ temp: 22, at: n, now: n, own: L.ownRatio([30, 60, 60]) }), o = t.at(-1); assert.ok(o.own && t.length === L.RATIOS.length + 1); assert.equal(o.h, t.find(x => x.r === 2).h);
  assert.ok(L.starterH(22, L.ownRatio([30, 60, 75])) > o.h); assert.ok(L.starterH(22, L.ownRatio([100, 50, 50])) < L.starterH(22, 1));
  assert.deepEqual(L.amounts({ ...R, feed: [30, 60, 75], ratio: 2.5 }).feed, [30, 60, 75]); for (const bad of [[0, 1, 1], [1, 2], [null, 5, 5], 'x', undefined]) assert.equal(L.ownFeed(bad), null);
  assert.ok(!L.ratioTable({ temp: 22, to: n + 21 * H, now: n, own: 8 }).some(x => x.own && x.best)); assert.equal(L.ratioTable({ temp: 22, at: n, now: n, own: null }).length, L.RATIOS.length);
});
T('juuren kuva: nousee arvion mukaan ja noudattaa mittauksia', () => {
  const t = +new Date(2026, 0, 10, 12), f = { fedAt: t, h0: 4, temp: 25, ratio: 1, pace: 1, checks: [] }, lv = (x, h) => L.starterLevel(x, t + h * H);
  assert.equal(lv(f, 0).r, 1); assert.ok(lv(f, 1).r < lv(f, 2).r && lv(f, 2).r < lv(f, 3).r); assert.ok(Math.abs(lv(f, 4).r - 2) < .01 && lv(f, 9).r <= 2); assert.ok(lv({ ...f, h0: null }, 2).r > 1);
  const m = { ...f, checks: [{ t: t + 2 * H, h: 6, surf: 0, bub: 1 }] }; assert.deepEqual(lv(m, 2), { r: 1.5, est: false }); assert.ok(lv(m, 2.5).r > 1.5 && lv(m, 2.5).est);
  const d = { ...f, checks: [{ t: t + 4 * H, h: 9, surf: 0, bub: 1 }] }; assert.deepEqual(lv(d, 5), { r: 2.25, est: false });
  assert.equal(lv({ ...f, checks: [{ t: t + 3 * H, h: 7, surf: 0, bub: 1 }, { t: t + 5 * H, h: 5, surf: 2, bub: 0 }] }, 6).r, 1.25); assert.equal(lv({ ...f, ripe: t + 3 * H }, 3.1).r, 2);
});
T('taikinan tahti opitaan myös ilman mittausta', () => {
  const t = +new Date(2026, 0, 10, 12), e = L.bulkH(22, 50, 20), bk = (k, x = {}, i = 0) => ({ t: { mix: t + i * 24 * H, fold: [], fridge: t + i * 24 * H + e * k * H }, temp: 22, target: 50, recipe: { st: 20, type: 'rolls' }, readings: [], h0: null, ...x }), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ' + b);
  assert.equal(L.pace([]), 1); near(L.pace([bk(1.3)]), 1.3); assert.equal(L.paceN([bk(1.3)]), 1);
  near(L.pace([bk(1.2), bk(1.3, {}, 1), bk(1.9, {}, 2)]), 1.3);
  assert.equal(L.paceN([bk(3), bk(.1), { ...bk(1), t: { mix: t, fold: [] } }]), 0);
  near(L.pace([bk(1, { crumb: 'dense' })]), 1.15); near(L.pace([bk(1, { crumb: 'flat' })]), .87); near(L.pace([bk(1, { crumb: 'good' })]), 1);
  const m = bk(1.6, { h0: 10, crumb: 'dense', readings: [{ t: t + e * 1.2 * H, h: 15, s: [] }] }); near(L.pace([m]), 1.2);
  const b = bk(1.4); b.t.ball = b.t.fridge; delete b.t.fridge; near(L.pace([b]), 1.4);
});
T('väärät ajat eivät opeta: yöllä valmistunut ja kesken siirretty', () => {
  const D = (d, h) => +new Date(2026, 0, d, h), f = { fedAt: D(10, 21), h0: 4, temp: 25, ratio: 1, pace: 1, checks: [] }; // arvio klo 1
  assert.equal(L.starterPace([{ ...f, ripe: D(11, 8) }]).n, 0); assert.equal(L.starterPace([{ ...f, ripe: D(11, 2) }]).n, 1); assert.equal(L.starterPace([{ ...f, fedAt: D(10, 10), ripe: D(10, 15) }]).n, 1);
  const e = L.bulkH(22, 50, 20), b = h => ({ t: { mix: D(10, h), fold: [] }, temp: 22, target: 50, recipe: { st: 20, type: 'rolls' }, readings: [], h0: null }), at = (x, k) => x.t.mix + e * k * H;
  assert.equal(L.learnFlag(b(10), at(b(10), .5), 1, 0), 'ask'); assert.equal(L.learnFlag(b(10), at(b(10), .5), 1, 2), null); assert.equal(L.learnFlag(b(10), at(b(10), 1), 1, 0), null); assert.equal(L.learnFlag(b(10), at(b(10), 1.3), 1, 0), null);
  assert.equal(L.learnFlag(b(20), D(11, 8), 1, 2), 'no');
  const x = b(10); x.t.fridge = at(x, .6); assert.equal(L.paceN([x]), 1); assert.equal(L.paceN([{ ...x, learn: 'ask' }]), 0); assert.equal(L.paceN([{ ...x, learn: 'no' }]), 0);
});
