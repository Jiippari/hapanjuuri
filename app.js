import * as L from './logic.js';
import { HA } from './ha.js';
import { FLOURS, RECIPES, LEVEL, byId, wgOf, mixNames, mixNotes, fromGrams, guide, FEED, hasSeeds } from './recipes.js';
const { H, M, fi, klo, dur, pvm, clamp } = L;
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = v => { v = String(v ?? '').trim().replace(',', '.'); return v === '' || isNaN(v) ? null : +v; };
const LS = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('Laitteen tallennustila on täynnä. Tee varmuuskopio asetuksista.'); } } };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- Tila ---------- */
let recs = LS.get('hj-recs', {});
const set = { sensor: '', list: '', every: 0, wake: true, ...LS.get('hj-set', {}) };
const form = { type: 'loaf', mix: null, add: [], rid: '', flour: 500, loaves: 1, hyd: 70, st: 20, salt: 2, pieces: 12, ratio: 1, fin: 'auto', starter: '', temp: '', warm: '', target: '', ready: '', ...LS.get('hj-form', {}) };
// Aiempi versio tallensi vain täysjyvän osuuden ja lajin
if (!Array.isArray(form.mix)) { const p = num(form.wg), n = String(form.wgn || ''); form.mix = p > 0 ? [{ k: /ohra/i.test(n) ? 'barley' : /kaura/i.test(n) ? 'oat' : /ruis/i.test(n) ? 'rye' : /spel/i.test(n) ? 'spelt' : /graham/i.test(n) ? 'graham' : 'wwheat', p }] : []; delete form.wg; delete form.wgn; }
if (!Array.isArray(form.add)) form.add = [];
const d = { h: '', h0: '', core: '', surf: 0, bub: 1, s: [false, false, false], fh0: '', ft: '', ftemp: '', fratio: 1, sym: [], rate: null, refeed: false, url: '', err: '', rf: 'all', ro: '', ot: '', nr: LS.get('hj-draft', null) };
let live = null, sensors = [], lists = [], alarmInfo = '', synced = '';

const all = k => Object.values(recs).filter(r => r.kind === k && !r.del);
const feeds = () => all('feed').sort((a, b) => b.fedAt - a.fedAt);
const bakes = () => all('bake');
const active = () => bakes().filter(b => L.phase(b) !== 'done').sort((a, b) => b.created - a.created)[0];
const past = () => bakes().filter(b => b.t.out).sort((a, b) => b.t.out - a.t.out);
const own = () => all('recipe').sort((a, b) => a.n.localeCompare(b.n, 'fi'));
const recOf = id => byId(id) || (recs[id]?.kind === 'recipe' && !recs[id].del ? { ...recs[id], tip: recs[id].note } : null);
const pace = () => L.pace(bakes());
const feedOf = b => (b?.feedId && recs[b.feedId] && !recs[b.feedId].del ? recs[b.feedId] : null);
const curFeed = () => feeds()[0];
const temp = () => live ?? num(form.temp) ?? 21;
const goal0 = () => { const b = past().find(b => b.ratedAt && L.finalRise(b) != null && (b.recipe.type || 'loaf') === form.type && Math.abs((b.recipe.wg || 0) - wgOf(mixOf())) < 15); return b ? L.advise(b).g + (b.off || 0) : L.GOAL; };

function save(r, quiet) { recs[r.id] = { ...r, upd: Date.now() }; LS.set('hj-recs', recs); if (!quiet) render(); later(); }
function drop(id) { recs[id] = { id, del: true, upd: Date.now() }; LS.set('hj-recs', recs); photoDel(id); render(); later(); }
const saveSet = () => { LS.set('hj-set', set); later(); };

/* ---------- Kuvat: vain tässä laitteessa, IndexedDB ---------- */
const idb = new Promise((ok, no) => { const r = indexedDB.open('hapanjuuri', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (mode, f) => { const db = await idb; return new Promise((ok, no) => { const q = f(db.transaction('photos', mode).objectStore('photos')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
const urls = new Map();
const photoPut = async (id, blob) => { await tx('readwrite', s => s.put(blob, id)); if (urls.has(id)) URL.revokeObjectURL(urls.get(id)); urls.set(id, URL.createObjectURL(blob)); };
const photoDel = id => { urls.delete(id); tx('readwrite', s => s.delete(id)).catch(() => {}); };
async function photoUrl(id) { if (!urls.has(id)) { const b = await tx('readonly', s => s.get(id)).catch(() => null); if (b) urls.set(id, URL.createObjectURL(b)); } return urls.get(id); }
async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', .82));
}

/* ---------- Home Assistant ---------- */
const ha = new HA((ev) => { if (ev === 'ready') onReady(); else { if (ev === 'status' && ha.status !== 'on') { live = null; synced = ''; } render(); } });
async function onReady() {
  try {
    const st = await ha.states();
    sensors = st.filter(s => s.attributes.device_class === 'temperature' && s.entity_id.startsWith('sensor.')).map(s => ({ id: s.entity_id, n: s.attributes.friendly_name || s.entity_id, v: s.state })).sort((a, b) => /keitti/i.test(b.n) - /keitti/i.test(a.n) || a.n.localeCompare(b.n, 'fi'));
    lists = st.filter(s => s.entity_id.startsWith('todo.')).map(s => ({ id: s.entity_id, n: s.attributes.friendly_name || s.entity_id }));
    if (!set.list) { const l = lists.find(l => /hapanjuuri/i.test(l.id + l.n)); if (l) { set.list = l.id; LS.set('hj-set', set); } }
    await watch();
    const r = L.merge(recs, clean((await ha.load())?.recs)); recs = r.recs; LS.set('hj-recs', recs);
    await push(); await means(); render();
  } catch (e) { alarmInfo = 'HA vastasi virheellä: ' + e.message; render(); }
}
async function watch() { live = null; if (set.sensor) await ha.watch(set.sensor, v => { live = v; render(); }); }
let timer, pushing = false, again = false;
function later() { clearTimeout(timer); timer = setTimeout(push, 1200); }
// Vie merkinnät ja hälytykset HA:han. Ensin luetaan, jotta toisen laitteen uudemmat merkinnät säilyvät.
async function push() {
  if (ha.status !== 'on') return; if (pushing) { again = true; return; } pushing = true;
  try {
    const remote = clean((await ha.load())?.recs), r = L.merge(recs, remote); recs = r.recs; if (r.changed) LS.set('hj-recs', recs);
    if (L.merge(remote, recs).changed) await ha.store({ recs });
    await syncAlarms(); if (r.changed) render();
  } catch (e) { alarmInfo = 'Hälytyksiä ei saatu päivitettyä: ' + e.message; synced = ''; render(); }
  pushing = false; if (again) { again = false; later(); }
}
const wanted = () => { const b = active(); return L.alarms(b, feedOf(b) || curFeed(), Date.now(), pace(), +set.every, curFeed()); };
async function syncAlarms() {
  if (ha.status !== 'on' || !set.list) return;
  const w = wanted(), sig = set.list + JSON.stringify(w); if (sig === synced) return;
  const n = await ha.syncAlarms(set.list, w); synced = sig; alarmInfo = n ? L.alarmText(w) : 'Ei odottavia hälytyksiä.'; if (view() === 'asetukset' || view() === 'nyt') render();
}
// Toteutunut keskilämpö anturista käynnissä oleville vaiheille
async function means() {
  if (ha.status !== 'on' || !set.sensor) return; const now = Date.now(), b = active(), f = feedOf(b) || curFeed();
  const one = async (r, from) => { if (now - from < 20 * M) return; const v = await ha.mean(set.sensor, from, now); if (v != null && Math.abs(v - (r.tempAvg ?? -99)) >= .2) save({ ...recs[r.id], tempAvg: v }); };
  try { if (b && !b.fixed && L.phase(b) === 'bulk') await one(b, b.t.mix); if (f && !f.fixed && !f.usedAt && now - f.fedAt < 24 * H) await one(f, f.fedAt); } catch {}
}

/* ---------- Ilmoitus apin ollessa auki ---------- */
let seen = Date.now(), armed = [];
function ring() { const now = Date.now(), hit = armed.filter(a => a.at > seen && a.at <= now); seen = now; armed = wanted(); if (hit.length) { toast(hit.map(a => a.msg).join('. ')); navigator.vibrate?.([300, 150, 300]); } }
function toast(t) { const e = $('#toast'); e.innerHTML = `<span>${esc(t)}</span><button data-a="hush">Selvä</button>`; e.hidden = false; }
// Näyttö pysyy päällä kaikilla sivuilla, kun leivonta on käynnissä. Yön yli kestävän jääkaappivaiheen ajan se saa sammua.
let lock = null, asking = false, denied = '';
const idle = b => { const f = L.phase(b); return f === 'chill' || (f === 'proof' && b.proof === 'cold' && !L.bowl(b)); };
const wanting = () => { const b = active(); return !!(set.wake && b && !idle(b) && !document.hidden); };
async function wake() {
  if (asking) return;
  if (!wanting()) { const l = lock; lock = null; l?.release().catch(() => {}); return; }
  if (lock && !lock.released) return;
  asking = true; const was = denied + !!lock;
  try {
    if (!navigator.wakeLock) throw new Error('ei tukea');
    const l = await navigator.wakeLock.request('screen'); lock = l; denied = ''; l.addEventListener('release', () => { if (lock === l) { lock = null; if (!document.hidden) setTimeout(wake, 1e3); } });
  } catch (e) { lock = null; denied = navigator.wakeLock ? 'Puhelin esti tämän juuri nyt. Ota virransäästö pois päältä ja avaa appi uudelleen.' : 'Tämä selain ei osaa pitää näyttöä päällä.'; }
  asking = false; if (!wanting()) wake(); if (was !== denied + !!lock && view() === 'asetukset') render();
}
const wakeInfo = () => { const b = active(); return !set.wake ? '' : !b ? 'Toimii, kun leivonta on käynnissä.' : idle(b) ? 'Näyttö saa sammua, kun taikina on jääkaapissa.' : lock ? 'Käytössä nyt. Näyttö pysyy päällä, kun appi on näkyvissä.' : denied || 'Otetaan käyttöön…'; };

/* ---------- Piirrokset ---------- */
function jar(h0, h, marks, sag) {
  const top = h0 * (Math.max(...marks.map(m => m[0]), h / h0, 1.8) + .25), y = v => 312 - v / top * 282, dy = y(h), n = clamp((h / h0 - 1) * 26, 0, 30), c = sag ? 14 : -12;
  let b = ''; for (let i = 0; i < n; i++) b += `<circle cx="${42 + (i * 61) % 146}" cy="${304 - (i * 37) % Math.max(20, 312 - dy - 26)}" r="${3 + (i * 7) % 6}" fill="var(--dough2)"/>`;
  return `<svg viewBox="0 0 340 330" role="img" aria-label="Astia, jossa pinnan korkeus ja tavoite"><ellipse cx="116" cy="316" rx="104" ry="9" fill="#00000026"/><path d="M28 ${dy}Q115 ${dy + c * 2} 202 ${dy}V300q0 12-12 12H40q-12 0-12-12z" fill="var(--dough)"/><path d="M176 ${dy + c * .5}L202 ${dy}V300q0 12-12 12H176z" fill="var(--dough2)"/>${b}<path d="M22 14V302q0 16 16 16H192q16 0 16-16V14" fill="var(--glass)" fill-opacity=".35" stroke="var(--ink)" stroke-width="5" stroke-linecap="round"/><path d="M40 34V270" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".75"/><rect x="17" y="${y(h0) - 4}" width="196" height="8" rx="4" fill="var(--red)"/><text x="222" y="${y(h0) + 6}" font-size="17" fill="var(--ink)">Alku</text>`
    + marks.map(([m, t]) => `<path d="M17 ${y(h0 * m)}H213" stroke="var(--ink)" stroke-width="3" stroke-dasharray="7 7"/><text x="222" y="${y(h0 * m) + 6}" font-size="17" font-weight="700" fill="var(--ink)">${esc(t)}</text>`).join('') + '</svg>';
}
const loafPic = (c, steam) => `<svg viewBox="0 0 340 250" role="img" aria-label="Leipä"><ellipse cx="170" cy="214" rx="146" ry="14" fill="#00000026"/><path d="M26 196C22 118 84 70 170 70s148 48 144 126c-1 14-12 18-28 18H54c-16 0-27-4-28-18z" fill="#b5652a"/><path d="M26 196c-1-24 4-45 15-62 20 46 70 62 135 62 60 0 112-12 134-46 4 14 5 29 4 46-1 14-12 18-28 18H54c-16 0-27-4-28-18z" fill="#8a4319"/><path d="M62 120c28-28 64-40 106-41" fill="none" stroke="#e09a55" stroke-width="7" stroke-linecap="round"/><path d="M92 156c30-40 84-60 152-50-34 4-100 18-152 50z" fill="#f6dda6"/><path d="M92 156c30-40 84-60 152-50" fill="none" stroke="#6d3212" stroke-width="5" stroke-linecap="round"/>`
  + (c ? `<path d="M214 140 270 50" stroke="#8d969b" stroke-width="5"/><circle cx="278" cy="38" r="30" fill="#fff" stroke="#2a170b" stroke-width="4"/><text x="278" y="44" text-anchor="middle" font-size="17" font-weight="700" fill="#2a170b">${esc(c)}</text>` : '')
  + (steam ? '<path d="M120 56c-12-14 12-22 0-38M165 50c-12-14 12-22 0-38M210 56c-12-14 12-22 0-38" fill="none" stroke="var(--ink)" stroke-width="5" stroke-linecap="round" opacity=".5"/>' : '') + '</svg>';

/* ---------- Rakennuspalat ---------- */
const btn = (a, t, c = '', x = '') => `<button class="${c}" data-a="${a}" ${x}>${t}</button>`;
const stepper = (k, label, by, start) => `<div><p class="t" id="l-${k}">${label}</p><div class="step">${btn('step', '−', '', `data-k="${k}" data-by="${-by}" data-s="${start}" aria-label="Vähennä"`)}<input id="i-${k}" data-d="${k}" inputmode="decimal" autocomplete="off" aria-labelledby="l-${k}" value="${esc(d[k])}" placeholder="–">${btn('step', '+', '', `data-k="${k}" data-by="${by}" data-s="${start}" aria-label="Lisää"`)}</div></div>`;
const chips = (a, opts, on) => `<div class="ch">${opts.map(([v, t]) => btn(a, t, '', `data-v="${v}" aria-pressed="${on(v)}"`)).join('')}</div>`;
const field = (k, t, x = '') => `<label>${t}<input id="f-${k}" data-f="${k}" inputmode="decimal" autocomplete="off" value="${esc(form[k])}" ${x}></label>`;
const err = () => d.err ? `<p class="note" role="alert">${esc(d.err)}</p>` : '';
const g = v => fi(v, v < 20 ? 1 : 0) + ' g';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const hm = t => { const x = new Date(t); return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); };
const hd = t => { const x = new Date(t); return x.getHours() + '.' + String(x.getMinutes()).padStart(2, '0'); };
const mT = 'Anna kellonaika numeroina, esim. 800 tai 8.00.';
const hero = (o, pic) => `<div class="band hero"><div class="in"><div>${o.pre || ''}<h1>${o.h}</h1>${o.big ? `<div class="big">${o.big}</div>` : ''}<p>${o.p || ''}</p>${o.act || ''}</div>${pic || ''}</div></div>`;
const SURF = ['Keskeltä hieman koholla kuin matala kumpu. Juuri nousee vielä.', 'Suora reunasta reunaan, kumpu on hävinnyt. Juuri on huipussa tai lähellä sitä.', 'Keskellä on kuoppa, ja lasissa näkyy usein raita ylempänä. Huippu on ohi.'];
const SIGNS = [[0, 'Pinnalla kuplia'], [1, 'Hyllyy ravistettaessa'], [2, 'Reunat kaartuvat alas']];
const BUB = ['Lasin läpi näkyy vain yksittäisiä pieniä kuplia, ja juuri on tiivistä kuin tahna.', 'Kuplia on joka puolella, myös pohjalla, ja osa on herneen kokoisia. Juuri on vaahtomaista.'];
const starterForm = f => `<div class="stack"><h2>Mittaa juuri</h2>${f.h0 ? stepper('h', 'Korkeus nyt, cm', .5, f.checks.at(-1)?.h ?? f.h0) : stepper('h0', 'Korkeus heti ruokinnan jälkeen, cm', .5, 4)}${f.h0 ? `<div><p class="t">Pinta</p>${chips('surf', [[0, 'Kupera'], [1, 'Tasainen'], [2, 'Painunut keskeltä']], v => d.surf === v)}<p class="s hint">${SURF[d.surf]}</p></div><div><p class="t">Kuplat</p>${chips('bub', [[0, 'Vähän'], [1, 'Runsaasti']], v => d.bub === v)}<p class="s hint">${BUB[d.bub]}</p></div>` : ''}${err()}<div class="row">${btn(f.h0 ? 'jcheck' : 'jh0', 'Tallenna', 'm', `data-id="${f.id}"`)}${f.checks.length ? btn('jundo', 'Poista viimeisin mittaus', 'l', `data-id="${f.id}"`) : ''}</div></div>`;
// Näkyy, kun juurta seurataan tai suunnitellaan, mutta taikinaa ei ole vielä kuitattu
const mixedBtn = (c = '') => { const b = active(), r = b ? b.recipe : recipe(); return b && !['feed', 'starter'].includes(L.phase(b)) ? '' : `<div>${btn('mixed', 'Taikina on sekoitettu', c)}<p class="s" style="margin-top:8px">${esc(r.name || L.kind({ recipe: r }).n)}, ${g(L.amounts(r).flour)} jauhoja.${b ? '' : ' <a href="#reseptit" style="color:inherit">Vaihda resepti</a>'}</p></div>`; };
const starterPic = f => { const l = f?.checks.at(-1), h0 = f?.h0 || 4; return jar(h0, l ? l.h : h0, [[2, 'Tuplana']], l?.surf === 2); };
const conn = () => ha.status === 'on' ? (live != null ? `Anturi näyttää ${fi(live)} °C. ` : '') + (set.list ? alarmInfo : 'Hälytyslistaa ei ole valittu.') : ha.status === 'off' ? 'Puhelinhälytykset saat käyttöön asetuksista.' : ha.status === 'auth' ? 'Kirjautuminen HA:han on vanhentunut. Kirjaudu uudelleen asetuksissa.' : 'HA ei vastaa juuri nyt. Aiemmin ajastetut hälytykset voivat olla vanhentuneita.';

function timeline(b, fw) {
  const i = fw.list.findIndex(x => !x.done);
  return `<h2>Aikataulu</h2><ul class="tl">${fw.list.map((x, n) => `<li class="${x.done ? 'done' : n === i ? 'now' : ''}"><div class="li"><span>${x.n}</span><span>${x.done ? `<input inputmode="numeric" autocomplete="off" data-t="${x.k}" aria-label="${x.n}, toteutunut kellonaika" value="${hd(x.t)}">` : klo(x.t)}</span></div></li>`).join('')}</ul><p class="s">${Math.abs(fw.late) < 15 * M ? 'Leivonta on aikataulussa.' : fw.late > 0 ? `Leivonta valmistuu ${dur(fw.late)} suunniteltua myöhemmin.` : `Leivonta valmistuu ${dur(-fw.late)} suunniteltua aiemmin.`} Toteutuneita kellonaikoja voi korjata.</p>`;
}

/* ---------- Asennus puhelimeen ---------- */
let prompt = null, installed = false;
const standalone = () => installed || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; });
addEventListener('appinstalled', () => { installed = true; prompt = null; bar(); toast('Hapanjuuri on asennettu. Avaa se aloitusnäytöltä.'); });
// Nappi näkyy aina selaimessa. Jos Chrome ei vielä anna asentaa suoraan, nappi avaa ohjeen.
let steps = false;
function bar() {
  const e = $('#install'); e.hidden = standalone(); if (e.hidden) return;
  const ios = /iPhone|iPad/.test(navigator.userAgent);
  e.innerHTML = btn('install', 'Asenna Hapanjuuri puhelimeen', 'm') + (steps ? (ios ? '<ol><li>Avaa tämä sivu Safarissa.</li><li>Paina Jaa.</li><li>Valitse Lisää Koti-valikkoon.</li></ol>' : '<ol><li>Avaa tämä sivu Chromessa, jos se on auki toisen apin sisällä.</li><li>Paina oikean yläkulman ⋮-valikkoa.</li><li>Valitse Lisää aloitusnäytölle tai Asenna sovellus.</li><li>Vahvista painamalla Asenna.</li></ol>') : '');
}

/* ---------- Nyt: yksi vaihe kerrallaan ---------- */
const PH = ['feed', 'starter', 'bulk', 'proof', 'oven', 'cool'], pos = p => PH.indexOf({ rest: 'starter', chill: 'bulk', bench: 'bulk' }[p] || p);
function vNyt(now) {
  const b = active();
  if (!b) {
    const f = curFeed(), j = f && !f.usedAt && now - f.fedAt < 24 * H && L.judgeStarter(f, now);
    return hero({ h: 'Mitä leivotaan?', p: j ? `Juuren tilanne: ${j.h.toLowerCase()}${j.big ? ', ' + j.big : ''}.` : 'Kerro, milloin leivän pitää olla valmis, niin saat aikataulun ja ohjeet vaihe kerrallaan.', act: '<div class="row"><a class="b m" href="#reseptit">Valitse resepti</a><a class="b" href="#aikataulu">Aikataulu</a><a class="b" href="#ohje">Perusohje</a></div>' + (fresh() ? '<br>' + mixedBtn() : '') }, loafPic())
      + `<div class="band"><div class="in stack"><p class="s">${esc(conn())}</p></div></div>`;
  }
  const f = feedOf(b), ph = L.phase(b), am = L.amounts(b.recipe), fw = L.forward(b, now, f, pace()), T = b.t;
  const pre = `<div class="prog" role="img" aria-label="Vaihe ${pos(ph) + 1}/6">${PH.map((x, i) => `<i class="${i <= pos(ph) ? 'on' : ''}"></i>`).join('')}</div>`;
  const go = (a, t, strong = true) => btn(a, t, 'go ' + (strong ? 'm' : ''));
  const tip = recOf(b.recipe.rid)?.tip, own1 = tip ? `<p class="t" style="margin-top:14px">Huomaa tässä reseptissä</p><p class="note pre">${esc(tip)}</p>` : '';
  const dough = `<h2 style="margin-top:26px">Taikinaan</h2>${b.recipe.name ? `<p>${esc(b.recipe.name)}</p>` : ''}${lines(am)}`;
  let o, pic, side = ''; const K = L.kind(b), rolls = !!K.rolls, one = rolls ? 'Sämpylät' : 'Leipä';
  if (ph === 'feed') {
    const w = b.plan.feed - now; o = { h: w > 5 * M ? 'Juuren ruokinta odottaa' : 'Ruoki juuri', big: w > 5 * M ? klo(b.plan.feed, now) : '', p: `Sekoita ${am.feed[0]} g juurta, ${am.feed[1]} g vettä ja ${am.feed[2]} g vehnäjauhoja.`, act: go('feed', 'Ruokin juuren') }; pic = starterPic();
  } else if (ph === 'starter') {
    if (b.skipFeed) { const w = fw.at.wet - now; o = { h: w > 5 * M ? 'Taikinan aika lähestyy' : 'Sekoita taikina', big: w > 5 * M ? klo(fw.at.wet, now) : '', p: 'Käytä juuri huipulla, kun se on kupliva ja vähintään tuplaantunut. Älä lisää vielä suolaa.', act: go('wet', 'Taikina on sekoitettu') }; pic = starterPic(); }
    else { const j = f ? L.judgeStarter(f, now) : { h: 'Odota juurta', p: 'Tee taikina, kun juuri on tuplaantunut.', ready: true }; o = { ...j, act: go('wet', 'Taikina on sekoitettu', j.ready) }; pic = starterPic(f); side = f ? starterForm(f) : ''; }
  } else if (ph === 'rest') {
    const w = T.wet + L.AUTO - now; pic = jar(7, 7, [[1 + b.target / 100, `Tavoite ${b.target} %`]]);
    o = w > M ? { h: 'Taikina lepää', big: dur(w), p: `Lisää suola ${klo(T.wet + L.AUTO, now)}. Pidä taikina peitettynä.`, act: go('mix', 'Lisäsin suolan', false) } : { h: 'Lisää suola', p: 'Lepo on täynnä. Nousu lasketaan siitä, kun kuittaat suolan lisätyksi.', act: go('mix', 'Lisäsin suolan') };
  } else if (ph === 'bulk') {
    const j = L.judgeDough(b, now, pace()), k = T.fold.filter(Boolean).length, nf = L.folds(T, T.mix, j.end)[0], due = nf && now >= nf.at && !j.ready && j.p0 < 40, wait = nf && !due && !j.ready && j.p0 < 40 ? ` Seuraava taittelu ${klo(nf.at, now)}.` : '', l = b.readings.at(-1), h0 = b.h0 || 7;
    const done = x => rolls ? go('shape', 'Muotoilin sämpylät', x) : go('ball', 'Esimuotoilin taikinan', x);
    pic = jar(h0, l && b.h0 ? l.h : h0, [[1 + b.target / 100, `Tavoite ${b.target} %`]]);
    if (!b.h0 && b.nom) { // Ilman mittausta: aika ja merkit ratkaisevat
      const s = d.s.filter(Boolean).length, left = j.end - now, ok = s >= 2 || left <= 0, dueN = nf && now >= nf.at && !ok;
      o = dueN ? { h: 'Taittele taikina', big: `${k + 1}/${L.FOLDS.length}`, p: 'Nosta reunaa, kunnes se vastustaa, ja taita keskelle. Toista joka puolelta.' + (k === 0 && hasSeeds(am) ? ' Lisää samalla liotetut siemenet.' : ''), act: go('fold', 'Taittelin') }
        : { h: s >= 2 ? (L.bowl(b) ? 'Valmis jääkaappiin' : rolls ? 'Valmis muotoiltavaksi' : 'Valmis esimuotoiltavaksi') : ok ? 'Katso merkit' : 'Taikina nousee', big: ok ? '' : dur(left), p: s >= 2 ? 'Merkit ovat kohdallaan.' : ok ? 'Arvioitu aika on täynnä. Jatka, jos näet vähintään kaksi merkkiä. Muuten odota 20 minuuttia.' : `Valmis arviolta ${klo(j.end, now)}. Arvio perustuu vain lämpötilaan, joten katso merkkejä jo aiemmin.${wait}`, act: L.bowl(b) ? go('fridge', 'Laitoin taikinan jääkaappiin', ok) : done(ok) };
      side = `<div class="stack"><h2>Mitä näet?</h2>${chips('sign', SIGNS, v => d.s[v])}<p class="s">Kosteuta sormi ja paina taikinaa kevyesti. Valmis taikina tuntuu ilmavalta ja pehmeältä, ei tiiviiltä.</p><div>${btn('meas', 'Mittaan sittenkin', 'l')}</div></div>`;
    }
    else if (!b.h0) { o = { h: 'Merkitse lähtötaso', p: 'Laita taikina suorareunaiseen astiaan, tasoita pinta ja mittaa korkeus pohjasta.' }; side = `<div class="stack">${stepper('h0', 'Taikinan korkeus, cm', .5, 7)}${err()}<div class="row">${btn('dh0', 'Tallenna korkeus', 'm')}${btn('nomeas', 'Jatka mittaamatta', 'l')}</div><div><h3>Eikö astia sovi mittaamiseen?</h3><p>Paina noin 50 g taikinaa pieneen suoraan lasiin ja laita se taikinan viereen. Mittaa lasia ja kirjaa sen korkeudet tänne. Älä taittele lasin taikinaa.</p></div></div>`; }
    else {
      o = due ? { h: 'Taittele taikina', big: `${k + 1}/${L.FOLDS.length}`, p: 'Mittaa korkeus ennen taittelua. Nosta reunaa, kunnes se vastustaa, ja taita keskelle. Toista joka puolelta.' + (k === 0 && hasSeeds(am) ? ' Lisää samalla liotetut siemenet.' : ''), act: go('fold', 'Taittelin') } : { ...j, p: j.p + wait, act: L.bowl(b) ? go('fridge', 'Laitoin taikinan jääkaappiin', j.ready) : done(j.ready) };
      side = `<div class="stack"><h2>Mittaa taikina</h2>${stepper('h', 'Korkeus nyt, cm', .5, l?.h ?? b.h0)}<div><p class="t">Mitä näet?</p>${chips('sign', SIGNS, v => d.s[v])}</div>${err()}<div class="row">${btn('dcheck', 'Tallenna mittaus', 'm')}${b.readings.length ? btn('dundo', 'Poista viimeisin mittaus', 'l') : ''}</div><div class="row"><span>Tavoite <b>${b.target} %</b></span>${btn('goal', '−5', '', 'data-by="-5" aria-label="Laske tavoitetta"')}${btn('goal', '+5', '', 'data-by="5" aria-label="Nosta tavoitetta"')}</div>`
        + (b.readings.length ? `<ul>${b.readings.map(r => { const q = Math.round(L.rise(b, r.h)); return `<li><div class="li"><span>${klo(r.t, now)}, ${dur(r.t - T.mix)}</span><span>${fi(r.h)} cm, ${q} %</span></div><div class="bar"><i style="width:${clamp(q, 0, 120) / 1.2}%"></i><b style="left:${clamp(b.target, 0, 119) / 1.2}%"></b></div></li>`; }).join('')}</ul>` : '') + '</div>';
    }
  } else if (ph === 'chill') {
    const w = fw.at.shape - now, l = b.readings.at(-1); pic = b.h0 ? jar(b.h0, l ? l.h : b.h0, [[1 + b.target / 100, `Tavoite ${b.target} %`]]) : loafPic();
    o = w > 2 * M ? { h: 'Taikina lepää jääkaapissa', big: dur(w), p: `Muotoile sämpylät ${klo(fw.at.shape, now)}. Taikina odottaa hyvin 8–16 tuntia, joten kiirettä ei ole.`, act: go('shape', 'Muotoilin sämpylät', false) } : { h: 'Muotoile sämpylät', p: `Jaa kylmä taikina ${b.recipe.pieces || 12} palaan ja kohota pellillä liinan alla.`, act: go('shape', 'Muotoilin sämpylät') };
    side = `<p>Kohotus kestää kylmästä taikinasta noin ${dur((L.proofH(b.temp) + L.COLDUP) * H)}.</p>`;
  } else if (ph === 'bench') {
    const w = T.ball + L.BENCH - now; pic = loafPic();
    o = w > M ? { h: 'Pallo lepää', big: dur(w), p: `Muotoile leipä ${klo(T.ball + L.BENCH, now)}. Jauhota sillä aikaa kori.`, act: go('shape', 'Muotoilin leivän', false) } : { h: 'Muotoile leipä', p: 'Lepo on täynnä. Älä odota enää pitkään, ettei pallo leviä.', act: go('shape', 'Muotoilin leivän') };
  } else if (ph === 'proof') {
    const ov = fw.at.oven, heat = now >= ov - L.PRE, toCold = !rolls && b.proof === 'cold' ? T.shape + L.ROOM : 0; pic = loafPic();
    o = { h: ov - now < 2 * M ? 'Tee painallustesti' : heat ? 'Laita uuni kuumenemaan' : b.proof === 'cold' && !rolls ? 'Nousee jääkaapissa' : rolls ? 'Sämpylät kohoavat' : 'Viimeinen nousu', big: ov - now < 2 * M ? '' : dur(ov - now), p: heat ? `${L.EMPTY} ${rolls ? 'Kuumenna uuni 225 asteeseen ja jätä tyhjä pelti alatasolle.' : `Kuumenna pata ${K.hot} asteeseen.`} ${one} uuniin ${klo(ov, now)}.` : `Uuni päälle ${klo(ov - L.PRE, now)}, ${one.toLowerCase()} uuniin ${klo(ov, now)}.`, act: go('oven', rolls ? 'Sämpylät menivät uuniin' : 'Leipä meni uuniin', heat) };
    if (now < toCold) o = { ...o, h: 'Leipä virkoaa pöydällä', big: dur(toCold - now), p: `Laita leipä jääkaappiin ${klo(toCold, now)}, tai vähän myöhemmin, jos se ei ole vielä alkanut nousta. Uuniin ${klo(ov, now)}.` };
    side = '<h2>Painallustesti</h2><p>Paina jauhotetulla sormella noin sentin kuoppa.</p><dl><dt>Kuoppa katoaa heti</dt><dd>Odota vielä puoli tuntia.</dd><dt>Palautuu hitaasti, pieni painauma jää</dt><dd>Valmis uuniin.</dd><dt>Kuoppa ei palaudu</dt><dd>Nousu on pitkällä. Paista heti.</dd></dl>' + (b.proof === 'cold' && !rolls ? '<p class="s">Jääkaappikylmä taikina palautuu aina hitaammin, joten luota silloin enemmän aikaan kuin testiin.</p>' : '');
  } else if (ph === 'oven') {
    const m = (now - T.oven) / M, c = b.core?.at(-1)?.c, big = dur(now - T.oven); pic = loafPic(c != null ? fi(c, 0) + '°' : '96°');
    o = c != null ? (c < 90 ? { h: 'Vielä raaka sisältä', p: `Keskellä on ${fi(c)} °C. Mittaa uudelleen noin ${rolls ? 4 : 10} minuutin päästä.` } : c < 96 ? { h: 'Melkein kypsä', p: `Keskellä on ${fi(c)} °C. Mittaa uudelleen noin ${rolls ? 2 : 5} minuutin päästä.` } : { h: 'Kypsä, ota uunista', p: `Keskellä on ${fi(c)} °C. Lisäaika vain kovettaisi kuorta.` })
      : rolls ? (m < 13 ? { h: 'Sämpylät paistuvat', p: `Kaada heti alussa puoli desiä vettä kuumalle pellille. Mittaa sisälämpötila ${klo(T.oven + K.core, now)}.` } : { h: 'Mittaa sisälämpötila', p: 'Työnnä mittari sämpylän keskelle. Tavoite on 96 °C.' })
      : m < K.lid / M ? { h: 'Paistuu kannen alla', p: K.drop ? `Laske lämpö heti ${K.low} asteeseen. Ota kansi pois ${klo(T.oven + K.lid, now)}.` : `Ota kansi pois ${klo(T.oven + K.lid, now)} ja laske lämpö ${K.low} asteeseen.` } : m < K.core / M - 2 ? { h: `Kansi pois, lämpö ${K.low} °C`, p: `Mittaa sisälämpötila ${klo(T.oven + K.core, now)}.` } : { h: 'Mittaa sisälämpötila', p: 'Työnnä mittari leivän paksuimpaan kohtaan. Tavoite on 96–98 °C.' };
    o = { ...o, big, act: go('out', rolls ? 'Otin sämpylät uunista' : 'Otin leivän uunista', c >= 96) };
    side = `<div class="stack">${stepper('core', 'Sisälämpötila, °C', 1, c ?? 93)}${err()}<div>${btn('dcore', 'Tarkista kypsyys', 'm')}</div></div>`;
  } else {
    const left = T.out + K.cool - now, ate = rolls ? 'Maistoin sämpylää' : 'Leikkasin leivän'; pic = loafPic('', true);
    o = T.cut ? { h: 'Maistuiko?', p: `${rolls ? 'Maistoit sämpylää' : 'Leikkasit leivän'} ${dur(T.cut - T.out)} uunista ottamisen jälkeen.`, act: go('rate', rolls ? 'Arvioi sämpylät' : 'Arvioi leipä') } : left > 0 ? { h: rolls ? 'Anna jäähtyä' : 'Älä leikkaa vielä', big: dur(left), p: `Valmista ${klo(T.out + K.cool, now)}.`, act: go('cut', ate, false) } : { h: rolls ? 'Nyt saa maistaa' : 'Nyt saa leikata', p: `Jäähtynyt ${dur(now - T.out)}.`, act: go('cut', ate) };
  }
  if (ph === 'bulk' || ph === 'proof') {
    const m = b.more?.f === ph && b.more.at > now ? b.more.at : 0;
    side = `<div class="stack" style="margin-bottom:26px"><h2>Tarvitaanko lisäaikaa?</h2>${m ? `<p>Muistutus tulee <b>${klo(m, now)}</b>. Napit lisäävät siihen aikaa.</p>` : `<p>Valitse, milloin ${ph === 'bulk' ? 'taikinaa' : one === 'Leipä' ? 'leipää' : 'sämpylöitä'} katsotaan uudelleen. Saat siitä muistutuksen.</p>`}<div class="row">${[15, 30, 60].map(x => btn('more', (m ? '+' : '') + x + ' min', '', `data-by="${x}"`)).join('')}${m ? btn('nomore', 'Poista muistutus', 'l') : ''}</div></div>` + side;
  }
  side += basics(stepsOf(b.recipe, { target: b.target, proof: b.proof }).filter(x => x.p === ph), 'Näin teet') + own1 + (ph === 'feed' || ph === 'starter' || ph === 'rest' ? dough : '');
  if (ph === 'bulk' || ph === 'bench' || (ph === 'proof' && !rolls)) side += `<div style="margin-top:22px"><p class="t">${rolls ? 'Kun taikina on noussut' : 'Muotoilun jälkeen'}</p>${chips('bproof', rolls ? [['room', 'Muotoilen ja paistan heti'], ['cold', 'Taikina yöksi jääkaappiin']] : [['room', 'Kohotus huoneenlämmössä'], ['cold', 'Yöksi jääkaappiin']], v => b.proof === v)}</div>`;
  return `<div class="cook">${hero({ ...o, pre }, pic)}<div class="band"><div class="in two"><div>${side}</div><div class="stack"><div>${timeline(b, fw)}</div><p class="s">${esc(conn())}</p><div class="row">${btn('undo', 'Peru edellinen vaihe', 'l')}${btn('dropbake', 'Hylkää leipä', 'l', `data-id="${b.id}"`)}</div></div></div></div></div>`;
}

/* ---------- Juuri ---------- */
function vJuuri(now) {
  const f = curFeed(), on = f && !d.refeed, old = feeds().filter(x => x.h0 && x.checks.length).slice(0, 8);
  const j = on && (now - f.fedAt > 36 * H || f.usedAt ? { h: 'Juuri lepää', p: `Ruokittu viimeksi ${klo(f.fedAt, now)}.` + (+set.every ? ` Seuraava ruokinta ${klo(f.fedAt + set.every * H, now)}.` : '') } : L.judgeStarter(f, now));
  if (j && fresh() && f.checks.length) j.act = mixedBtn(j.ready ? 'm' : '');
  const ok = old.map(x => { const k = x.checks.reduce((a, c) => c.h > a.h ? c : a); return { x, k, r: k.h / x.h0 }; });
  return hero(j || { h: 'Onko juuri valmis?', p: 'Ruoki juuri, merkitse lähtökorkeus ja mittaa uudelleen muutaman tunnin päästä.' }, on ? starterPic(f) : jar(num(d.fh0) || 4, num(d.fh0) || 4, [[2, 'Tuplana']]))
    + `<div class="band"><div class="in two"><div>${on ? starterForm(f) + `<br>${btn('refeed', 'Ruokin uudelleen')}` : `<div class="stack"><h2>Ruokin juuren</h2>${stepper('fh0', 'Korkeus heti ruokinnan jälkeen, cm', .5, 4)}<label>Ruokittu klo, tyhjä = nyt<input id="i-ft" data-d="ft" inputmode="numeric" autocomplete="off" placeholder="esim. 800" value="${esc(d.ft)}"></label><div><p class="t">Juuri : vesi : jauho</p>${chips('fratio', [[1, '1 : 1 : 1'], [2, '1 : 2 : 2'], [5, '1 : 5 : 5']], v => d.fratio === v)}</div><label>Lämpötila, °C${live == null ? '' : ', tyhjä = anturi'}<input id="i-ftemp" data-d="ftemp" inputmode="decimal" autocomplete="off" value="${esc(d.ftemp)}" placeholder="${fi(temp())}"></label>${err()}<div class="row">${btn('newfeed', 'Aloita seuranta', 'm')}${f ? btn('norefeed', 'Takaisin', 'l') : ''}</div></div>`}</div>`
    + `<div>${basics([{ n: '', t: FEED }], 'Näin ruokit juuren')}<h2 style="margin-top:26px">Juuren voima</h2>${ok.length ? `<ul>${ok.map(({ x, k, r }) => `<li><div class="li"><span>${pvm(x.fedAt)}</span><span>${fi(r)}-kertainen, ${dur(k.t - x.fedAt)}${x.tempAvg ?? x.temp ? ', ' + fi(x.tempAvg ?? x.temp) + ' °C' : ''}</span></div><div class="bar"><i style="width:${clamp(r / 3 * 100, 2, 100)}%"></i><b style="left:66.6%"></b></div></li>`).join('')}</ul><p class="s">Punainen viiva on tuplaantumisen kohta. ${ok.length > 1 && ok[0].r >= 2 && ok[1].r >= 2 ? 'Juuri on leivontakunnossa, koska se on tuplaantunut kahdesti peräkkäin.' : 'Juuri on leivontakunnossa, kun se tuplaantuu kaksi kertaa peräkkäin.'}</p>` : '<p>Mittaukset kertyvät tähän. Näet, kuinka nopeasti juuri tuplaantuu.</p>'}
<label>Muistuta ruokinnasta<select id="s-every" data-set="every">${[[0, 'Ei muistutusta'], [12, '12 tunnin välein'], [24, 'Joka päivä'], [72, '3 päivän välein'], [168, 'Kerran viikossa (jääkaappi)']].map(([v, t]) => `<option value="${v}" ${+set.every === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div></div></div>`;
}

/* ---------- Aikataulu ja taikinalaskuri ---------- */
// Juuri: 'feed' = ruokitaan aikataulun mukaan, 'fed' = ruokittu jo ja odotetaan, 'ready' = huipulla nyt
const fresh = () => { const f = curFeed(); return f && !f.usedAt && Date.now() - f.fedAt < 24 * H ? f : null; };
const mode = () => form.starter === 'fed' || !form.starter ? (fresh() ? 'fed' : 'feed') : form.starter;
const base = now => mode() === 'fed' ? Math.max(now, L.judgeStarter(fresh(), now).end) : now;
const warm = () => { const t = num(form.warm); return t >= 10 && t <= 35 ? t : null; };
const opts = () => ({ type: form.type, temp: warm() ?? temp(), target: num(form.target) || goal0(), st: num(form.st) || 20, ratio: +form.ratio, proof: form.fin, skipFeed: mode() !== 'feed', pace: pace(), oven: recOf(form.rid)?.oven });
// Jauhoseos lukuina, yhteensä enintään 100 %
const mixOf = () => { let left = 100; return form.mix.map(x => { const p = Math.min(left, clamp(num(x.p) || 0, 0, 100)); left -= p; return { k: x.k, p }; }).filter(x => x.p && FLOURS[x.k]); };
const edited = r => JSON.stringify([mixOf(), recipe().add, num(form.hyd), num(form.st), num(form.salt)]) !== JSON.stringify([r.mix, r.add, r.hyd, r.st, r.salt]);
const ingr = a => [['vehnäjauhoja', a.white], ...a.parts.map(x => [x.n, x.v]), ['vettä', a.water], ['juurta', a.starter], ['suolaa', a.salt], ...a.add.map(x => [x.n, x.v])].filter(x => x[1] > 0);
const local = t => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}T${hm(t)}`; };
const recipe = () => ({ type: form.type, pieces: num(form.pieces) || 12, mix: mixOf(), add: form.add.map(x => ({ n: x.n, p: clamp(num(x.p) || 0, 0, 100) })).filter(x => x.p), wg: wgOf(mixOf()), wgn: mixNames(mixOf()), ...(recOf(form.rid) && { rid: form.rid, name: recOf(form.rid).n, ...(recOf(form.rid).oven && { oven: recOf(form.rid).oven }) }), flour: num(form.flour) || 500, loaves: form.type === 'rolls' ? 1 : num(form.loaves) || 1, hyd: num(form.hyd) || 70, st: num(form.st) || 20, salt: num(form.salt) ?? 2, ratio: +form.ratio });
// Käyttäjän valitsema aika, tai paras ehdotus
function pick(now) { const t = form.ready ? +new Date(form.ready) : NaN; return L.suggest(opts(), base(now), t > now ? t : undefined); }
const readyAt = now => pick(now).t;
const days = (now, t) => { const L = []; for (let i = 0; i < 8; i++) { const x = new Date(now); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() + i); L.push(+x); } if (t > L[7] + 12 * H) L.push(t); return L; };
const dayName = (t, now) => { const x = new Date(t), n = Math.round((new Date(t).setHours(12, 0, 0, 0) - new Date(now).setHours(12, 0, 0, 0)) / (24 * H)); return (n === 0 ? 'Tänään' : n === 1 ? 'Huomenna' : ['Su', 'Ma', 'Ti', 'Ke', 'To', 'Pe', 'La'][x.getDay()]) + ' ' + x.getDate() + '.' + (x.getMonth() + 1) + '.'; };
function vAika(now) {
  const s = pick(now), { t, p } = s, o = { ...opts(), proof: s.proof }, alt = form.ready && L.suggest(opts(), base(now)), r = recipe(), a = L.amounts(r), b = active(), rolls = r.type === 'rolls', one = rolls ? 'Sämpylät' : 'Leipä', rx = recOf(form.rid), notes = mixNotes(r.mix), ok = L.kind({ recipe: r });
  const bw = p.fridge != null, sleep = bw ? `Laita taikina astiassaan jääkaappiin ${klo(p.fridge, now)}, muotoile sämpylät ${klo(p.shape, now)} ja paista.` : o.proof === 'cold' ? `Muotoile ${klo(p.shape, now)} ja laita ${one.toLowerCase()} jääkaappiin ${dur(p.proofH * H)} ajaksi.` : `Taikina nousee ${new Date(p.shape).getDate() !== new Date(p.mix).getDate() ? 'yön yli ' : ''}astiassa. Muotoile ${klo(p.shape, now)}, kohota ja paista.`;
  const shaped = bw ? `suoraan kylmästä taikinasta, kohota liinan alla ${dur(p.riseH * H)}` : o.proof === 'cold' ? `koriin, puoli tuntia pöydällä ja sitten jääkaappiin, yhteensä ${dur(p.proofH * H)}` : `ja kohota liinan alla, ${dur(p.proofH * H)}`;
  const rows = [!o.skipFeed && ['Ruoki juuri', p.feed, `${a.feed[0]} g juurta, ${a.feed[1]} g vettä, ${a.feed[2]} g jauhoja. Ruoki jääkaapissa ollut juuri kerran jo edellisenä iltana.`], ['Sekoita taikina', p.wet, 'juuri huipulla, ei vielä suolaa, sitten tunnin lepo'], ['Lisää suola', p.mix, `nousu alkaa, ${dur((p.fridge ?? p.ball ?? p.shape) - p.mix)} ${warm() != null ? `${fi(o.temp)} asteessa` : 'keittiön lämmössä'}, kunnes kasvua on ${p.target} %`], ['Taittele 3 kertaa', p.mix + 30 * M, 'puolen tunnin välein'], bw && ['Taikina jääkaappiin', p.fridge, `kannellisessa astiassa, ${dur(p.proofH * H)}`], p.ball && ['Esimuotoile', p.ball, 'palloksi, sitten puolen tunnin lepo'], [rolls ? `Muotoile ${r.pieces} sämpylää` : 'Muotoile leipä', p.shape, shaped], ['Uuni kuumenemaan', p.pre, `ensin anturi ja taikina pois uunista, ${rolls ? '225 °C, tyhjä pelti alatasolle' : ok.hot + ' °C, pata sisällä'}`], [one + ' uuniin', p.oven, rolls ? '15–18 min, alussa höyryä' : `${ok.lid / M} min kannella, ${(ok.bake - ok.lid) / M} min ilman`], ['Ota uunista', p.out, rolls ? 'jäähdytä pyyhkeen alla 45 min' : 'jäähdytä ritilällä vähintään tunti'], ['Valmis syötäväksi', p.cut, '']].filter(Boolean);
  return `<div class="band hero"><div class="in one"><h1>${rolls ? 'Sämpylät valmiit' : 'Leipä valmis'} ${klo(t, now)}</h1><p>${p.feasible ? `${o.skipFeed ? 'Sekoita taikina' : 'Ruoki juuri'} ${klo(p.start, now)}. ${sleep}${p.nights ? ` Yöaikaan osuu: ${p.late.map(([n, x]) => `${n} ${klo(x, now)}`).join(', ')}.` : ''}` : `Tähän ei enää ehdi. Aikaisin mahdollinen aika on ${klo(p.earliest, now)}.`}</p>${!p.feasible ? btn('earliest', 'Käytä aikaisinta', 'm', `data-v="${p.earliest}"`) : alt && alt.t !== t && alt.c + 2 < s.c ? btn('earliest', `Parempi aika: ${klo(alt.t, now)}`, 'm', `data-v="${alt.t}"`) : ''}
<div class="gr">${ingr(a).map(([n, v]) => `<div><b>${g(v)}</b>${esc(n)}</div>`).join('')}</div></div></div>
<div class="band"><div class="in two"><div class="stack"><div><p class="t">Resepti</p>${rx ? `<p><b>${esc(rx.n)}</b>${edited(rx) ? ', muokattu' : ''}</p>${rx.tip ? `<p class="note pre">${esc(rx.tip)}</p>` : ''}` : '<p>Et ole valinnut reseptiä. Voit valita valmiin tai säätää taikinan itse alempana.</p>'}<a class="b" href="#reseptit">${rx ? 'Vaihda resepti' : 'Valitse resepti'}</a></div><div><p class="t">Mitä leivot?</p>${chips('type', [['loaf', 'Leipä'], ['rolls', 'Sämpylät']], v => form.type === v)}</div><div class="f"><label>Valmis, päivä<select id="f-rday" data-r="day">${days(now, t).map(x => `<option value="${local(x).slice(0, 10)}" ${local(x).slice(0, 10) === local(t).slice(0, 10) ? 'selected' : ''}>${dayName(x, now)}</option>`).join('')}</select></label><label>Kellonaika<input id="f-rtime" data-r="time" inputmode="numeric" autocomplete="off" value="${hd(t)}"></label></div>
<div><p class="t">Jääkaappi</p>${chips('proof', [['auto', 'Appi valitsee'], ['cold', rolls ? 'Taikina yöksi jääkaappiin' : 'Leipä yöksi jääkaappiin'], ['room', 'Kaikki huoneenlämmössä']], v => form.fin === v)}</div><div><p class="t">Juuri</p>${chips('skip', [['feed', 'Ruokitaan ensin'], ...(fresh() ? [['fed', `Ruokittu ${klo(fresh().fedAt, now)}`]] : []), ['ready', 'On jo huipulla']], v => mode() === v)}</div>${o.skipFeed ? '' : `<div><p class="t">Juuri : vesi : jauho</p>${chips('ratio', [[1, '1 : 1 : 1'], [2, '1 : 2 : 2'], [5, '1 : 5 : 5']], v => +form.ratio === v)}</div>`}
<div class="f">${live == null ? field('temp', 'Keittiön lämpötila, °C', 'placeholder="21"') : `<label>Keittiön lämpötila<input value="${fi(live)} °C, anturista" disabled></label>`}${field('target', 'Nousutavoite, %', `placeholder="${goal0()}"`)}${field('warm', 'Muu nousupaikka, °C', 'placeholder="esim. 25"')}</div><p class="s">Täytä muu nousupaikka, jos taikina nousee muualla kuin keittiön pöydällä, esimerkiksi uunissa valo päällä.</p>
<h2>Taikina</h2><div class="f">${field('flour', rolls ? 'Jauhoja yhteensä, g' : 'Jauhoja leipää kohti, g')}${rolls ? field('pieces', 'Sämpylöitä, kpl') : `<div><p class="t" style="margin-bottom:5px">Leipiä</p>${chips('loaves', [[1, '1'], [2, '2'], [3, '3'], [4, '4']], v => +form.loaves === v)}</div>`}${field('hyd', 'Vettä, % jauhoista')}${field('st', 'Juurta, % jauhoista')}${field('salt', 'Suolaa, % jauhoista')}</div>
<div><p class="t">Muut jauhot, % jauhoista</p>${form.mix.map((x, i) => `<div class="mr"><select id="m-k${i}" data-m="${i}" data-mk="k" aria-label="Jauho ${i + 1}">${Object.entries(FLOURS).map(([k, v]) => `<option value="${k}" ${k === x.k ? 'selected' : ''}>${cap(v.n)}</option>`).join('')}</select><input id="m-p${i}" data-m="${i}" data-mk="p" inputmode="decimal" autocomplete="off" aria-label="Osuus prosentteina" value="${esc(x.p)}">${btn('mixdel', '×', '', `data-i="${i}" aria-label="Poista jauho"`)}</div>`).join('')}<p class="s">Loput ${fi(100 - r.mix.reduce((s, x) => s + x.p, 0))} % on vehnäjauhoa.</p>${notes.map(x => `<p class="note" style="margin-bottom:10px">${esc(x)}</p>`).join('')}${form.mix.length < 4 ? btn('mixadd', 'Lisää jauho') : ''}</div>
${form.add.length ? `<div><p class="t">Lisät, % jauhoista</p>${form.add.map((x, i) => `<div class="mr"><label for="a-p${i}">${esc(cap(x.n))}</label><input id="a-p${i}" data-ad="${i}" inputmode="decimal" autocomplete="off" value="${esc(x.p)}">${btn('adddel', '×', '', `data-i="${i}" aria-label="Poista ${esc(x.n)}"`)}</div>`).join('')}</div>` : ''}
<p class="s">Taikinaa tulee ${g(a.total)}, eli ${rolls ? `${g(a.total / r.pieces)} sämpylää kohti` : `${g(a.total / r.loaves)} leipää kohti`}. Juuren vesi ja jauhot mukaan lukien vettä on ${fi(a.real, 0)} %.${a.real > 76 + r.wg * .1 ? ' Se on aloittelijalle melko löysä taikina.' : ''}</p></div>
<div><h2>Vaiheet</h2><ul class="tl">${rows.map(([n, at, x]) => `<li><div class="li"><span>${n}</span><span>${klo(at, now)}</span></div>${x ? `<span class="s">${x}</span>` : ''}</li>`).join('')}</ul><p class="s">Arvio perustuu ${fi(o.temp)} asteeseen${o.pace !== 1 ? ' ja aiempien taikinoidesi tahtiin' : ''}. Jos jokin vaihe venyy, loput siirtyvät.</p>${b ? '<p class="note">Yksi leipä on jo työn alla. Arvioi tai hylkää se ensin Nyt-välilehdellä.</p>' : `<div class="row">${btn('start', 'Aloita leivonta', 'm', p.feasible ? '' : 'disabled')}${btn('mixed', 'Taikina on jo sekoitettu')}</div>`}<p style="margin-top:22px">Perusohje on sama kaikille resepteille, ja Nyt-sivu näyttää siitä aina käynnissä olevan vaiheen.</p><a class="b" href="#ohje">Lue perusohje</a></div></div></div>`;
}

/* ---------- Reseptit ---------- */
const lines = a => `<ul>${ingr(a).map(([n, v]) => `<li class="li"><span>${esc(cap(n))}</span><b>${g(v)}</b></li>`).join('')}</ul>`;
const stepsOf = (r, o) => guide(L.amounts(r), g, { rolls: r.type === 'rolls', pieces: r.pieces || 12, loaves: r.loaves || 1, oven: L.kind({ recipe: r }), ...o });
const basics = (S, h) => S.length ? `${h ? `<h2 style="margin-top:26px">${h}</h2>` : ''}${S.map(x => `${x.n ? `<h3 class="sh">${x.i}. ${x.n}</h3>` : ''}<ul class="bl">${x.t.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')}` : '';
// Perusohje kokonaan. Määrät tulevat käynnissä olevasta leivonnasta tai valitusta reseptistä.
function vOhje() {
  const b = active(), cur = b ? b.recipe : recipe(), ty = d.ot || cur.type, same = ty === cur.type, r = same ? cur : { type: ty, mix: [], add: [], flour: 500, loaves: 1, pieces: 12, hyd: 70, st: 20, salt: 2, ratio: 1 }, target = same && b ? b.target : same ? num(form.target) || goal0() : L.GOAL;
  const S = stepsOf(r, { target }), n = Math.ceil(S.length / 2);
  return `<div class="band hero"><div class="in one"><h1>Perusohje</h1><p>Sama ohje kaikille resepteille. Määrät on laskettu ${same && cur.name ? `reseptille ${esc(cur.name)}` : `${g(r.flour * r.loaves)} jauhomäärälle`}. Jos reseptissä on oma huomautus, noudata sitä.</p>${chips('ot', [['loaf', 'Leipä'], ['rolls', 'Sämpylät']], v => ty === v)}</div></div>
<div class="band"><div class="in two"><div>${basics(S.slice(0, n))}</div><div>${basics(S.slice(n))}</div></div></div>`;
}
const TONE = ['var(--bar)', '#b5652a', '#6d3212', '#9a8a5c'];
const blank = () => ({ id: '', n: '', type: 'loaf', count: '1', white: '', mix: [], water: '', starter: '', salt: '', target: '', add: [], note: '' });
function ownForm() {
  const r = d.nr, rolls = r.type === 'rolls', f = (k, t, x = 'inputmode="decimal"') => `<label>${t}<input id="n-${k}" data-n="${k}" ${x} autocomplete="off" value="${esc(r[k])}"></label>`, row = (L, i, a, b) => `<div class="mr">${a}<input id="n-${L}p${i}" data-nl="${L}" data-m2="${i}" data-mk="p" inputmode="decimal" autocomplete="off" aria-label="Määrä grammoina" placeholder="g" value="${esc(r[L][i].p)}">${btn('nrdel', '×', '', `data-l="${L}" data-i="${i}" aria-label="Poista rivi"`)}</div>`;
  return `<div class="stack" id="ownbox" style="margin-bottom:36px"><h2>${r.id ? 'Muokkaa reseptiä' : 'Oma resepti'}</h2>${f('n', 'Nimi', 'maxlength="60"')}${chips('nrtype', [['loaf', 'Leipä'], ['rolls', 'Sämpylät']], v => r.type === v)}<p class="s">Kirjoita koko taikinan määrät grammoina, niin kuin ne ohjeessa ovat.</p><div class="f">${f('count', rolls ? 'Sämpylöitä, kpl' : 'Leipiä, kpl')}${f('white', 'Vehnäjauhoja, g')}${f('water', 'Vettä, g')}${f('starter', 'Juurta, g')}${f('salt', 'Suolaa, g')}${f('target', 'Nousutavoite, %', 'inputmode="decimal" placeholder="30"')}</div>
<div><p class="t">Muut jauhot, g</p>${r.mix.map((x, i) => row('mix', i, `<select id="n-mk${i}" data-nl="mix" data-m2="${i}" data-mk="k" aria-label="Jauho ${i + 1}">${Object.entries(FLOURS).map(([k, v]) => `<option value="${k}" ${k === x.k ? 'selected' : ''}>${cap(v.n)}</option>`).join('')}</select>`)).join('')}${r.mix.length < 4 ? btn('nradd', 'Lisää jauho', '', 'data-l="mix"') : ''}</div>
<div><p class="t">Muut ainekset, g</p>${r.add.map((x, i) => row('add', i, `<input id="n-an${i}" data-nl="add" data-m2="${i}" data-mk="n" maxlength="40" autocomplete="off" aria-label="Aines ${i + 1}" placeholder="esim. hunajaa" style="text-align:left" value="${esc(x.n)}">`)).join('')}${r.add.length < 8 ? btn('nradd', 'Lisää aines', '', 'data-l="add"') : ''}</div>
<label>Ohje ja muistiinpanot<textarea id="n-note" data-n="note" maxlength="3000" rows="5" placeholder="Esim. kirjan sivunumero ja se, mikä poikkeaa perusohjeesta">${esc(r.note)}</textarea></label>${err()}<div class="row">${btn('nrsave', 'Tallenna resepti', 'm')}${btn('nrcancel', 'Peru', 'l')}</div></div>`;
}
function vResep() {
  const mine = own().map(r => ({ ...r, mine: true, tip: r.note, d: '' })), L1 = [...mine, ...RECIPES].filter(r => d.rf === 'all' || (d.rf === 'own' ? r.mine : r.type === d.rf));
  const blend = r => { const w = Math.round(100 - r.mix.reduce((s, x) => s + x.p, 0)), P = [['vehnä', w, 'var(--dough)'], ...r.mix.map((x, i) => [FLOURS[x.k]?.n || 'muu jauho', Math.round(x.p), TONE[i]])]; return `<div class="mix" aria-hidden="true">${P.map(p => `<i style="width:${p[1]}%;background:${p[2]}"></i>`).join('')}</div><p class="s lg">${P.map(p => `<span><i style="background:${p[2]}"></i>${cap(p[0])} ${p[1]} %</span>`).join('')}</p>`; };
  return `<div class="band hero"><div class="in one"><h1>Reseptit</h1><p>Valitse resepti, niin appi täyttää jauhot, veden ja nousutavoitteen puolestasi. Työvaiheet ovat kaikissa samat, ja ne löydät perusohjeesta.</p><a class="b" href="#ohje">Perusohje</a></div></div>
<div class="band"><div class="in two"><div>${d.nr ? ownForm() : `<div style="margin-bottom:18px">${btn('nrnew', 'Lisää oma resepti')}</div>`}${chips('rf', [['all', 'Kaikki'], ['loaf', 'Leivät'], ['rolls', 'Sämpylät'], ...(mine.length ? [['own', 'Omat']] : [])], v => d.rf === v)}<ul class="rs">${L1.map(r => { const on = d.ro === r.id, a = L.amounts({ ...r, flour: r.flour || 500, loaves: r.mine && r.type === 'loaf' ? r.count : 1, ratio: 1 }); return `<li><div class="li"><h3>${esc(r.n)}</h3><span class="s">${r.mine ? 'Oma' : LEVEL[r.lvl]}</span></div>${r.d ? `<p>${r.d}</p>` : ''}${blend(r)}${on ? `<p class="t">${g(a.flour)} jauhoja, ${r.type === 'rolls' ? (r.count || 12) + ' sämpylää' : r.count > 1 ? r.count + ' leipää' : '1 leipä'}${r.target ? `, nousutavoite ${r.target} %` : ''}</p>${lines(a)}${r.tip ? `<p class="note pre" style="margin:10px 0">${esc(r.tip)}</p>` : ''}` : ''}<div class="row">${btn('pickr', form.rid === r.id ? 'Valittu, avaa aikataulu' : 'Valitse', on ? 'm' : '', `data-v="${r.id}" aria-label="Valitse ${esc(r.n)}"`)}${btn('openr', on ? 'Piilota ainekset' : 'Näytä ainekset', 'l', `data-v="${r.id}" aria-expanded="${on}"`)}${r.mine && on ? btn('nredit', 'Muokkaa', 'l', `data-v="${r.id}"`) + btn('nrdrop', 'Poista', 'l', `data-v="${r.id}"`) : ''}</div></li>`; }).join('')}</ul><p class="s">Apin valmiit reseptit ovat lähtökohtia, eikä niitä ole koeleivottu. Jauhot imevät vettä eri tavalla, joten jätä vedestä ensin noin 20 g sivuun ja lisää se, jos taikina tuntuu kuivalta.</p></div>
<div><h2>Jauho-opas</h2><p>Vehnä kantaa rakenteen, muut jauhot tuovat makua. Osuudet ovat prosentteja kaikista jauhoista.</p><dl>${Object.values(FLOURS).filter(f => f.p).map(f => `<dt>${cap(f.n)}</dt><dd><b>Aloita ${f.from} %, enintään ${f.max} %.</b> ${f.p}</dd>`).join('')}</dl><p>Ruista, ohraa ja kauraa kannattaa käyttää yhteensä enintään 25 %, koska niiden sitko on heikko.</p></div></div></div>`;
}

/* ---------- Päiväkirja ---------- */
function rateForm(b) {
  const r = d.rate; return `<div class="stack" id="ratebox"><h2>Arvioi leipä ${pvm(b.t.out)}</h2><div><p class="t">Kokonaisuus</p><div class="stars">${chips('score', [1, 2, 3, 4, 5].map(v => [v, v]), v => r.score === v)}</div><p class="s">1 = meni pieleen, 5 = juuri tällainen</p></div><div><p class="t">Sisus</p>${chips('crumb', Object.entries(L.CRUMB), v => r.crumb === v)}</div><div><p class="t">Kuori</p>${chips('crust', Object.entries(L.CRUST), v => r.crust === v)}</div><div><p class="t">Muuta</p>${chips('extra', Object.entries(L.EXTRA), v => r.extra.includes(v))}</div>
<label>Kuva leivästä<input type="file" id="photo" accept="image/*" data-photo="${b.id}"></label>${b.photo ? `<img class="ph" data-ph="${b.id}" alt="Leipä ${pvm(b.t.out)}">` : ''}<label>Muistiinpanot<textarea id="note" data-note placeholder="Jauhot, mitä tekisit toisin">${esc(r.note)}</textarea></label>${err()}<div class="row">${btn('saverate', 'Tallenna arvio', 'm')}${btn('norate', 'Peru', 'l')}</div></div>`;
}
function vKirja() {
  const P = past(), rb = d.rate && recs[d.rate.id], last = P.find(b => b.ratedAt), A = last && L.advise(last), good = P.filter(b => b.crumb === 'good' && L.finalRise(b) != null).map(L.finalRise);
  const dg = d.sym.length ? L.diagnose(d.sym, last && d.sym.some(s => s === last.crumb || s === last.crust) ? last : null).list.slice(0, 4) : [];
  const box = good.length ? `<div><div class="big">${Math.min(...good) === Math.max(...good) ? good[0] : Math.min(...good) + '–' + Math.max(...good)} %</div><p>${good.length === 1 ? 'Tällä nousulla sisus on onnistunut.' : `Tällä nousulla sisus on onnistunut ${good.length} kertaa.`}</p></div>` : A ? `<div><div class="big">${A.g} %</div><p>Nousutavoite seuraavaan taikinaan.</p></div>` : '';
  return hero({ h: A ? esc(A.h) : 'Yksi muutos kerrallaan', p: A ? esc([A.why, A.p].filter(Boolean).join(' ')) : 'Kun arvioit ensimmäisen leivän, saat tähän ehdotuksen seuraavaan.' }, box)
    + `<div class="band"><div class="in two"><div>${rb ? rateForm(rb) : ''}<h2 ${rb ? 'style="margin-top:32px"' : ''}>Leivät</h2>${P.length ? `<ul>${P.map((b, i) => { const p = L.finalRise(b), c = b.core?.at(-1)?.c, ch = L.changes(b, P[i + 1]), pr = P[i + 1]; return `<li><div class="li"><b>${esc(b.recipe.name || L.kind(b).n)} ${pvm(b.t.out)}</b><span>${b.score ? `Arvosana ${b.score}/5${pr?.score ? (b.score > pr.score ? ', parani' : b.score < pr.score ? ', huononi' : ', ennallaan') : ''}` : 'Odottaa arviota'}</span></div>${b.photo ? `<img class="ph" data-ph="${b.id}" alt="Leipä ${pvm(b.t.out)}" hidden>` : ''}${p == null ? '' : `<div class="bar" role="img" aria-label="Nousu ${p} %, tavoite ${b.target} %"><i style="width:${clamp(p, 0, 120) / 1.2}%"></i><b style="left:${clamp(b.target, 0, 119) / 1.2}%"></b></div>`}<p class="s">${[p != null ? `Nousu ${p} % / ${b.target} %` : 'Nousua ei mitattu', b.t.mix && b.t.shape && 'nousu ' + dur((b.t.fridge || b.t.ball || b.t.shape) - b.t.mix), b.t.fridge && b.t.shape && 'jääkaapissa ' + dur(b.t.shape - b.t.fridge), fi(b.tempAvg ?? b.temp) + ' °C', `vettä ${fi(b.recipe.hyd)} %`, L.mixText(b.recipe), c != null && `sisälämpö ${fi(c)} °C`].filter(Boolean).map(esc).join(', ')}</p>${b.ratedAt ? `<p>Sisus: ${(L.CRUMB[b.crumb] || '–').toLowerCase()}. Kuori: ${(L.CRUST[b.crust] || '–').toLowerCase()}.</p>` : ''}${ch.length ? `<p><b>Muuttui edellisestä:</b> ${esc(ch.join(', '))}</p>` : ''}${b.note ? `<p>${esc(b.note)}</p>` : ''}<div class="row">${btn('rate', b.ratedAt ? 'Muokkaa' : 'Arvioi', 'l', `data-id="${b.id}"`)}${btn('dropbake', 'Poista', 'l', `data-id="${b.id}"`)}</div></li>`; }).join('')}</ul>` : '<p>Leivät ilmestyvät tähän, kun otat ensimmäisen uunista.</p>'}</div>
<div><h2>Mikä meni vikaan?</h2><p>Valitse kaikki, mikä sopii.</p>${chips('sym', [...Object.entries(L.CRUMB), ...Object.entries(L.CRUST), ...Object.entries(L.EXTRA)].filter(([k]) => k !== 'good').map(([k, v]) => [k, { hard: 'Kova kuori', soft: 'Pehmeä kuori', pale: 'Vaalea kuori' }[k] || v]), v => d.sym.includes(v))}${dg.length ? `<p class="note" style="margin-top:16px"><b>Muuta ensi kerralla tämä: ${esc(dg[0].h.charAt(0).toLowerCase() + dg[0].h.slice(1))}.</b> ${esc(dg[0].p)}</p><h3 style="margin-top:18px">Todennäköisimmät syyt</h3><dl>${dg.map(x => `<dt>${esc(x.cause)}</dt><dd>${esc(x.why || x.p)}</dd>`).join('')}</dl>` : ''}</div></div></div>`;
}

/* ---------- Asetukset ---------- */
function vAset() {
  const s = ha.status, on = s === 'on', my = 'https://my.home-assistant.io/redirect/';
  const T = { off: 'Yhdistä Home Assistantiin', connecting: 'Yhdistetään…', down: 'Home Assistant ei vastaa', auth: 'Kirjaudu uudelleen', on: live != null ? 'Keittiössä on' : 'Yhteys toimii' };
  return hero({ h: T[s], big: on && live != null ? fi(live) + ' °C' : '', p: on ? (set.list ? esc(alarmInfo) || 'Hälytykset ovat käytössä.' : 'Valitse vielä hälytyslista.') : s === 'off' ? 'Saat lämpötilan anturista, hälytykset puhelimeen ja merkinnät talteen HA:han.' : s === 'down' ? 'Yritän yhdistää uudelleen automaattisesti. Appi toimii sillä välin ilman yhteyttä.' : '' })
    + `<div class="band"><div class="in two"><div class="stack">${s === 'off' || s === 'auth' ? `<h2>Home Assistant</h2><label>HA:n ulkoinen osoite<input id="i-url" data-d="url" type="url" inputmode="url" autocomplete="url" placeholder="https://….ui.nabu.casa" value="${esc(d.url || ha.conf?.url)}"></label><p class="s">Nabu Casan osoite on HA:ssa kohdassa Asetukset, Home Assistant Cloud, Etäkäyttö. Osoite ja kirjautuminen tallentuvat vain tähän laitteeseen.</p>${err()}<div>${btn('login', 'Kirjaudu HA:han', 'm')}</div>`
      : `<h2>Home Assistant</h2><label>Lämpötila-anturi<select id="s-sensor" data-set="sensor" ${on ? '' : 'disabled'}><option value="">Ei anturia, syötän itse</option>${sensors.map(x => `<option value="${esc(x.id)}" ${set.sensor === x.id ? 'selected' : ''}>${esc(x.n)} (${esc(x.v)} °C)</option>`).join('')}</select></label><label>Hälytyslista<select id="s-list" data-set="list" ${on ? '' : 'disabled'}><option value="">Ei hälytyksiä</option>${lists.map(x => `<option value="${esc(x.id)}" ${set.list === x.id ? 'selected' : ''}>${esc(x.n)}</option>`).join('')}</select></label><div class="row">${btn('test', 'Lähetä testihälytys', 'm', on && set.list ? '' : 'disabled')}${btn('refresh', 'Päivitä listat', 'l', on ? '' : 'disabled')}</div>${d.msg && Date.now() < d.msgTo ? `<p class="note" role="status">${esc(d.msg)}</p>` : ''}${err()}<div>${btn('logout', 'Katkaise yhteys', 'l')}</div>`}
<label class="sw"><input type="checkbox" data-set="wake" id="s-wake" ${set.wake ? 'checked' : ''}>Pidä näyttö päällä leivonnan aikana</label>${set.wake ? `<p class="s" style="margin-top:-12px">${wakeInfo()}</p>` : ''}
<h2>Varmuuskopio</h2><p>Merkinnät tallentuvat tähän laitteeseen${on ? ' ja HA:han' : ''}. Kuvat ovat vain tässä laitteessa, joten lataa niistä joskus kopio.</p><div class="row">${btn('export', 'Lataa varmuuskopio')}<label class="b" for="import" style="position:relative">Palauta kopiosta<input type="file" id="import" accept="application/json,.json" style="position:absolute;inset:0;opacity:0;height:100%"></label></div></div>
<div><h2>Hälytykset puhelimeen</h2><p>HA lähettää hälytykset, joten ne tulevat myös, kun appi on kiinni. Käyttöönotto tehdään kerran:</p><ol><li><a href="${my}config_flow_start/?domain=local_todo" target="_blank" rel="noopener" style="color:inherit">Lisää paikallinen tehtävälista</a> ja anna nimeksi Hapanjuuri.</li><li><a href="${my}blueprint_import/?blueprint_url=${encodeURIComponent('https://github.com/Jiippari/hapanjuuri/blob/main/homeassistant/hapanjuuri_halytykset.yaml')}" target="_blank" rel="noopener" style="color:inherit">Tuo automaation pohja</a>, luo siitä automaatio ja valitse lista ja puhelin.</li><li>Paina täällä Päivitä listat, valitse lista ja lähetä testihälytys.</li></ol><p class="s">Hälytykset tulevat minuutin tarkkuudella. Muutokset välittyvät HA:han, kun appi on auki ja verkossa.</p></div></div></div>`;
}

/* ---------- Piirto ---------- */
const V = { nyt: vNyt, juuri: vJuuri, aikataulu: vAika, reseptit: vResep, ohje: vOhje, paivakirja: vKirja, asetukset: vAset };
const view = () => { const h = location.hash.slice(1); return h in V ? h : 'nyt'; };
let last = '';
function render(force) {
  const v = view(), a = document.activeElement;
  if (force !== true && a && app.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'file') return;
  const s = V[v](Date.now());
  if (s !== last) { const id = a?.id; app.innerHTML = last = s; if (id && app.querySelector('#' + CSS.escape(id))) app.querySelector('#' + CSS.escape(id)).focus(); }
  for (const x of document.querySelectorAll('nav a')) x.hash.slice(1) === (v === 'reseptit' || v === 'ohje' ? 'aikataulu' : v) ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current');
  for (const i of app.querySelectorAll('[data-ph]')) photoUrl(i.dataset.ph).then(u => { if (u) { if (i.src !== u) i.src = u; i.hidden = false; } else i.hidden = true; });
  wake();
}
const nav = h => { if (view() === h) render(true); else location.hash = h; scrollTo(0, 0); };

/* ---------- Toiminnot ---------- */
const bad = (v, a, b, m) => { d.err = v == null || v < a || v > b ? m : ''; if (d.err) render(true); return !!d.err; };
const mH = 'Anna korkeus senttimetreinä, esim. 6,5.';
const stamp = (k, x = {}) => { const b = active(); d.err = ''; d.h = d.h0 = d.core = ''; save({ ...b, ...x, t: { ...b.t, [k]: Date.now() } }); scrollTo(0, 0); };
const twice = (e, f) => { if (e.dataset.ok) return f(); const t = e.textContent; e.dataset.ok = 1; e.textContent = 'Paina uudelleen, niin poistan'; setTimeout(() => { if (e.isConnected && e.dataset.ok) { delete e.dataset.ok; e.textContent = t; } }, 4000); };
const peak = f => f?.h0 && f.checks.length ? Math.round(Math.max(...f.checks.map(c => c.h)) / f.h0 * 10) / 10 : null;
const newFeed = x => ({ id: newId(), kind: 'feed', fedAt: Date.now(), h0: null, temp: temp(), ratio: 1, checks: [], ...x });
const tog = (L, v) => L.includes(v) ? L.filter(x => x !== v) : [...L, v];
function begin(now, s, o, f) { const p = s.p; save({ id: newId(), kind: 'bake', created: now, readyAt: p.cut, recipe: recipe(), temp: o.temp, fixed: warm() != null, target: p.target, off: o.target - p.target, proof: s.proof, skipFeed: o.skipFeed && !f, ...(f && { feedId: f.id }), plan: { feed: f ? f.fedAt : p.feed, wet: p.wet, mix: p.mix, shape: p.shape, oven: p.oven }, h0: null, readings: [], core: [], t: { fold: [], ...(f && { feed: f.fedAt }) } }, true); form.ready = ''; form.starter = ''; LS.set('hj-form', form); }
const A = {
  async install() { const p = prompt; if (!p) { steps = !steps; return bar(); } prompt = null; await p.prompt(); if ((await p.userChoice).outcome !== 'accepted') { steps = true; bar(); } },
  hush() { $('#toast').hidden = true; },
  step(e) { const k = e.dataset.k, v = num(d[k]); d[k] = fi(Math.max(0, v == null ? +e.dataset.s : v + +e.dataset.by)); d.err = ''; $('#i-' + k).value = d[k]; },
  surf(e) { d.surf = +e.dataset.v; render(true); }, bub(e) { d.bub = +e.dataset.v; render(true); }, sign(e) { d.s[+e.dataset.v] = !d.s[+e.dataset.v]; render(true); },
  // Leivonta
  start() { const now = Date.now(), s = pick(now); if (!s.p.feasible || active()) return; begin(now, s, opts(), mode() === 'fed' ? fresh() : null); nav('nyt'); },
  // Taikina tehtiin ilman, että leivontaa oli aloitettu apissa
  mixed() {
    const b = active(), now = Date.now();
    if (b) { if (!['feed', 'starter'].includes(L.phase(b))) return nav('nyt'); if (L.phase(b) === 'feed') save({ ...b, skipFeed: true }, true); }
    else { const o = { ...opts(), skipFeed: true }, t = form.ready ? +new Date(form.ready) : NaN; let s = L.suggest(o, now, t > now ? t : undefined); if (!s.p.feasible) s = L.suggest(o, now); begin(now, s, o, fresh()); }
    A.wet(); nav('nyt');
  },
  earliest(e) { form.ready = local(+e.dataset.v); LS.set('hj-form', form); render(true); },
  feed() { const b = active(), f = newFeed({ ratio: b.recipe.ratio }); save(f, true); stamp('feed', { feedId: f.id }); },
  wet() { const b = active(), f = feedOf(b) || (curFeed() && !curFeed().usedAt && Date.now() - curFeed().fedAt < 24 * H ? curFeed() : null); if (f) save({ ...f, usedAt: Date.now() }, true); stamp('wet', { starterPeak: peak(f), usedFeed: f?.id ?? null }); },
  mix() { const b = active(); d.s = [false, false, false]; stamp('mix', live != null && !b.fixed ? { temp: live } : {}); },
  dh0() { const h = num(d.h0); if (bad(h, 1, 60, mH)) return; d.h0 = ''; save({ ...active(), h0: h }); render(true); },
  dcheck() { const h = num(d.h), b = active(); if (bad(h, .5, 90, mH)) return; d.h = ''; save({ ...b, readings: [...b.readings, { t: Date.now(), h, s: [...d.s] }] }); render(true); scrollTo({ top: 0, behavior: 'smooth' }); },
  nomeas() { d.err = ''; save({ ...active(), nom: true }); render(true); }, meas() { const { nom, ...b } = active(); save(b); render(true); },
  dundo() { const b = active(); save({ ...b, readings: b.readings.slice(0, -1) }); },
  goal(e) { const b = active(); save({ ...b, target: clamp(b.target + +e.dataset.by, 20, 120) }); },
  fold() { const b = active(); save({ ...b, t: { ...b.t, fold: [...b.t.fold, Date.now()] } }); },
  more(e) { const b = active(); save({ ...b, more: L.addMore(b, +e.dataset.by, Date.now()) }); render(true); }, nomore() { const { more, ...b } = active(); save(b); render(true); },
  fridge() { stamp('fridge'); }, ball() { stamp('ball'); }, shape() { stamp('shape'); }, oven() { stamp('oven'); }, out() { stamp('out'); }, cut() { stamp('cut'); },
  dcore() { const c = num(d.core), b = active(); if (bad(c, 20, 110, 'Anna lämpötila asteina, esim. 96.')) return; d.core = ''; save({ ...b, core: [...(b.core || []), { t: Date.now(), c }] }); render(true); scrollTo({ top: 0, behavior: 'smooth' }); },
  undo() {
    const b = structuredClone(active()), t = b.t; for (const k of ['cut', 'out', 'oven', 'shape', 'ball', 'fridge']) if (t[k]) { delete t[k]; return save(b); }
    if (t.fold.length) { t.fold.pop(); return save(b); }
    if (t.mix && t.wet) { delete t.mix; delete b.nom; b.h0 = null; b.readings = []; delete b.tempAvg; return save(b); }
    if (t.mix || t.wet) { delete t.mix; delete t.wet; delete b.nom; b.h0 = null; b.readings = []; delete b.tempAvg; const f = recs[b.usedFeed]; delete b.usedFeed; if (f && !f.del) { const { usedAt, ...r } = f; save(r, true); } return save(b); }
    if (t.feed) { delete t.feed; const f = b.feedId; delete b.feedId; save(b, true); if (f) drop(f); return; }
    nav('aikataulu');
  },
  dropbake(e) { twice(e, () => { if (d.rate?.id === e.dataset.id) d.rate = null; drop(e.dataset.id); }); },
  // Juuri
  newfeed() { const h = num(d.fh0), t = num(d.ftemp) ?? temp(), fixed = num(d.ftemp) != null; if ((d.fh0 && bad(h, .5, 40, mH)) || bad(t, 4, 38, 'Anna lämpötila väliltä 4–38 °C.')) return; d.err = ''; let at = Date.now(); if (d.ft.trim()) { const q = L.hhmm(d.ft); if (!q) { d.err = mT; return render(true); } const x = new Date(), [a, m] = q; x.setHours(+a, +m, 0, 0); at = x > at ? x - 24 * H : +x; } d.refeed = false; d.fh0 = d.ft = ''; const f = newFeed({ fedAt: at, h0: h, ratio: d.fratio, temp: t, fixed }), b = active(); if (b && L.phase(b) === 'starter' && !b.skipFeed) save({ ...b, feedId: f.id, t: { ...b.t, feed: at } }, true); save(f); render(true); means(); },
  refeed() { d.refeed = true; d.err = ''; render(true); scrollTo(0, 0); }, norefeed() { d.refeed = false; render(true); }, fratio(e) { d.fratio = +e.dataset.v; render(true); },
  jh0(e) { const h = num(d.h0); if (bad(h, .5, 40, mH)) return; d.h0 = ''; save({ ...recs[e.dataset.id], h0: h }); render(true); },
  jcheck(e) { const h = num(d.h), f = recs[e.dataset.id]; if (bad(h, .5, 60, mH)) return; d.h = ''; save({ ...f, checks: [...f.checks, { t: Date.now(), h, surf: d.surf, bub: d.bub }] }); render(true); scrollTo({ top: 0, behavior: 'smooth' }); },
  jundo(e) { const f = recs[e.dataset.id]; save({ ...f, checks: f.checks.slice(0, -1) }); },
  // Aikataulu
  type(e) { f1('type', e.dataset.v); },
  rf(e) { d.rf = e.dataset.v; render(true); }, openr(e) { d.ro = d.ro === e.dataset.v ? '' : e.dataset.v; render(true); },
  pickr(e) { const r = recOf(e.dataset.v); if (!r) return; if (form.rid !== r.id) { Object.assign(form, { rid: r.id, type: r.type, mix: structuredClone(r.mix), add: structuredClone(r.add), hyd: r.hyd, st: r.st, salt: r.salt, target: r.target || '', flour: r.flour || 500, ...(r.type === 'rolls' ? { pieces: r.count || 12 } : { loaves: r.count || 1 }) }); LS.set('hj-form', form); } nav('aikataulu'); },
  ot(e) { d.ot = e.dataset.v; render(true); },
  // Omat reseptit
  nrnew() { d.nr = blank(); d.err = ''; draft(); render(true); }, nrcancel() { d.nr = null; d.err = ''; draft(); render(true); },
  nrtype(e) { const r = d.nr, v = e.dataset.v; if (r.type !== v) { r.type = v; r.count = v === 'rolls' ? '12' : '1'; } draft(); render(true); },
  nradd(e) { const l = e.dataset.l; d.nr[l].push(l === 'mix' ? { k: Object.keys(FLOURS).find(k => !d.nr.mix.some(x => x.k === k)), p: '' } : { n: '', p: '' }); draft(); render(true); },
  nrdel(e) { d.nr[e.dataset.l].splice(+e.dataset.i, 1); draft(); render(true); },
  nredit(e) { const r = recs[e.dataset.v]; if (!r) return; d.nr = { ...blank(), ...structuredClone(r.grams), target: r.target || '', id: r.id }; d.err = ''; draft(); render(true); $('#ownbox').scrollIntoView(); },
  nrdrop(e) { twice(e, () => { drop(e.dataset.v); render(true); }); },
  nrsave() {
    const r = d.nr, z = v => num(v) ?? 0, G = { n: r.n.trim(), type: r.type, count: Math.round(z(r.count)), white: z(r.white), water: z(r.water), starter: z(r.starter), salt: z(r.salt), target: z(r.target), mix: r.mix.map(x => ({ k: x.k, p: z(x.p) })).filter(x => x.p > 0), add: r.add.map(x => ({ n: x.n.trim(), p: z(x.p) })).filter(x => x.p > 0 && x.n), note: r.note.trim() }, o = fromGrams(G);
    d.err = !G.n ? 'Anna reseptille nimi.' : G.count < 1 || G.count > 60 ? 'Tarkista kappalemäärä.' : !o || o.flour < 50 ? 'Anna jauhojen määrä grammoina.' : G.water <= 0 ? 'Anna veden määrä grammoina.' : G.starter <= 0 ? 'Anna juuren määrä grammoina.' : [G.white, G.salt].some(v => v < 0) || o.hyd > 150 || o.st > 150 || o.salt > 10 ? 'Jokin määrä näyttää väärältä. Tarkista vesi, juuri ja suola.' : G.target && (G.target < 20 || G.target > 120) ? 'Anna nousutavoite väliltä 20–120 % tai jätä se tyhjäksi.' : '';
    if (d.err) return render(true);
    const id = r.id || newId(); d.nr = null; draft(); d.ro = id; if (form.rid === id) { form.rid = ''; LS.set('hj-form', form); } const old = recs[id]; save({ id, kind: 'recipe', ...(old?.oven && { oven: old.oven }), ...o }); d.rf = 'all'; render(true); $('.rs').scrollIntoView({ block: 'start' });
  },
  mixadd() { const k = Object.keys(FLOURS).find(k => !form.mix.some(x => x.k === k)); f1('mix', [...form.mix, { k, p: 10 }]); },
  mixdel(e) { f1('mix', form.mix.filter((_, i) => i !== +e.dataset.i)); }, adddel(e) { f1('add', form.add.filter((_, i) => i !== +e.dataset.i)); },
  proof(e) { f1('fin', e.dataset.v); },
  bproof(e) { const b = active(), v = e.dataset.v; if (v === b.proof) return; const full = b.target + (b.off || 0), tg = L.inBowl(b.recipe.type, v) ? L.bowlTarget(full) : full; save({ ...b, proof: v, target: tg, off: full - tg }); render(true); }, skip(e) { f1('starter', e.dataset.v); }, ratio(e) { f1('ratio', +e.dataset.v); }, loaves(e) { f1('loaves', +e.dataset.v); },
  // Päiväkirja
  rate(e) { const b = recs[e.dataset.id] || active(); if (!b) return; d.err = ''; d.rate = { id: b.id, score: b.score || 0, crumb: b.crumb || '', crust: b.crust || '', extra: b.extra || [], note: b.note || '' }; nav('paivakirja'); setTimeout(() => $('#ratebox')?.scrollIntoView({ block: 'start' }), 60); },
  score(e) { d.rate.score = +e.dataset.v; render(true); }, crumb(e) { d.rate.crumb = e.dataset.v; render(true); }, crust(e) { d.rate.crust = e.dataset.v; render(true); }, extra(e) { d.rate.extra = tog(d.rate.extra, e.dataset.v); render(true); },
  saverate() { const r = d.rate, b = recs[r.id]; if (!r.score || !r.crumb || !r.crust) { d.err = 'Valitse arvosana, sisus ja kuori.'; return render(true); } d.err = ''; d.rate = null; const { id, ...x } = r; save({ ...b, ...x, note: r.note.trim(), ratedAt: b.ratedAt || Date.now() }); render(true); scrollTo(0, 0); },
  norate() { d.rate = null; d.err = ''; render(true); }, sym(e) { d.sym = tog(d.sym, e.dataset.v); render(true); },
  // Asetukset
  login() { try { ha.login(d.url || ha.conf?.url || ''); } catch { d.err = 'Anna osoite, joka alkaa https://.'; render(true); } },
  logout(e) { twice(e, () => { ha.logout(); sensors = []; lists = []; live = null; synced = ''; render(true); }); },
  refresh() { onReady(); },
  // HA tarkistaa listan aina täydellä minuutilla, joten ilmoitus tulee seuraavassa minuutin vaihteessa
  async test() {
    const say = t => { d.msg = t; d.msgTo = Date.now() + 3 * M; render(true); }, at = Math.ceil((Date.now() + 5e3) / M) * M;
    say('Lähetetään…');
    try { await ha.addAlarm(set.list, { k: 'testi', at, msg: 'Testihälytys: hälytykset toimivat' }); say(`Testihälytys on ajastettu. Se tulee puhelimeen ${klo(at)}.`); } catch (e) { say('Lähetys ei onnistunut: ' + e.message); }
  },
  async export() {
    const photos = {}; for (const b of bakes()) if (b.photo) { const x = await tx('readonly', s => s.get(b.id)).catch(() => null); if (x) photos[b.id] = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(x); }); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'hapanjuuri', recs, photos })], { type: 'application/json' })); a.download = 'hapanjuuri-' + local(Date.now()).slice(0, 10) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
  },
};
const draft = () => LS.set('hj-draft', d.nr);
function f1(k, v) { form[k] = v; LS.set('hj-form', form); render(true); }
// Vain tunnettu muoto hyväksytään kopiosta
const okRec = r => r && typeof r.id === 'string' && /^[a-z0-9]+$/.test(r.id) && typeof r.upd === 'number' && (r.del || (r.kind === 'feed' && typeof r.fedAt === 'number' && Array.isArray(r.checks)) || (r.kind === 'recipe' && typeof r.n === 'string' && Array.isArray(r.mix) && Array.isArray(r.add) && r.flour > 0 && r.grams && ['loaf', 'rolls'].includes(r.type)) || (r.kind === 'guide' && typeof r.n === 'string' && Array.isArray(r.steps) && r.steps.every(s => [s?.p, s?.n, s?.t].every(x => typeof x === 'string'))) || (r.kind === 'bake' && r.t && Array.isArray(r.t.fold) && r.recipe && Array.isArray(r.readings)));
const clean = o => Object.fromEntries(Object.entries(o || {}).filter(([i, r]) => okRec(r) && r.id === i));
async function restore(file) {
  try {
    const j = JSON.parse(await file.text()); if (j.app !== 'hapanjuuri') throw 0;
    recs = L.merge(recs, clean(j.recs)).recs; LS.set('hj-recs', recs);
    for (const [i, u] of Object.entries(j.photos || {})) if (recs[i] && !recs[i].del && /^data:image\/jpeg;base64,/.test(u)) await photoPut(i, new Blob([Uint8Array.from(atob(u.split(',')[1]), c => c.charCodeAt(0))], { type: 'image/jpeg' }));
    later(); render(true); toast('Tiedot on tuotu.');
  } catch { toast('Tiedosto ei ole tämän apin varmuuskopio.'); }
}

document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a]?.(b); });
document.addEventListener('input', e => { const x = e.target.dataset; if (x.d) d[x.d] = e.target.value; if (x.f) { form[x.f] = e.target.value; LS.set('hj-form', form); } if (x.m && form.mix[x.m]) { form.mix[x.m][x.mk] = e.target.value; LS.set('hj-form', form); } if (d.nr && x.n) { d.nr[x.n] = e.target.value; draft(); } if (d.nr && x.nl) { d.nr[x.nl][x.m2][x.mk] = e.target.value; draft(); } if (x.ad && form.add[x.ad]) { form.add[x.ad].p = e.target.value; LS.set('hj-form', form); } if ('note' in x && d.rate) d.rate.note = e.target.value; });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
document.addEventListener('change', async e => {
  const el = e.target, x = el.dataset;
  if (x.set) { set[x.set] = el.type === 'checkbox' ? el.checked : el.value; synced = ''; saveSet(); if (x.set === 'sensor') await watch().catch(() => {}); el.blur(); return render(true); }
  if (x.f || x.m || x.ad) return render(true);
  if (x.r) { const q = L.hhmm($('#f-rtime').value); if (!q) { toast(mT); $('#f-rtime').value = hd(readyAt(Date.now())); return; } form.ready = `${$('#f-rday').value}T${String(q[0]).padStart(2, '0')}:${String(q[1]).padStart(2, '0')}`; LS.set('hj-form', form); if (+new Date(form.ready) <= Date.now()) toast('Valitsemasi aika on jo mennyt, joten ehdotan seuraavaa sopivaa.'); return render(true); }
  if (x.t) { // Toteutuneen ajan korjaus: lähin mennyt hetki alkuperäisen ympärillä
    const b = structuredClone(active()), m = x.t.match(/^fold(\d)$/), old = m ? b.t.fold[m[1]] : b.t[x.t], q = L.hhmm(el.value); if (!q) { toast(mT); el.value = hd(old); return; } const [h, mi] = q;
    const n = new Date(old); n.setHours(+h, +mi, 0, 0); let t = +n; if (t - old > 12 * H) t -= 24 * H; if (old - t > 12 * H) t += 24 * H; if (t > Date.now()) t = Date.now();
    if (m) b.t.fold[m[1]] = t; else b.t[x.t] = t; el.blur(); if (x.t === 'feed' && feedOf(b)) save({ ...feedOf(b), fedAt: t }, true); save(b); return render(true);
  }
  if (x.photo && el.files[0]) { const id = x.photo; try { await photoPut(id, await shrink(el.files[0])); save({ ...recs[id], photo: true }); render(true); } catch { toast('Kuvaa ei saatu avattua.'); } return; }
  if (el.id === 'import' && el.files[0]) return restore(el.files[0]);
});
app.addEventListener('focusout', () => setTimeout(() => render(), 80));
addEventListener('hashchange', () => { d.err = d.ot = ''; d.h = d.h0 = ''; render(true); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { ring(); render(); wake(); ha.connect(); later(); means(); } });
setInterval(() => { ring(); render(); wake(); }, 15e3);
document.addEventListener('pointerup', () => wake()); // osa puhelimista sallii tämän vasta kosketuksesta
setInterval(means, 10 * M);
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const had = !!navigator.serviceWorker.controller; // uusi versio käyttöön heti, jos sivu on juuri avattu
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && performance.now() < 15e3) location.reload(); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
render(true); bar(); armed = wanted();
ha.finish().then(ok => { if (ok) render(true); }).catch(() => { d.err = 'Kirjautuminen ei onnistunut. Yritä uudelleen.'; render(true); }).finally(() => ha.connect());
