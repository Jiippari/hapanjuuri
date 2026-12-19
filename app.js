import * as L from './logic.js';
import { HA } from './ha.js';
import { FLOURS, RECIPES, LEVEL, byId, wgOf, mixNames, mixNotes, fromGrams, guide, CARE, hasSeeds } from './recipes.js';
const { H, M, fi, klo, dur, pvm, clamp } = L;
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = v => { v = String(v ?? '').trim().replace(',', '.'); return v === '' || isNaN(v) ? null : +v; };
const LS = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('Laitteen tallennustila on täynnä. Tee varmuuskopio asetuksista.'); } } };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- Tila ---------- */
let recs = LS.get('hj-recs', {});
const set = { sensor: '', list: '', every: 0, wake: true, ...LS.get('hj-set', {}) };
const form = { type: 'loaf', mix: null, add: [], rid: '', flour: 500, loaves: 1, hyd: 70, st: 20, salt: 2, pieces: 12, ratio: 1, fin: 'auto', starter: '', temp: '', warm: '', target: '', ready: '', pick: '', ...LS.get('hj-form', {}) };
form.starter = ''; form.ratio = form.ratio === 'own' ? 'own' : L.RATIOS.includes(+form.ratio) ? +form.ratio : +form.ratio > 3 ? 6 : 1;
// Juurisivun valinnat. mode: 'now' = ruokin nyt, 'to' = juuren pitää olla valmis tiettyyn aikaan. remind = ajastettu ruokintamuistutus
const jf = { mode: 'now', ratio: 2, to: '', need: '', temp: '', os: '', ow: '', of: '', remind: null, ...LS.get('hj-juuri', {}) }, saveJ = () => LS.set('hj-juuri', jf);
// Aiempi versio tallensi vain täysjyvän osuuden ja lajin
if (!Array.isArray(form.mix)) { const p = num(form.wg), n = String(form.wgn || ''); form.mix = p > 0 ? [{ k: /ohra/i.test(n) ? 'barley' : /kaura/i.test(n) ? 'oat' : /ruis/i.test(n) ? 'rye' : /spel/i.test(n) ? 'spelt' : /graham/i.test(n) ? 'graham' : 'wwheat', p }] : []; delete form.wg; delete form.wgn; }
if (!Array.isArray(form.add)) form.add = [];
const d = { h: '', h0: '', eh0: false, core: '', surf: 0, bub: 1, s: [false, false, false], ft: '', sym: [], rate: null, url: '', err: '', rf: 'all', ot: '', tab: 'vaihe', open: {}, vf: null, nr: LS.get('hj-draft', null) };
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
const space = () => L.starterPace(feeds());
// Ruokittu juuri, jota ei ole vielä käytetty ja jonka huippu on edessä tai juuri ohitettu
const fresh = () => { const f = curFeed(); return f && !f.usedAt && Date.now() < (f.ripe || L.feedEnd(f)) + 10 * H ? f : null; };
const temp = () => live ?? num(form.temp) ?? 21;
const goal0 = () => { const b = past().find(b => b.ratedAt && L.finalRise(b) != null && (b.recipe.type || 'loaf') === form.type && Math.abs((b.recipe.wg || 0) - wgOf(mixOf(form))) < 15); return b ? L.advise(b).g + (b.off || 0) : L.GOAL; };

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
const wanted = () => { const b = active(), now = Date.now(), A = L.alarms(b, feedOf(b) || curFeed(), now, pace(), +set.every, curFeed()), m = jf.remind; if (m && m.at > now + 20e3) A.push({ k: 'fplan', at: Math.round(m.at / M) * M, msg: L.ownFeed(m.mix) ? `Ruoki juuri: ${fi(m.mix[0])} g juurta, ${fi(m.mix[1])} g vettä ja ${fi(m.mix[2])} g jauhoja` : `Ruoki juuri suhteella 1 : ${m.ratio} : ${m.ratio}` }); return A.sort((x, y) => x.at - y.at); };
async function syncAlarms() {
  if (ha.status !== 'on' || !set.list) return;
  const w = wanted(), sig = set.list + JSON.stringify(w); if (sig === synced) return;
  const n = await ha.syncAlarms(set.list, w); synced = sig; alarmInfo = n ? L.alarmText(w) : 'Ei odottavia hälytyksiä.'; if (['asetukset', 'leivo', 'juuri'].includes(view())) render();
}
// Toteutunut keskilämpö anturista käynnissä oleville vaiheille
async function means() {
  if (ha.status !== 'on' || !set.sensor) return; const now = Date.now(), b = active(), f = feedOf(b) || curFeed();
  const one = async (r, from) => { if (now - from < 20 * M) return; const v = await ha.mean(set.sensor, from, now); if (v != null && Math.abs(v - (r.tempAvg ?? -99)) >= .2) save({ ...recs[r.id], tempAvg: v }); };
  try { if (b && !b.fixed && L.phase(b) === 'bulk') await one(b, b.t.mix); if (f && !f.fixed && !f.usedAt && !f.ripe && now - f.fedAt < 48 * H) await one(f, f.fedAt); } catch {}
}

/* ---------- Ilmoitus apin ollessa auki ---------- */
let seen = Date.now(), armed = [];
function ring() { const now = Date.now(), hit = armed.filter(a => a.at > seen && a.at <= now); seen = now; armed = wanted(); if (hit.length) { toast(hit.map(a => a.msg).join('. ')); navigator.vibrate?.([300, 150, 300]); } }
let doneT; // Lyhyt vahvistus tallennuksesta. Näkyy alareunassa, jotta se ei peitä ylhäällä olevaa hälytystä.
function done(t) { const e = $('#done'); e.textContent = '✓ ' + t; e.hidden = false; clearTimeout(doneT); doneT = setTimeout(() => { e.hidden = true; }, 3500); }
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
// Juuren kehitys: pinta nousee arvion mukaan ja korjaantuu mittauksista
function starterPic(f, now) {
  const { r, est } = L.starterLevel(f, now), h0 = f.h0 || 4, l = f.checks.at(-1), pr = Math.round((r - 1) * 20) * 5;
  return `<div class="jar">${jar(h0, h0 * r, [[2, 'Tuplana']], l?.surf === 2)}</div><p class="s hint">${f.ripe && est ? `Merkitsit juuren valmiiksi ${klo(f.ripe, now)}.` : est ? `Kuva on arvio: ${pr < 5 ? 'nousu on vasta alussa' : `juuri on noussut noin ${pr} %`}.${l ? ` Mitattu viimeksi ${klo(l.t, now)}.` : ' Mittaus tarkentaa sitä.'}` : `Mitattu ${klo(l.t, now)}: ${times(f, l)}.`}</p>`;
}
/* ---------- Rakennuspalat ---------- */
const btn = (a, t, c = '', x = '') => `<button class="${c}" data-a="${a}" ${x}>${t}</button>`;
const link = (h, t, c = 'b') => `<a class="${c}" href="#${h}">${t}</a>`;
const stepper = (k, label, by, start) => `<div><p class="t" id="l-${k}">${label}</p><div class="step">${btn('step', '−', '', `data-k="${k}" data-by="${-by}" data-s="${start}" aria-label="Vähennä"`)}<input id="i-${k}" data-d="${k}" inputmode="decimal" autocomplete="off" aria-labelledby="l-${k}" value="${esc(d[k])}" placeholder="–">${btn('step', '+', '', `data-k="${k}" data-by="${by}" data-s="${start}" aria-label="Lisää"`)}</div></div>`;
const chips = (a, opts, on, c = '') => `<div class="ch ${c}">${opts.map(([v, t]) => btn(a, t, '', `data-v="${v}" aria-pressed="${on(v)}"`)).join('')}</div>`;
// Valintarivi: otsikko ja selitys vasemmalla, tärkein tieto oikealla
const opt = (a, v, on, t, sub = '', right = '', dis = false) => `<button class="opt" data-a="${a}" data-v="${v}" aria-pressed="${on}" ${dis ? 'disabled' : ''}><i aria-hidden="true"></i><span><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</span>${right ? `<span class="r">${right}</span>` : ''}</button>`;
const card = (h, c, x = '') => `<section class="card ${x}">${h ? `<h2>${h}</h2>` : ''}${c}</section>`;
// Avattava osio. Tila on muistissa, koska sivu piirretään uudelleen 15 sekunnin välein.
const fold = (k, t, c, def = false) => { const on = d.open[k] ?? def; return `<section class="fold"><button data-a="fold1" data-k="${k}" data-v="${on ? '' : 1}" aria-expanded="${on}"><span>${t}</span></button>${on ? `<div class="fc">${c}</div>` : ''}</section>`; };
const field = (k, t, x = '') => `<label>${t}<input id="f-${k}" data-f="${k}" inputmode="decimal" autocomplete="off" value="${esc(tgt()[k])}" ${x}></label>`;
const err = () => d.err ? `<p class="note" role="alert">${esc(d.err)}</p>` : '';
const g = v => fi(v, v < 20 ? 1 : 0) + ' g';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const hd = t => { const x = new Date(t); return x.getHours() + '.' + String(x.getMinutes()).padStart(2, '0'); };
const local = t => { const x = new Date(t), p = v => String(v).padStart(2, '0'); return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`; };
const mT = 'Anna kellonaika numeroina, esim. 800 tai 8.00.', mH = 'Anna korkeus senttimetreinä, esim. 6,5.';
const gear = '<a class="gear" href="#asetukset" aria-label="Asetukset"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg></a>';
const page = (t, c, back) => `<header class="top"><div>${back ? `<a class="bk" href="#${back[0]}">‹ ${back[1]}</a>` : ''}<h1>${t}</h1></div>${back ? '' : gear}</header><div class="pg">${c}</div>`;
const day0 = t => new Date(t).setHours(12, 0, 0, 0);
const dayName = (t, now) => { const x = new Date(t), n = Math.round((day0(t) - day0(now)) / (24 * H)); return n === 0 ? 'Tänään' : n === 1 ? 'Huomenna' : ['Su', 'Ma', 'Ti', 'Ke', 'To', 'Pe', 'La'][x.getDay()] + ' ' + x.getDate() + '.' + (x.getMonth() + 1) + '.'; };
const at = (t, now) => `${dayName(t, now).toLowerCase()} klo ${hd(t)}`;
// Päivän ja kellonajan valinta. k kertoo, kumpaa aikaa muutetaan (ready = leipä valmis, to = juuri valmis)
const when = (k, t, now) => { const D = []; for (let i = 0; i < 8; i++) { const x = new Date(day0(now)); x.setDate(x.getDate() + i); D.push(+x); } if (t > D[7] + 12 * H) D.push(t); return `<div class="f"><label>Päivä<select id="w-${k}-d" data-w="${k}">${D.map(x => `<option value="${local(x).slice(0, 10)}" ${local(x).slice(0, 10) === local(t).slice(0, 10) ? 'selected' : ''}>${dayName(x, now)}</option>`).join('')}</select></label><label>Kellonaika<input id="w-${k}-t" data-w="${k}" inputmode="numeric" autocomplete="off" value="${hd(t)}"></label></div>`; };
const ul = L1 => `<ul class="bl">${L1.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
const ratio = r => `1 : ${r} : ${r}`;
// Ruokinnan suhde tekstinä: omilla mitoilla grammat, muuten 1 : n : n
const feedT = f => L.ownFeed(f.mix) ? f.mix.map(v => fi(v)).join(' + ') + ' g' : ratio(f.ratio);
// Omat mitat ovat yhteiset Juuri-sivulle ja leivonnan suunnitteluun
const ownMix = () => L.ownFeed([jf.os, jf.ow, jf.of].map(num));
const ownStart = m => { if (!ownMix()) [jf.os, jf.ow, jf.of] = m.map(v => fi(v)); saveJ(); };
const formRatio = () => form.ratio === 'own' ? (ownMix() ? L.ownRatio(ownMix()) : 1) : +form.ratio;
function ownBox(need) {
  const m = ownMix(), sum = m && m[0] + m[1] + m[2], f = (k, t) => `<label>${t}<input id="j-${k}" data-j="${k}" inputmode="decimal" autocomplete="off" value="${esc(jf[k])}"></label>`;
  return `<div class="f3">${f('os', 'Juurta, g')}${f('ow', 'Vettä, g')}${f('of', 'Jauhoja, g')}</div><div data-live="own">${m ? `<p class="s hint">Juurta tulee ${g(sum)}. ${sum < need ? `Se ei riitä valittuun reseptiin, johon tarvitaan ${g(need)}.` : `Reseptiin tarvitaan ${g(need)}, joten talteen jää ${g(sum - need)}.`}</p>${m[2] < m[0] ? '<p class="note gap">Jauhoja on vähemmän kuin juurta, joten ruoka loppuu nopeasti. Anna jauhoja vähintään saman verran kuin juurta on.</p>' : Math.abs(m[1] / m[2] - 1) > .25 ? `<p class="s hint">Vettä on selvästi ${m[1] > m[2] ? 'enemmän' : 'vähemmän'} kuin jauhoja, joten arvio on epätarkempi. Katso ${m[1] > m[2] ? 'kuplia, koska löysä juuri ei aina tuplaannu' : 'nousua, koska paksu juuri nousee hitaammin'}.</p>` : ''}` : '<p class="note gap">Anna kaikki kolme määrää grammoina, kukin enintään 5000 g.</p>'}</div>`;
}
// Arviot pyöristetään, jotta ne eivät näytä tarkemmilta kuin ovat
const r5 = t => Math.round(t / (5 * M)) * 5 * M, r10 = t => Math.round(t / (10 * M)) * 10 * M;
const half = h => dur(Math.round(h * 2) / 2 * H);
// Aikajana päiväotsikoin. rows: [{ t, n, x, c, edit }]
const tline = (rows, now) => { let day = ''; return `<ul class="tl">${rows.map(r => { const dn = dayName(r.t, now), h = dn !== day ? `<li class="day">${dn}</li>` : ''; day = dn; return `${h}<li class="${r.c || ''}">${r.edit ? `<input inputmode="numeric" autocomplete="off" data-t="${r.edit}" aria-label="${r.n}, toteutunut kellonaika" value="${hd(r.t)}">` : `<time>${hd(r.t)}</time>`}<span><b>${r.n}</b>${r.x ? `<small>${r.x}</small>` : ''}</span></li>`; }).join('')}</ul>`; };
const conn = () => ha.status === 'on' ? (set.list ? alarmInfo : 'Hälytyslistaa ei ole valittu asetuksissa.') : ha.status === 'off' ? 'Puhelinhälytykset saat käyttöön asetuksista.' : ha.status === 'auth' ? 'Kirjautuminen HA:han on vanhentunut. Kirjaudu uudelleen asetuksissa.' : 'HA ei vastaa juuri nyt. Aiemmin ajastetut hälytykset voivat olla vanhentuneita.';

/* ---------- Reseptin määrät ---------- */
// Reseptisivulla säädetään kopiota (d.vf), joka siirtyy leivontaan vasta napista
const tgt = () => view() === 'resepti' && d.vf ? d.vf : form;
const mixOf = F => { let left = 100; return F.mix.map(x => { const p = Math.min(left, clamp(num(x.p) || 0, 0, 100)); left -= p; return { k: x.k, p }; }).filter(x => x.p && FLOURS[x.k]); };
const recipe = (F = form) => { const m = mixOf(F), rx = recOf(F.rid); return { type: F.type, pieces: num(F.pieces) || 12, mix: m, add: F.add.map(x => ({ n: x.n, p: clamp(num(x.p) || 0, 0, 100) })).filter(x => x.p), wg: wgOf(m), wgn: mixNames(m), ...(rx && { rid: F.rid, name: rx.n, ...(rx.oven && { oven: rx.oven }) }), flour: num(F.flour) || 500, loaves: F.type === 'rolls' ? 1 : num(F.loaves) || 1, hyd: num(F.hyd) || 70, st: num(F.st) || 20, salt: num(F.salt) ?? 2, ratio: formRatio(), ...(form.ratio === 'own' && ownMix() && { feed: ownMix() }) }; };
const edited = (F, r) => { const x = recipe(F); return JSON.stringify([x.mix, x.add, x.hyd, x.st, x.salt]) !== JSON.stringify([r.mix, r.add, r.hyd, r.st, r.salt]); };
const fromRec = r => ({ rid: r.id, type: r.type, mix: structuredClone(r.mix), add: structuredClone(r.add), hyd: r.hyd, st: r.st, salt: r.salt, target: r.target || '', flour: r.flour || 500, pieces: r.type === 'rolls' ? r.count || 12 : 12, loaves: r.type === 'loaf' ? r.count || 1 : 1 });
if (!recOf(form.rid)) Object.assign(form, fromRec(byId('perus')));
// v22 muutti vain sämpylöiden määrää, ei aineksia. Korjataan kerran valmiiksi valittu resepti.
if (!form.fix23) { const r = fromRec(recOf(form.rid)), n = num(form.pieces); if (r.type === 'rolls' && n > 0 && n !== r.pieces && num(form.flour) === r.flour) form.flour = L.resize(r.flour, r.pieces, n).flour; form.fix23 = 1; LS.set('hj-form', form); }
const ingr = a => [['vehnäjauhoja', a.white], ...a.parts.map(x => [x.n, x.v]), ['vettä', a.water], ['juurta', a.starter], ['suolaa', a.salt], ...a.add.map(x => [x.n, x.v])].filter(x => x[1] > 0);
const lines = a => `<ul class="ing">${ingr(a).map(([n, v]) => `<li><span>${esc(cap(n))}</span><b>${g(v)}</b></li>`).join('')}</ul>`;
const yieldT = r => r.type === 'rolls' ? `${r.pieces || 12} sämpylää` : r.loaves > 1 ? `${r.loaves} leipää` : '1 leipä';
const stepsOf = (r, o) => guide(L.amounts(r), g, { rolls: r.type === 'rolls', pieces: r.pieces || 12, loaves: r.loaves || 1, oven: L.kind({ recipe: r }), ...o });

/* ---------- Leivonta: suunnittelu ---------- */
// Juuri: 'ready' = valmis nyt, 'fed' = ruokittu ja nousee, 'feed' = ruokitaan aikataulun mukaan
const mode = () => form.starter === 'ready' ? 'ready' : form.starter === 'feed' ? 'feed' : fresh() ? 'fed' : 'feed';
const base = now => mode() === 'fed' ? Math.max(now, L.judgeStarter(fresh(), now).end) : now;
const warm = () => { const t = num(form.warm); return t >= 10 && t <= 35 ? t : null; };
const opts = () => ({ type: form.type, temp: warm() ?? temp(), target: num(form.target) || goal0(), st: num(form.st) || 20, ratio: formRatio(), skipFeed: mode() !== 'feed', pace: pace(), space: space().k, oven: recOf(form.rid)?.oven });
// Kaksi valmista ehdotusta ja halutessa oma aika
function choices(now) {
  const o = opts(), b = base(now), two = ['room', 'cold'].map(proof => ({ id: proof, ...L.suggest({ ...o, proof }, b) })), best = two[0].c <= two[1].c ? 'room' : 'cold', t = form.ready ? +new Date(form.ready) : 0;
  const ownT = t > now ? t : two.find(x => x.id === best).t, own = form.pick === 'own' ? { id: 'own', ...L.suggest({ ...o, proof: form.fin }, b, ownT) } : null;
  return { two: two.sort((x, y) => x.t - y.t), pick: own || two.find(x => x.id === (form.pick || best)) };
}
const coldT = rolls => rolls ? 'Taikina yöksi jääkaappiin' : 'Leipä yöksi jääkaappiin';
function vSuun(now) {
  const r = recipe(), a = L.amounts(r), rolls = r.type === 'rolls', rx = recOf(form.rid), m = mode(), f = fresh(), C = choices(now), s = C.pick, p = s.p, o = opts(), j = f && L.judgeStarter(f, now), ok = L.kind({ recipe: r }), sp = space().k;
  const first = q => o.skipFeed ? `Taikina ${at(r5(q.wet), now)}` : `Juuren ruokinta ${at(r5(q.feed), now)}`, step = (n, t) => `<h2 class="q"><i>${n}</i>${t}</h2>`;
  const rows = [!o.skipFeed && ['Ruoki juuri', p.feed, `${g(a.feed[0])} juurta, ${g(a.feed[1])} vettä, ${g(a.feed[2])} jauhoja`], ['Sekoita taikina', p.wet, 'sitten tunnin lepo'], ['Lisää suola', p.mix, `taikina nousee ${dur(r10((p.fridge ?? p.ball ?? p.shape) - p.mix))}, alussa 3 taittelua`], p.fridge && ['Taikina jääkaappiin', p.fridge, dur(r10(p.shape - p.fridge))], p.ball && ['Esimuotoile', p.ball, 'puolen tunnin lepo'],
    [rolls ? `Muotoile ${r.pieces} sämpylää` : 'Muotoile leipä', p.shape, !rolls && s.proof === 'cold' ? 'puolen tunnin päästä jääkaappiin' : `kohoaa ${dur(r10(p.oven - p.shape))}`], ['Uuni päälle', p.pre, `${ok.rolls ? 225 : ok.hot} °C`], [rolls ? 'Sämpylät uuniin' : 'Leipä uuniin', p.oven, `${Math.round(ok.bake / M)} min`], ['Valmis syötäväksi', p.cut, 'jäähtynyt']].filter(Boolean).map(([n, t, x]) => ({ n, t: r5(t), x }));
  return page('Leivonta', card('', step(1, 'Mitä leivot?') + `<a class="rowl" href="#resepti-${form.rid}"><span><b>${esc(rx?.n || 'Oma taikina')}</b><small>${yieldT(r)}, ${g(a.flour)} jauhoja${rx && edited(form, rx) ? ', muokattu' : ''}</small></span></a>${link('reseptit', 'Vaihda resepti', 'lk')}`)
    + card('', step(2, 'Onko juuri valmis?') + `<div class="opts">${f ? opt('skip', 'fed', m === 'fed', j.ready ? 'Juuri on valmis' : 'Juuri on ruokittu', j.ready ? 'kuitattu valmiiksi' : `${feedT(f)}, ruokittu ${klo(f.fedAt, now)}`, j.ready ? '' : j.end > now ? `valmis noin ${klo(r10(j.end), now)}` : 'katso juurta') : ''}${f && j.ready ? '' : opt('skip', 'ready', m === 'ready', 'Valmis nyt', 'tuplaantunut ja kuplii')}${opt('skip', 'feed', m === 'feed', 'Ruokin sen ensin', 'aikataulu kertoo, milloin')}</div>${m === 'feed' ? `<p class="t gap">Ruokintasuhde ja nousuaika</p><div data-live="rat">${chips('ratio', [...L.RATIOS.map(x => [x, `${ratio(x)}<small>${half(L.starterH(o.temp, x, sp))}</small>`]), ['own', `Omat mitat<small>${ownMix() ? half(L.starterH(o.temp, L.ownRatio(ownMix()), sp)) : 'anna itse'}</small>`]], v => form.ratio === v, 'sm')}</div>${form.ratio === 'own' ? `<div class="gap">${ownBox(Math.round(a.starter))}${ownMix() ? '' : '<p class="s">Siihen asti aikataulu on laskettu suhteella 1 : 1 : 1.</p>'}</div>` : ''}` : ''}`)
    + card('', step(3, 'Milloin haluat syödä?') + `<div class="opts" data-live="when">${C.two.map(x => opt('pick', x.id, s.id === x.id, cap(at(x.t, now)), `${x.id === 'cold' ? coldT(rolls) : 'Kaikki huoneenlämmössä'}. ${first(x.p)}.${x.p.nights ? ' Osa vaiheista osuu yöhön.' : ''}`)).join('')}${opt('pick', 'own', s.id === 'own', 'Valitsen ajan itse')}</div>${s.id === 'own' ? `<div class="stack gap">${when('ready', s.t, now)}${chips('proof', [['auto', 'Appi valitsee tavan'], ['cold', 'Yö jääkaapissa'], ['room', 'Huoneenlämmössä']], v => form.fin === v)}${p.feasible ? '' : `<p class="note">Tähän ei enää ehdi. Aikaisin mahdollinen aika on ${at(p.earliest, now)}.</p><div>${btn('earliest', 'Käytä sitä', '', `data-v="${p.earliest}"`)}</div>`}</div>` : ''}`)
    + card('Aikataulu', `<div data-live="time">${tline(rows, now)}</div>${p.nights ? `<p class="note">Yöaikaan osuu: ${p.late.map(([n]) => n).join(', ')}.</p>` : ''}<p class="s">Arvio ${fi(o.temp)} asteen lämmössä${L.paceN(bakes()) ? ' oman taikinasi tahdilla' : ''}. Jos jokin vaihe venyy, loput siirtyvät.</p>`)
    + `<div class="acts">${btn('start', 'Aloita leivonta', 'm go', p.feasible ? '' : 'disabled')}${btn('mixed', 'Taikina on jo sekoitettu', 'l')}</div>`
    + fold('lampo', 'Lämpötila ja nousutavoite', `<div class="f">${live == null ? field('temp', 'Keittiön lämpö, °C', 'placeholder="21"') : `<label>Keittiön lämpö<input value="${fi(live)} °C" disabled></label>`}${field('warm', 'Lämpimämpi paikka, °C', 'placeholder="esim. 25"')}${field('target', 'Nousutavoite, %', `placeholder="${goal0()}"`)}</div><p class="s">Täytä lämpimämpi paikka, jos taikina nousee muualla kuin pöydällä, esimerkiksi uunissa valo päällä.</p>`));
}

/* ---------- Leivonta: yksi vaihe kerrallaan ---------- */
const PH = [['feed', 'Juuri'], ['starter', 'Sekoitus'], ['rest', 'Lepo ja suola'], ['bulk', 'Nousu'], ['shape', 'Muotoilu'], ['proof', 'Kohotus'], ['oven', 'Paisto'], ['cool', 'Jäähdytys']];
const SURF = ['Keskeltä hieman koholla. Juuri nousee vielä.', 'Suora reunasta reunaan. Juuri on huipussa tai lähellä sitä.', 'Keskellä on kuoppa. Huippu on ohi.'];
const BUB = ['Vain yksittäisiä pieniä kuplia, tiivistä kuin tahna.', 'Kuplia joka puolella, myös pohjalla. Vaahtomaista.'];
const SIGNS = [[0, 'Pinnalla kuplia'], [1, 'Hyllyy ravistettaessa'], [2, 'Reunat kaartuvat alas']];
// Ilman valmis-kuittausta: milloin tuplaantuminen viimeistään nähtiin, muuten korkeimman mittauksen hetki
const riseAt = f => { const k = fi(peak(f) ?? 1) + '-kertainen'; if (!f.h0 || !f.checks.length) return k; const d = f.checks.find(c => c.h >= 2 * f.h0), c = d || f.checks.reduce((a, c) => c.h > a.h ? c : a), t = dur(c.t - f.fedAt); return d ? `tuplana alle ${t}<small>${k}</small>` : `${k}<small>mitattu ${t} kohdalla</small>`; };
const times = (f, c) => `${fi(c.h)} cm, ${fi(c.h / f.h0)}-kertainen`;
// Otsikko kertoo tallennetun tiedon myös silloin, kun osio on kiinni
const starterT = f => 'Mittaa juuren nousu' + (f.h0 ? `<small>${f.checks.length ? `Viimeksi ${times(f, f.checks.at(-1))}` : `Lähtökorkeus ${fi(f.h0)} cm tallennettu`}</small>` : '');
function starterSaved(f) {
  const a = wanted().find(x => x.k === 'jcheck'), li = (t, x) => `<li><span>${cap(klo(t))}</span><b>${x}</b></li>`;
  return `<div class="saved"><p><b>✓ Lähtökorkeus ${fi(f.h0)} cm on tallennettu</b></p><p>Juuri on tuplaantunut, kun korkeus on ${fi(f.h0 * 2)} cm.${a ? ` Mittaa seuraavan kerran ${klo(a.at)}.${ha.status === 'on' && set.list ? ' Saat siitä muistutuksen.' : ''}` : ''}</p><ul class="ing">${li(f.fedAt, 'Ruokinta')}${f.h0At ? li(f.h0At, `${fi(f.h0)} cm, lähtökorkeus`) : ''}${f.checks.map(c => li(c.t, times(f, c))).join('')}</ul>${btn('jeh0', 'Korjaa lähtökorkeus', 'l', `data-id="${f.id}"`)}</div>`;
}
const starterForm = f => !f.h0 || d.eh0 ? `<div class="stack"><p class="s">Laita kuminauha pinnan kohdalle heti ruokinnan jälkeen. Mittaus tarkentaa arviota.</p>${stepper('h0', 'Korkeus heti ruokinnan jälkeen, cm', .5, 4)}${err()}<div class="row">${btn('jh0', 'Tallenna lähtökorkeus', 'm', `data-id="${f.id}"`)}${d.eh0 ? btn('jeh0', 'Peru', 'l', `data-id="${f.id}"`) : ''}</div></div>`
  : `<div class="stack">${starterSaved(f)}${stepper('h', 'Korkeus nyt, cm', .5, f.checks.at(-1)?.h ?? f.h0)}${f.h0 ? `<div><p class="t">Pinta</p>${chips('surf', [[0, 'Kupera'], [1, 'Tasainen'], [2, 'Painunut']], v => d.surf === v)}<p class="s hint">${SURF[d.surf]}</p></div><div><p class="t">Kuplat</p>${chips('bub', [[0, 'Vähän'], [1, 'Runsaasti']], v => d.bub === v)}<p class="s hint">${BUB[d.bub]}</p></div>` : ''}${err()}<div class="row">${btn('jcheck', 'Tallenna mittaus', 'm', `data-id="${f.id}"`)}${f.checks.length ? btn('jundo', 'Poista viimeisin mittaus', 'l', `data-id="${f.id}"`) : ''}</div></div>`;
function vTyo(b, now) {
  const f = feedOf(b), ph = L.phase(b), am = L.amounts(b.recipe), fw = L.forward(b, now, f, pace()), T = b.t, K = L.kind(b), rolls = !!K.rolls, one = rolls ? 'Sämpylät' : 'Leipä', n = PH.findIndex(x => x[0] === (ph === 'chill' || ph === 'bench' ? 'shape' : ph));
  const go = (a, t, strong = true) => btn(a, t, 'go ' + (strong ? 'm' : '')), tip = recOf(b.recipe.rid)?.tip, title = esc(b.recipe.name || K.n);
  // Ennen leivontaa tehtyä ruokintaa ei peruta, vaan silloin perutaan koko leivonta
  const back = T.wet || T.mix || T.feed >= b.created ? btn('undo', 'Peru edellinen vaihe', 'l') : btn('dropbake', 'Peru leivonta', 'l', `data-id="${b.id}"`);
  const tab = chips('tab', [['vaihe', 'Nyt'], ['aika', 'Aikataulu'], ['aines', 'Ainekset']], v => d.tab === v, 'seg');
  if (d.tab === 'aines') return page(title, tab + card('Taikinaan', `<p class="s">${yieldT(b.recipe)}</p>${lines(am)}`) + (tip ? card('Huomaa tässä reseptissä', `<p class="pre">${esc(tip)}</p>`) : ''));
  if (d.tab === 'aika') {
    const i = fw.list.findIndex(x => !x.done);
    return page(title, tab + card('', `<p>${Math.abs(fw.late) < 15 * M ? `Valmis ${at(fw.at.cut, now)}.` : `Valmis ${at(fw.at.cut, now)}, ${dur(Math.abs(fw.late))} suunniteltua ${fw.late > 0 ? 'myöhemmin' : 'aiemmin'}.`}</p>${tline(fw.list.map((x, k) => ({ t: x.t, n: x.n, c: x.done ? 'done' : k === i ? 'now' : '', edit: x.done && x.k })), now)}<p class="s">Voit korjata tehtyjen vaiheiden kellonaikoja.</p>`)
      + (['feed', 'starter', 'rest', 'bulk', 'bench'].includes(ph) || (ph === 'proof' && !rolls) ? card(rolls ? 'Kun taikina on noussut' : 'Muotoilun jälkeen', chips('bproof', [['room', rolls ? 'Muotoilen ja paistan heti' : 'Kohotus huoneenlämmössä'], ['cold', coldT(rolls)]], v => b.proof === v)) : '')
      + `<div class="acts">${btn('dropbake', 'Hylkää leivonta', 'l', `data-id="${b.id}"`)}</div><p class="s">${esc(conn())}</p>`);
  }
  let o, more = '', extra = '';
  if (ph === 'feed') {
    const wt = b.plan.feed - now > 5 * M; o = { h: wt ? 'Odota ruokinta-aikaa' : 'Ruoki juuri', big: wt ? klo(b.plan.feed, now) : '', p: `${g(am.feed[0])} juurta, ${g(am.feed[1])} vettä ja ${g(am.feed[2])} vehnäjauhoja.`, act: go('feed', 'Ruokin juuren', !wt) + btn('mixed', 'Taikina on jo sekoitettu', 'l') };
  } else if (ph === 'starter') {
    if (b.skipFeed || !f) { const wt = fw.at.wet - now > 5 * M; o = { h: wt ? 'Taikinan aika lähestyy' : 'Sekoita taikina', big: wt ? klo(fw.at.wet, now) : '', p: 'Juuren pitää olla kupliva ja vähintään tuplaantunut. Älä lisää vielä suolaa.', act: go('wet', 'Taikina on sekoitettu') }; }
    else { const j = L.judgeStarter(f, now); o = { ...j, big: j.big || (j.ready || j.check || j.stop ? '' : dur(j.end - now)), pic: starterPic(f, now), act: go('wet', 'Taikina on sekoitettu', j.ready || !!j.check) }; extra += fold('jm', starterT(f), starterForm(f)); }
  } else if (ph === 'rest') {
    const w = T.wet + L.AUTO - now; o = w > M ? { h: 'Taikina lepää', big: dur(w), p: `Lisää suola ${klo(T.wet + L.AUTO, now)}. Pidä taikina peitettynä.`, act: go('mix', 'Lisäsin suolan', false) } : { h: 'Lisää suola', p: 'Lepo on täynnä.', act: go('mix', 'Lisäsin suolan') };
  } else if (ph === 'bulk') {
    const j = L.judgeDough(b, now, pace()), pn = L.paceN(bakes()), k = T.fold.filter(Boolean).length, nf = L.folds(T, T.mix, j.end)[0], l = b.readings.at(-1), s = d.s.filter(Boolean).length, left = j.end - now, rdy = (b.h0 && l ? j.ready : left <= 0) || s >= 2, due = nf && now >= nf.at && !rdy;
    const next = x => L.bowl(b) ? go('fridge', 'Laitoin taikinan jääkaappiin', x) : rolls ? go('shape', 'Muotoilin sämpylät', x) : go('ball', 'Esimuotoilin taikinan', x);
    o = due ? { h: `Taittele taikina, ${k + 1}/${L.FOLDS.length}`, p: 'Nosta reunaa, kunnes se vastustaa, ja taita keskelle. Toista joka puolelta.' + (k === 0 && hasSeeds(am) ? ' Lisää samalla liotetut siemenet.' : ''), act: go('fold', 'Taittelin') }
      : s >= 2 ? { h: L.bowl(b) ? 'Valmis jääkaappiin' : 'Valmis muotoiltavaksi', p: 'Merkit ovat kohdallaan.', act: next(true) }
        : b.h0 && l ? { ...j, act: next(j.ready) }
          : left <= 0 ? { h: 'Katso, onko taikina valmis', p: 'Arvioitu aika on täynnä. Jatka, jos näet vähintään kaksi merkkiä alla. Muuten anna lisäaikaa.', act: next(true) }
            : { h: 'Taikina nousee', big: dur(left), p: `Valmis arviolta ${klo(j.end, now)}.${nf ? ` Seuraava taittelu ${klo(nf.at, now)}.` : ''}`, act: next(false) };
    more = card('Mitä merkkejä näet?', `${chips('sign', SIGNS, v => d.s[v])}<p class="s hint">Kaksi merkkiä riittää. Valmis taikina tuntuu ilmavalta ja pehmeältä.</p><p class="s hint">${pn ? `Aika on laskettu oman taikinasi tahdin mukaan (${pn} ${pn === 1 ? 'leivonta' : 'leivontaa'}).` : 'Appi oppii taikinasi nousuajan siitä, milloin siirryt seuraavaan vaiheeseen.'}</p>`);
    extra += fold('mit', 'Mittaa nousu', b.h0 ? `<div class="stack"><div class="jar">${jar(b.h0, l ? l.h : b.h0, [[1 + b.target / 100, `Tavoite ${b.target} %`]])}</div>${stepper('h', 'Korkeus nyt, cm', .5, l?.h ?? b.h0)}${err()}<div class="row">${btn('dcheck', 'Tallenna mittaus', 'm')}${l ? btn('dundo', 'Poista viimeisin', 'l') : ''}</div><div class="row"><span>Tavoite <b>${b.target} %</b></span>${btn('goal', '−5', '', 'data-by="-5" aria-label="Laske tavoitetta"')}${btn('goal', '+5', '', 'data-by="5" aria-label="Nosta tavoitetta"')}</div>${l ? `<ul class="ing">${b.readings.map(r => `<li><span>${cap(klo(r.t, now))}</span><b>${fi(r.h)} cm, ${Math.round(L.rise(b, r.h))} %</b></li>`).join('')}</ul>` : ''}</div>`
      : `<div class="stack"><p class="s">Mittaus toimii suorareunaisessa astiassa. Laakeassa astiassa seuraa mieluummin merkkejä.</p>${stepper('h0', 'Taikinan korkeus nousun alussa, cm', .5, 7)}${err()}<div>${btn('dh0', 'Tallenna korkeus', 'm')}</div></div>`);
  } else if (ph === 'chill') {
    const w = fw.at.shape - now; o = w > 2 * M ? { h: 'Taikina lepää jääkaapissa', big: dur(w), p: `Muotoile sämpylät ${klo(fw.at.shape, now)}. Taikina odottaa hyvin 8–16 tuntia.`, act: go('shape', 'Muotoilin sämpylät', false) } : { h: 'Muotoile sämpylät', p: `Jaa kylmä taikina ${b.recipe.pieces || 12} palaan.`, act: go('shape', 'Muotoilin sämpylät') };
  } else if (ph === 'bench') {
    const w = T.ball + L.BENCH - now; o = w > M ? { h: 'Pallo lepää', big: dur(w), p: `Muotoile leipä ${klo(T.ball + L.BENCH, now)}. Jauhota sillä aikaa kori.`, act: go('shape', 'Muotoilin leivän', false) } : { h: 'Muotoile leipä', p: 'Lepo on täynnä.', act: go('shape', 'Muotoilin leivän') };
  } else if (ph === 'proof') {
    const ov = fw.at.oven, test = ov - now < 2 * M, heat = now >= ov - L.PRE, cold = !rolls && b.proof === 'cold', toCold = cold ? T.shape + L.ROOM : 0, act = go('oven', rolls ? 'Sämpylät menivät uuniin' : 'Leipä meni uuniin', heat);
    o = now < toCold ? { h: 'Leipä virkoaa pöydällä', big: dur(toCold - now), p: `Laita se jääkaappiin ${klo(toCold, now)}. Uuniin ${klo(ov, now)}.`, act }
      : test ? cold ? { h: 'Leipä on valmis uuniin', p: 'Paista se suoraan jääkaapista, kun uuni ja pata ovat kuumia.', act } : { h: 'Tee painallustesti', p: `Jos kuoppa palautuu hitaasti, ${rolls ? 'sämpylät ovat valmiita' : 'leipä on valmis'} uuniin.`, act }
        : heat ? { h: 'Laita uuni kuumenemaan', big: (rolls ? 225 : K.hot) + ' °C', p: `${L.EMPTY} ${rolls ? 'Jätä tyhjä pelti alatasolle.' : 'Laita pata uuniin.'} ${one} uuniin ${klo(ov, now)}.`, act }
          : { h: cold ? 'Leipä nousee jääkaapissa' : rolls ? 'Sämpylät kohoavat' : 'Leipä kohoaa', big: dur(ov - now), p: `Uuni päälle ${klo(ov - L.PRE, now)}, ${one.toLowerCase()} uuniin ${klo(ov, now)}.`, act };
    if (!cold) extra += fold('pt', 'Painallustesti', '<p>Paina jauhotetulla sormella noin sentin kuoppa.</p><dl><dt>Kuoppa katoaa heti</dt><dd>Odota vielä puoli tuntia.</dd><dt>Palautuu hitaasti, pieni painauma jää</dt><dd>Valmis uuniin.</dd><dt>Kuoppa ei palaudu</dt><dd>Nousu on pitkällä tai taikina on vielä kylmä. Jos se on jo huoneenlämpöinen, paista heti.</dd></dl>', test);
  } else if (ph === 'oven') {
    const m = (now - T.oven) / M, c = b.core?.at(-1)?.c;
    o = c != null ? (c < 90 ? { h: 'Vielä raaka sisältä', p: `Keskellä on ${fi(c)} °C. Mittaa uudelleen noin ${rolls ? 4 : 10} minuutin päästä.` } : c < 96 ? { h: 'Melkein kypsä', p: `Keskellä on ${fi(c)} °C. Mittaa uudelleen noin ${rolls ? 2 : 5} minuutin päästä.` } : { h: 'Kypsä, ota uunista', p: `Keskellä on ${fi(c)} °C.` })
      : rolls ? (m < 13 ? { h: 'Sämpylät paistuvat', p: `Mittaa sisälämpötila ${klo(T.oven + K.core, now)}.` } : { h: 'Mittaa sisälämpötila', p: 'Tavoite on 96 °C sämpylän keskellä.' })
        : m < K.lid / M ? { h: 'Paistuu kannen alla', p: K.drop ? `Laske lämpö heti ${K.low} asteeseen. Ota kansi pois ${klo(T.oven + K.lid, now)}.` : `Ota kansi pois ${klo(T.oven + K.lid, now)} ja laske lämpö ${K.low} asteeseen.` } : m < K.core / M - 2 ? { h: `Kansi pois, ${K.low} °C`, p: `Mittaa sisälämpötila ${klo(T.oven + K.core, now)}.` } : { h: 'Mittaa sisälämpötila', p: 'Tavoite on 96–98 °C paksuimmassa kohdassa.' };
    o = { ...o, big: dur(now - T.oven), act: go('out', rolls ? 'Otin sämpylät uunista' : 'Otin leivän uunista', m >= K.core / M - 2 || c >= 96) };
    more = card('', `<div class="stack">${stepper('core', 'Sisälämpötila, °C', 1, c ?? 93)}${err()}<div>${btn('dcore', 'Tarkista kypsyys')}</div></div>`);
  } else {
    const left = T.out + K.cool - now, ate = rolls ? 'Maistoin sämpylää' : 'Leikkasin leivän';
    o = T.cut ? { h: 'Miltä maistui?', p: 'Arvio auttaa seuraavaa leivontaa.', act: go('rate', rolls ? 'Arvioi sämpylät' : 'Arvioi leipä') } : left > 0 ? { h: rolls ? 'Anna jäähtyä' : 'Älä leikkaa vielä', big: dur(left), p: `Valmista ${klo(T.out + K.cool, now)}.`, act: go('cut', ate, false) } : { h: rolls ? 'Nyt saa maistaa' : 'Nyt saa leikata', p: `Jäähtynyt ${dur(now - T.out)}.`, act: go('cut', ate) };
  }
  const S = stepsOf(b.recipe, { target: b.target, proof: b.proof }).filter(x => x.p === ph), mm = b.more?.f === ph && b.more.at > now ? b.more.at : 0;
  return page(title, tab + `<section class="card now"><div class="prog" aria-hidden="true">${PH.map((_, i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div><p class="ph1">Vaihe ${n + 1}/${PH.length}: ${PH[n][1]}</p><h2>${o.h}</h2>${o.big ? `<div class="big">${o.big}</div>` : ''}${o.pic || ''}<p>${o.p || ''}</p>${o.act}</section>`
    + (b.learn === 'ask' ? card('Oliko taikina jo noussut valmiiksi?', `<p>Se siirtyi eteenpäin arviota aiemmin. Vastauksesta appi tietää, voiko se oppia tästä nousuajasta.</p><div class="row">${btn('riseok', 'Oli valmis')}${btn('riseno', 'Siirsin sen kesken')}</div>`) : '')
    + more + (ph === 'starter' ? card('Taikinaan', lines(am)) : '') + (S.length ? card('Näin teet', S.map(x => `${S.length > 1 ? `<h3>${x.n}</h3>` : ''}${ul(x.t)}`).join('')) : '')
    + (tip && n < 6 ? fold('tip', 'Huomaa tässä reseptissä', `<p class="pre">${esc(tip)}</p>`, true) : '')
    + (ph === 'bulk' || ph === 'proof' ? fold('lisa', mm ? `Muistutus ${klo(mm, now)}` : 'Anna lisäaikaa', `<p>${mm ? `Muistutus tulee <b>${klo(mm, now)}</b>. Napit lisäävät siihen aikaa.` : 'Saat muistutuksen, kun aika on täynnä.'}</p><div class="row">${[15, 30, 60].map(x => btn('more', (mm ? '+' : '') + x + ' min', '', `data-by="${x}"`)).join('')}${mm ? btn('nomore', 'Poista muistutus', 'l') : ''}</div>`, !!mm) : '')
    + extra + `<div class="acts">${back}</div><p class="s">${esc(conn())}</p>`);
}
const vLeivo = now => { const b = active(); return b ? vTyo(b, now) : vSuun(now); };

/* ---------- Juuri ---------- */
const jtemp = () => { const t = num(jf.temp); return t >= 4 && t <= 38 ? t : temp(); };
const jneed = () => { const n = num(jf.need), b = active(); return n >= 5 && n <= 3000 ? n : Math.round(L.amounts(b && ['feed', 'starter'].includes(L.phase(b)) ? b.recipe : recipe()).starter); };
// Oletus: seuraava sopiva leivontahetki
const jto = now => { const t = jf.to ? +new Date(jf.to) : 0; if (t > now) return t; const x = new Date(now); x.setMinutes(0, 0, 0); if (x.getHours() < 9) x.setHours(17); else { x.setDate(x.getDate() + 1); x.setHours(9); } return +x; };
const jfed = now => { const q = d.ft.trim() && L.hhmm(d.ft); if (!q) return now; const x = new Date(now); x.setHours(q[0], q[1], 0, 0); return x > now ? x - 24 * H : +x; };
const jtable = now => L.ratioTable({ temp: jtemp(), pc: space().k, now, own: ownMix() && L.ownRatio(ownMix()), ...(jf.mode === 'to' ? { to: jto(now) } : { at: jfed(now) }) });
function feedPlan(now) {
  const to = jf.mode === 'to', tab = jtable(now), isOwn = jf.ratio === 'own', mine = tab.find(x => x.own), sel = isOwn ? mine : tab.find(x => !x.own && x.r === +jf.ratio) || tab[0], need = jneed(), mix = isOwn ? null : L.feedMix(need, sel.r), early = to && sel?.feed > now + 10 * M, rm = jf.remind && jf.remind.at > now ? jf.remind : null, sp = space();
  return `${chips('jmode', [['now', 'Ruokin nyt'], ['to', 'Juuri valmiiksi klo…']], v => jf.mode === v, 'seg')}
${to ? `<p class="t gap">Milloin haluat sekoittaa taikinan?</p>${when('to', jto(now), now)}` : ''}<p class="opth gap"><span>Suhde<small>juuri : vesi : jauhot</small></span><span>${to ? 'Ruoki juuri' : 'Leivontavalmis'}</span></p>
<div class="opts" data-live="opts">${tab.filter(x => !x.own).map(x => opt('jratio', x.r, x === sel, ratio(x.r) + (x.best ? ' <em>sopii hyvin</em>' : ''), x.ok ? `nousee noin ${half(x.h)}${x.late ? (to ? ', ruokinta yöllä' : ', valmis yöllä') : ''}` : 'tähän ei enää ehdi', x.ok ? cap(klo(r10(to ? x.feed : x.end), now)) : '–', !x.ok)).join('')}${opt('jratio', 'own', isOwn, 'Omat mitat', !mine ? 'anna grammat itse' : !mine.ok ? 'tähän ei enää ehdi' : `nousee noin ${half(mine.h)}${mine.late ? (to ? ', ruokinta yöllä' : ', valmis yöllä') : ''}`, mine ? mine.ok ? cap(klo(r10(to ? mine.feed : mine.end), now)) : '–' : '')}</div>
${isOwn ? `<div class="mixb">${ownBox(need)}</div>` : ''}<div data-live="act">${!sel ? '' : sel.ok ? `${isOwn ? `<p class="s">Todennäköisesti valmis ${klo(r10(sel.from), now)} – ${klo(r10(sel.till), now)}.</p>` : `<div class="mixb"><p class="t">Sekoita suhteella ${ratio(sel.r)}</p><div class="gr"><div><b>${g(mix[0])}</b>juurta</div><div><b>${g(mix[1])}</b>vettä</div><div><b>${g(mix[2])}</b>jauhoja</div></div><p class="s">Tästä riittää ${g(need)} taikinaan, ja loput jää talteen. Todennäköisesti valmis ${klo(r10(sel.from), now)} – ${klo(r10(sel.till), now)}.</p></div>`}${err()}${early ? btn('jremind', `Muistuta ${klo(r10(sel.feed), now)}`, 'm go', `data-at="${r10(sel.feed)}"`) + btn('jfeed', 'Ruokin jo nyt', 'l') : btn('jfeed', 'Ruokin juuren', 'm go')}` : '<p class="note">Valitse suhde, joka ehtii, tai siirrä aikaa myöhemmäksi.</p>'}</div>
${rm ? `<p class="note gap">Ruokintamuistutus on asetettu: ${klo(rm.at, now)}, ${feedT(rm)}.</p>${btn('jnoremind', 'Poista muistutus', 'l')}<p class="s">${esc(conn())}</p>` : ''}
<hr><div class="f"><label>Juurta taikinaan, g<input id="j-need" data-j="need" inputmode="decimal" autocomplete="off" value="${esc(jf.need)}" placeholder="${jneed()}"></label><label>Juuren lämpö, °C<input id="j-temp" data-j="temp" inputmode="decimal" autocomplete="off" value="${esc(jf.temp)}" placeholder="${fi(temp())}"></label>${to ? '' : `<label>Ruokittu klo<input id="i-ft" data-d="ft" data-re="1" inputmode="numeric" autocomplete="off" placeholder="nyt" value="${esc(d.ft)}"></label>`}</div><p class="s hint">Tyhjänä määrä tulee valitusta reseptistä ja lämpö ${live == null ? 'leivonnan asetuksista' : 'keittiön anturista'}. ${sp.n ? `Aika on laskettu oman juuresi tahdin mukaan (${sp.n} ${sp.n === 1 ? 'ruokinta' : 'ruokintaa'}).` : 'Arvio tarkentuu, kun kuittaat juuren valmiiksi.'}</p>`;
}
function vJuuri(now) {
  const f = curFeed(), on = fresh(), j = on && L.judgeStarter(f, now), old = feeds().filter(x => x.ripe || x.checks.length).slice(0, 8);
  let state;
  if (on) {
    const e = j.end, wait = !j.ready && !j.check && !j.stop;
    state = `<section class="card now"><p class="ph1">Ruokittu ${klo(f.fedAt, now)}, ${feedT(f)}, ${fi(f.tempAvg ?? f.temp)} °C</p><h2>${wait ? 'Leivontavalmis noin' : j.h}</h2>${wait ? `<div class="big">${klo(r10(e), now)}</div>` : ''}${starterPic(f, now)}<p>${wait ? `${dur(Math.max(M, r5(e - now)))} jäljellä. Arvio voi heittää tunnin tai pari.` : j.p}</p>${j.ready ? link('leivo', 'Siirry leivontaan', 'b m go') : f.ripe ? '' : btn('ripe', 'Juuri on nyt valmis', 'go ' + (j.check ? 'm' : ''), `data-id="${f.id}"`)}${j.ready || f.ripe ? '' : '<p class="s hint">Paina, kun juuri on tuplaantunut ja täynnä kuplia. Appi oppii siitä juuresi tahdin.</p>'}${!j.ready && !active() ? link('leivo', 'Suunnittele leivonta tämän mukaan', 'lk') : ''}</section>`;
  } else state = f ? card('', `<h2>Juuri lepää</h2><p>Ruokittu viimeksi ${klo(f.fedAt, now)}, ${dur(Math.round((now - f.fedAt) / H) * H)} sitten.${f.usedAt ? ' Siitä on tehty taikina.' : ''}${+set.every ? ` Seuraava ruokinta ${klo(f.fedAt + set.every * H, now)}.` : ''}</p>`) : '';
  return page('Juuri', state + (on ? fold('mj', starterT(f), starterForm(f)) + fold('jp', 'Ruoki uudelleen', feedPlan(now)) + `<div class="acts">${btn('fdrop', 'Poista tämä ruokinta', 'l', `data-id="${f.id}"`)}</div>` : card('Ruokinta', feedPlan(now)))
    + '<h2 class="sec">Juuren hoito</h2>' + CARE.map(([k, t, c]) => fold('c-' + k, t, Array.isArray(c) ? ul(c) : `<dl>${Object.entries(c).map(([x, y]) => `<dt>${x}</dt><dd>${y}</dd>`).join('')}</dl>`)).join('')
    + fold('jm1', 'Muistutus säännöllisestä ruokinnasta', `<label>Muistuta ruokinnasta<select id="s-every" data-set="every">${[[0, 'Ei muistutusta'], [12, '12 tunnin välein'], [24, 'Joka päivä'], [72, '3 päivän välein'], [168, 'Kerran viikossa (jääkaappi)']].map(([v, t]) => `<option value="${v}" ${+set.every === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`)
    + (old.length ? fold('jh', 'Aiemmat ruokinnat', `<ul class="ing">${old.map(x => `<li><span>${pvm(x.fedAt)}, ${feedT(x)}<small>${fi(x.tempAvg ?? x.temp)} °C</small></span><b>${x.ripe ? 'valmis ' + dur(x.ripe - x.fedAt) : riseAt(x)}</b></li>`).join('')}</ul>`) : ''));
}

/* ---------- Reseptit ---------- */
const blendT = r => r.mix.length ? 'vehnä, ' + r.mix.map(x => `${FLOURS[x.k]?.n || 'muu jauho'} ${fi(x.p, 0)} %`).join(', ') : 'vehnä';
function vResep() {
  const show = r => d.rf === 'all' || r.type === d.rf, rows = (L1, mine) => `<div class="list">${L1.map(r => `<a class="rowl" href="#resepti-${r.id}"><span><b>${esc(r.n)}</b><small>${r.type === 'rolls' ? 'Sämpylät' : 'Leipä'}${mine ? '' : ', ' + LEVEL[r.lvl].toLowerCase()}. ${esc(cap(blendT(r)))}</small></span>${form.rid === r.id ? '<em>valittu</em>' : ''}</a>`).join('')}</div>`;
  const a = own().filter(show), b = RECIPES.filter(show);
  return page('Reseptit', chips('rf', [['all', 'Kaikki'], ['loaf', 'Leivät'], ['rolls', 'Sämpylät']], v => d.rf === v, 'seg') + (a.length ? `<h2 class="sec">Omat reseptit</h2>${rows(a, true)}` : '') + `<div class="acts">${btn('nrnew', 'Lisää oma resepti')}</div><h2 class="sec">Apin reseptit</h2>${rows(b)}<h2 class="sec">Ohjeet</h2><div class="list"><a class="rowl" href="#ohje"><span><b>Perusohje</b><small>Työvaiheet, samat kaikissa resepteissä</small></span></a><a class="rowl" href="#jauhot"><span><b>Jauho-opas</b><small>Paljonko mitäkin jauhoa voi käyttää</small></span></a></div>`);
}
const BR = ['reseptit', 'Reseptit'];
function vResepti() {
  const id = location.hash.slice(9), r = recOf(id), mine = recs[id]?.kind === 'recipe'; if (!r) return page('Reseptiä ei löydy', '<p>Se on ehkä poistettu.</p>', BR);
  if (d.vf?.rid !== id) d.vf = form.rid === id ? structuredClone({ ...fromRec(r), ...Object.fromEntries(Object.keys(fromRec(r)).map(k => [k, form[k]])) }) : fromRec(r);
  const F = d.vf, q = recipe(F), a = L.amounts(q), rolls = r.type === 'rolls', notes = mixNotes(q.mix), k = rolls ? 'pieces' : 'loaves', K = L.kind({ recipe: q });
  const cnt = `<div class="cnt">${btn('cnt', '−', '', `data-k="${k}" data-by="-1" aria-label="Vähennä"`)}<b>${yieldT(q)}</b>${btn('cnt', '+', '', `data-k="${k}" data-by="1" aria-label="Lisää"`)}</div>`;
  return page(esc(r.n), (r.d ? `<p>${esc(r.d)}</p>` : '') + card('Ainekset', `${cnt}${lines(a)}<p class="s hint">${g(a.total / (rolls ? q.pieces : q.loaves))} taikinaa ${rolls ? 'sämpylää' : 'leipää'} kohti.${edited(F, r) ? ' Olet muokannut määriä.' : ''}</p>`)
    + `<div class="acts">${active() ? '<p class="note">Edellinen leivonta on vielä kesken. Voit valita uuden reseptin, kun olet arvioinut sen.</p>' : btn('use', 'Leivo tämä', 'm go')}</div>` + (r.tip ? card('Huomaa tässä reseptissä', `<p class="pre">${esc(r.tip)}</p>`) : '') + card('Paisto', `<p>${rolls ? '225 °C, 15–18 minuuttia.' : `Padassa ${K.hot} °C. ${K.drop ? `Laske lämpö heti ${K.low} asteeseen ja ota kansi pois ${K.lid / M} minuutin kohdalla.` : `Ota kansi pois ${K.lid / M} minuutin kohdalla ja laske lämpö ${K.low} asteeseen.`} Yhteensä noin ${K.bake / M} minuuttia.`}</p>${link('ohje', 'Katso kaikki työvaiheet', 'lk')}`)
    + fold('saada', 'Säädä taikinaa', `<div class="stack"><div class="f">${field('flour', rolls ? 'Jauhoja yhteensä, g' : 'Jauhoja leipää kohti, g')}${field('hyd', 'Vettä, %')}${field('st', 'Juurta, %')}${field('salt', 'Suolaa, %')}${field('target', 'Nousutavoite, %', 'placeholder="30"')}</div><p class="s">Prosentit lasketaan jauhojen painosta.</p>
<div><p class="t">Muut jauhot, %</p>${F.mix.map((x, i) => `<div class="mr"><select id="m-k${i}" data-m="${i}" data-mk="k" aria-label="Jauho ${i + 1}">${Object.entries(FLOURS).map(([k, v]) => `<option value="${k}" ${k === x.k ? 'selected' : ''}>${cap(v.n)}</option>`).join('')}</select><input id="m-p${i}" data-m="${i}" data-mk="p" inputmode="decimal" autocomplete="off" aria-label="Osuus prosentteina" value="${esc(x.p)}">${btn('mixdel', '×', '', `data-i="${i}" aria-label="Poista jauho"`)}</div>`).join('')}<p class="s">Loput ${fi(100 - q.mix.reduce((s, x) => s + x.p, 0))} % on vehnäjauhoa.</p>${notes.map(x => `<p class="note">${esc(x)}</p>`).join('')}${F.mix.length < 4 ? btn('mixadd', 'Lisää jauho') : ''}</div>
${F.add.length ? `<div><p class="t">Lisät, %</p>${F.add.map((x, i) => `<div class="mr"><label for="a-p${i}">${esc(cap(x.n))}</label><input id="a-p${i}" data-ad="${i}" inputmode="decimal" autocomplete="off" value="${esc(x.p)}">${btn('adddel', '×', '', `data-i="${i}" aria-label="Poista ${esc(x.n)}"`)}</div>`).join('')}</div>` : ''}<div>${btn('vreset', 'Palauta reseptin määrät', 'l')}</div></div>`)
    + (mine ? `<div class="acts">${btn('nredit', 'Muokkaa reseptiä', '', `data-v="${id}"`)}${btn('nrdrop', 'Poista resepti', 'l', `data-v="${id}"`)}</div>` : '<p class="s">Apin valmiit reseptit ovat lähtökohtia, eikä niitä ole koeleivottu. Jätä vedestä ensin noin 20 g sivuun ja lisää se, jos taikina tuntuu kuivalta.</p>'), BR);
}
function vOhje() {
  const b = active(), cur = b ? b.recipe : recipe(), ty = d.ot || cur.type, same = ty === cur.type, r = same ? cur : recipe(fromRec(byId(ty === 'rolls' ? 'vehnasampyla' : 'perus')));
  return page('Perusohje', `<p>Työvaiheet ovat samat kaikissa resepteissä. Leivonnan aikana näet aina vain sen vaiheen, joka on menossa.</p>${chips('ot', [['loaf', 'Leipä'], ['rolls', 'Sämpylät']], v => ty === v, 'seg')}<p class="s">Määrät: ${esc(r.name || 'valittu taikina')}, ${g(r.flour * r.loaves)} jauhoja.</p>${stepsOf(r, { target: same && b ? b.target : same ? num(form.target) || goal0() : L.GOAL }).map(x => card(`${x.i}. ${x.n}`, ul(x.t))).join('')}`, BR);
}
const vJauhot = () => page('Jauho-opas', `<p>Vehnä kantaa rakenteen, muut jauhot tuovat makua. Osuudet ovat prosentteja kaikista jauhoista.</p>${card('', `<dl>${Object.values(FLOURS).filter(f => f.p).map(f => `<dt>${cap(f.n)}</dt><dd><b>Aloita ${f.from} %, enintään ${f.max} %.</b> ${f.p}</dd>`).join('')}</dl>`)}<p>Ruista, ohraa ja kauraa kannattaa käyttää yhteensä enintään 25 %, koska niiden sitko on heikko.</p>`, BR);
const blank = () => ({ id: '', n: '', type: 'loaf', count: '1', white: '', mix: [], water: '', starter: '', salt: '', target: '', add: [], note: '' });
function vOma() {
  const r = d.nr || (d.nr = blank()), rolls = r.type === 'rolls', f = (k, t, x = 'inputmode="decimal"') => `<label>${t}<input id="n-${k}" data-n="${k}" ${x} autocomplete="off" value="${esc(r[k])}"></label>`, row = (l, i, a) => `<div class="mr">${a}<input id="n-${l}p${i}" data-nl="${l}" data-m2="${i}" data-mk="p" inputmode="decimal" autocomplete="off" aria-label="Määrä grammoina" placeholder="g" value="${esc(r[l][i].p)}">${btn('nrdel', '×', '', `data-l="${l}" data-i="${i}" aria-label="Poista rivi"`)}</div>`;
  return page(r.id ? 'Muokkaa reseptiä' : 'Oma resepti', card('', `<div class="stack">${f('n', 'Nimi', 'maxlength="60"')}${chips('nrtype', [['loaf', 'Leipä'], ['rolls', 'Sämpylät']], v => r.type === v, 'seg')}<p class="s">Kirjoita koko taikinan määrät grammoina.</p><div class="f">${f('count', rolls ? 'Sämpylöitä, kpl' : 'Leipiä, kpl')}${f('white', 'Vehnäjauhoja, g')}${f('water', 'Vettä, g')}${f('starter', 'Juurta, g')}${f('salt', 'Suolaa, g')}${f('target', 'Nousutavoite, %', 'inputmode="decimal" placeholder="30"')}</div>
<div><p class="t">Muut jauhot, g</p>${r.mix.map((x, i) => row('mix', i, `<select id="n-mk${i}" data-nl="mix" data-m2="${i}" data-mk="k" aria-label="Jauho ${i + 1}">${Object.entries(FLOURS).map(([k, v]) => `<option value="${k}" ${k === x.k ? 'selected' : ''}>${cap(v.n)}</option>`).join('')}</select>`)).join('')}${r.mix.length < 4 ? btn('nradd', 'Lisää jauho', '', 'data-l="mix"') : ''}</div>
<div><p class="t">Muut ainekset, g</p>${r.add.map((x, i) => row('add', i, `<input id="n-an${i}" data-nl="add" data-m2="${i}" data-mk="n" maxlength="40" autocomplete="off" aria-label="Aines ${i + 1}" placeholder="esim. hunajaa" style="text-align:left" value="${esc(x.n)}">`)).join('')}${r.add.length < 8 ? btn('nradd', 'Lisää aines', '', 'data-l="add"') : ''}</div>
<label>Huomautukset<textarea id="n-note" data-n="note" maxlength="3000" rows="5" placeholder="Esim. kirjan sivunumero ja se, mikä poikkeaa perusohjeesta">${esc(r.note)}</textarea></label>${err()}<div class="row">${btn('nrsave', 'Tallenna resepti', 'm')}${btn('nrcancel', 'Peru', 'l')}</div></div>`), BR);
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

/* ---------- Päiväkirja ---------- */
function rateForm(b) {
  const r = d.rate; return card('', `<div class="stack"><div><p class="t">Kokonaisuus</p>${chips('score', [1, 2, 3, 4, 5].map(v => [v, v]), v => r.score === v, 'seg')}<p class="s hint">1 = meni pieleen, 5 = juuri tällainen</p></div><div><p class="t">Sisus</p>${chips('crumb', Object.entries(L.CRUMB), v => r.crumb === v)}</div><div><p class="t">Kuori</p>${chips('crust', Object.entries(L.CRUST), v => r.crust === v)}</div><div><p class="t">Muuta</p>${chips('extra', Object.entries(L.EXTRA), v => r.extra.includes(v))}</div>
<label>Kuva<input type="file" id="photo" accept="image/*" data-photo="${b.id}"></label>${b.photo ? `<img class="ph" data-ph="${b.id}" alt="${esc(b.recipe.name || 'Leipä')} ${pvm(b.t.out)}">` : ''}<label>Muistiinpanot<textarea id="note" data-note placeholder="Mitä tekisit toisin?">${esc(r.note)}</textarea></label>${err()}<div class="row">${btn('saverate', 'Tallenna arvio', 'm')}${btn('norate', 'Peru', 'l')}</div></div>`);
}
function entry(b, pr) {
  const p = L.finalRise(b), c = b.core?.at(-1)?.c, ch = L.changes(b, pr), T = b.t, D = [['Nousu', p != null ? `${p} %, tavoite ${b.target} %` : 'ei mitattu'], ['Nousuaika', L.bulkRun(b) && dur(L.bulkRun(b))], ['Jääkaapissa', T.fridge && T.shape && dur(T.shape - T.fridge)], ['Lämpötila', fi(b.tempAvg ?? b.temp) + ' °C'], ['Vettä', fi(b.recipe.hyd) + ' %'], ['Muut jauhot', L.mixText(b.recipe)], ['Sisälämpö', c != null && fi(c) + ' °C']].filter(x => x[1]);
  return `<section class="card"><div class="eh"><div><h2>${esc(b.recipe.name || L.kind(b).n)}</h2><p class="s">${pvm(T.out)}</p></div>${b.score ? `<b class="sc" aria-label="Arvosana ${b.score}/5">${b.score}/5</b>` : ''}</div>${b.photo ? `<img class="ph" data-ph="${b.id}" alt="${esc(b.recipe.name || 'Leipä')} ${pvm(T.out)}" hidden>` : ''}${b.ratedAt ? `<p>Sisus: ${(L.CRUMB[b.crumb] || '–').toLowerCase()}. Kuori: ${(L.CRUST[b.crust] || '–').toLowerCase()}.</p>` : btn('rate', 'Arvioi', 'm', `data-id="${b.id}"`)}${b.note ? `<p class="pre">${esc(b.note)}</p>` : ''}${fold('e-' + b.id, 'Tiedot', `<ul class="ing">${D.map(([n, v]) => `<li><span>${n}</span><b>${esc(v)}</b></li>`).join('')}</ul>${ch.length ? `<p class="hint"><b>Muuttui edellisestä:</b> ${esc(ch.join(', '))}</p>` : ''}<div class="row">${b.ratedAt ? btn('rate', 'Muokkaa arviota', 'l', `data-id="${b.id}"`) : ''}${btn('dropbake', 'Poista', 'l', `data-id="${b.id}"`)}</div>`)}</section>`;
}
function vKirja() {
  const P = past(), rb = d.rate && recs[d.rate.id]; if (rb) return page('Arvioi leivonta', `<p>${esc(rb.recipe.name || L.kind(rb).n)}, ${pvm(rb.t.out)}</p>${rateForm(rb)}`);
  const last = P.find(b => b.ratedAt), A = last && L.advise(last), dg = d.sym.length ? L.diagnose(d.sym, last && d.sym.some(s => s === last.crumb || s === last.crust) ? last : null).list.slice(0, 4) : [];
  return page('Päiväkirja', (A ? `<section class="card now"><p class="ph1">Seuraavaan leivontaan</p><h2>${esc(A.h)}</h2><p>${esc([A.why, A.p].filter(Boolean).join(' '))}</p></section>` : '')
    + (P.length ? P.map((b, i) => entry(b, P[i + 1])).join('') : card('', '<p>Leivonnat ilmestyvät tähän, kun otat ensimmäisen uunista. Arvion perusteella saat ehdotuksen seuraavaan kertaan.</p>'))
    + fold('vika', 'Mikä meni vikaan?', `<p>Valitse kaikki, mikä sopii.</p>${chips('sym', [...Object.entries(L.CRUMB), ...Object.entries(L.CRUST), ...Object.entries(L.EXTRA)].filter(([k]) => k !== 'good').map(([k, v]) => [k, { hard: 'Kova kuori', soft: 'Pehmeä kuori', pale: 'Vaalea kuori' }[k] || v]), v => d.sym.includes(v))}${dg.length ? `<p class="note gap"><b>Muuta ensi kerralla tämä: ${esc(dg[0].h.charAt(0).toLowerCase() + dg[0].h.slice(1))}.</b> ${esc(dg[0].p)}</p><p class="t gap">Todennäköisimmät syyt</p><dl>${dg.map(x => `<dt>${esc(x.cause)}</dt><dd>${esc(x.why || x.p)}</dd>`).join('')}</dl>` : ''}`));
}

/* ---------- Asetukset ---------- */
function vAset() {
  const s = ha.status, on = s === 'on', my = 'https://my.home-assistant.io/redirect/';
  const T = { off: 'Ei yhdistetty', connecting: 'Yhdistetään…', down: 'HA ei vastaa, yritän uudelleen automaattisesti', auth: 'Kirjaudu uudelleen', on: 'Yhteys toimii' + (live != null ? `, keittiössä ${fi(live)} °C` : '') };
  return page('Asetukset', card('Home Assistant', `<p>${T[s]}.${on ? ' ' + (set.list ? esc(alarmInfo) : 'Valitse vielä hälytyslista.') : ''}</p>` + (s === 'off' || s === 'auth' ? `<div class="stack"><p class="s">Yhteydellä saat lämpötilan anturista, hälytykset puhelimeen ja merkinnät talteen.</p><label>HA:n ulkoinen osoite<input id="i-url" data-d="url" type="url" inputmode="url" autocomplete="url" placeholder="https://….ui.nabu.casa" value="${esc(d.url || ha.conf?.url)}"></label><p class="s">Nabu Casan osoite on HA:ssa kohdassa Asetukset, Home Assistant Cloud, Etäkäyttö. Osoite ja kirjautuminen tallentuvat vain tähän laitteeseen.</p>${err()}<div>${btn('login', 'Kirjaudu HA:han', 'm')}</div></div>`
    : `<div class="stack"><label>Lämpötila-anturi<select id="s-sensor" data-set="sensor" ${on ? '' : 'disabled'}><option value="">Ei anturia, syötän itse</option>${sensors.map(x => `<option value="${esc(x.id)}" ${set.sensor === x.id ? 'selected' : ''}>${esc(x.n)} (${esc(x.v)} °C)</option>`).join('')}</select></label><label>Hälytyslista<select id="s-list" data-set="list" ${on ? '' : 'disabled'}><option value="">Ei hälytyksiä</option>${lists.map(x => `<option value="${esc(x.id)}" ${set.list === x.id ? 'selected' : ''}>${esc(x.n)}</option>`).join('')}</select></label><div class="row">${btn('test', 'Lähetä testihälytys', '', on && set.list ? '' : 'disabled')}${btn('refresh', 'Päivitä listat', 'l', on ? '' : 'disabled')}</div>${d.msg && Date.now() < d.msgTo ? `<p class="note" role="status">${esc(d.msg)}</p>` : ''}${err()}<div>${btn('logout', 'Katkaise yhteys', 'l')}</div></div>`))
    + card('Näyttö', `<label class="sw"><input type="checkbox" data-set="wake" id="s-wake" ${set.wake ? 'checked' : ''}>Pidä näyttö päällä leivonnan aikana</label>${set.wake ? `<p class="s">${wakeInfo()}</p>` : ''}`)
    + card('Varmuuskopio', `<p>Merkinnät tallentuvat tähän laitteeseen${on ? ' ja HA:han' : ''}. Kuvat ovat vain tässä laitteessa, joten lataa niistä joskus kopio.</p><div class="row">${btn('export', 'Lataa varmuuskopio')}<label class="b" for="import" style="position:relative">Palauta kopiosta<input type="file" id="import" accept="application/json,.json" style="position:absolute;inset:0;opacity:0;height:100%"></label></div>`)
    + fold('hao', 'Näin saat hälytykset puhelimeen', `<p>HA lähettää hälytykset, joten ne tulevat myös, kun appi on kiinni. Käyttöönotto tehdään kerran:</p><ol><li><a href="${my}config_flow_start/?domain=local_todo" target="_blank" rel="noopener">Lisää paikallinen tehtävälista</a> ja anna nimeksi Hapanjuuri.</li><li><a href="${my}blueprint_import/?blueprint_url=${encodeURIComponent('https://github.com/Jiippari/hapanjuuri/blob/main/homeassistant/hapanjuuri_halytykset.yaml')}" target="_blank" rel="noopener">Tuo automaation pohja</a>, luo siitä automaatio ja valitse lista ja puhelin.</li><li>Paina täällä Päivitä listat, valitse lista ja lähetä testihälytys.</li></ol><p class="s">Hälytykset tulevat minuutin tarkkuudella. Muutokset välittyvät HA:han, kun appi on auki ja verkossa.</p>`), ['leivo', 'Takaisin']);
}

/* ---------- Piirto ---------- */
const V = { leivo: vLeivo, juuri: vJuuri, reseptit: vResep, resepti: vResepti, oma: vOma, ohje: vOhje, jauhot: vJauhot, paivakirja: vKirja, asetukset: vAset };
const view = () => { const h = location.hash.slice(1).split('-')[0]; return h in V ? h : 'leivo'; };
let last = '';
function render(force) {
  const v = view(), a = document.activeElement;
  if (force !== true && a && app.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'file') return;
  const s = V[v](Date.now());
  if (s !== last) { const id = a?.id, sel = id && a.tagName === 'INPUT' && a.type === 'text' ? [a.selectionStart, a.selectionEnd] : null; app.innerHTML = last = s; const e = id && app.querySelector('#' + CSS.escape(id)); if (e) { e.focus({ preventScroll: true }); if (sel) e.setSelectionRange(...sel); } }
  for (const x of document.querySelectorAll('nav a')) x.hash.slice(1) === (['resepti', 'oma', 'ohje', 'jauhot'].includes(v) ? 'reseptit' : v) ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current');
  for (const i of app.querySelectorAll('[data-ph]')) photoUrl(i.dataset.ph).then(u => { if (u) { if (i.src !== u) i.src = u; i.hidden = false; } else i.hidden = true; });
  wake();
}
// Kirjoittamisen aikana päivitetään vain tulokset, jotta kenttä ja näppäimistö pysyvät paikoillaan
let liveT; const liveUp = () => { clearTimeout(liveT); liveT = setTimeout(() => { const t = document.createElement('template'); t.innerHTML = V[view()](Date.now()); for (const x of app.querySelectorAll('[data-live]')) { const n = t.content.querySelector(`[data-live="${x.dataset.live}"]`); if (n && n.innerHTML !== x.innerHTML) x.innerHTML = n.innerHTML; } last = ''; }, 250); };
const nav = h => { if (location.hash === '#' + h || (h === 'leivo' && view() === h)) render(true); else location.hash = h; scrollTo(0, 0); };

/* ---------- Toiminnot ---------- */
const bad = (v, a, b, m) => { d.err = v == null || v < a || v > b ? m : ''; if (d.err) render(true); return !!d.err; };
const stamp = (k, x = {}) => { const b = active(); d.err = ''; d.h = d.h0 = d.core = ''; d.tab = 'vaihe'; save({ ...b, ...x, t: { ...b.t, [k]: Date.now() } }); scrollTo(0, 0); };
const twice = (e, f) => { if (e.dataset.ok) return f(); const t = e.textContent; e.dataset.ok = 1; e.textContent = 'Paina uudelleen, niin poistan'; setTimeout(() => { if (e.isConnected && e.dataset.ok) { delete e.dataset.ok; e.textContent = t; } }, 4000); };
const peak = f => f?.h0 && f.checks.length ? Math.round(Math.max(...f.checks.map(c => c.h)) / f.h0 * 10) / 10 : null;
const newFeed = x => ({ id: newId(), kind: 'feed', fedAt: Date.now(), h0: null, temp: temp(), ratio: 1, checks: [], pace: space().k, ...x });
const tog = (L, v) => L.includes(v) ? L.filter(x => x !== v) : [...L, v];
const saveF = () => LS.set('hj-form', form), saveT = () => { if (tgt() === form) saveF(); };
const f1 = (k, v) => { form[k] = v; saveF(); render(true); }, t1 = (k, v) => { tgt()[k] = v; saveT(); render(true); };
const draft = () => LS.set('hj-draft', d.nr);
function begin(now, s, o, f) { const p = s.p; save({ id: newId(), kind: 'bake', created: now, readyAt: p.cut, recipe: recipe(), temp: o.temp, space: o.space, fixed: warm() != null, target: p.target, off: o.target - p.target, proof: s.proof, skipFeed: o.skipFeed && !f, ...(f && { feedId: f.id }), plan: { feed: f ? f.fedAt : p.feed && r5(p.feed), wet: r5(p.wet), mix: r5(p.mix), shape: r5(p.shape), oven: r5(p.oven) }, h0: null, readings: [], core: [], t: { fold: [], ...(f && { feed: f.fedAt }) } }, true); form.ready = form.starter = form.pick = ''; saveF(); d.tab = 'vaihe'; }
// Paras suhde valitaan valmiiksi, kun juurelle annetaan tavoiteaika
const jbest = () => { const T = jtable(Date.now()), b = T.find(x => x.best) || T.find(x => x.ok); if (jf.mode === 'to' && b && jf.ratio !== 'own') jf.ratio = b.r; saveJ(); };
// Valittu ruokinta tallennettavaksi: suhde lukuna ja omilla mitoilla myös grammat
const jpick = () => { const m = jf.ratio === 'own' && ownMix(); return m ? { ratio: L.ownRatio(m), mix: m } : { ratio: +jf.ratio || 1 }; };
// Nousun päättyminen opettaa apille taikinan tahdin
const risen = k => { const a = active(), was = L.bulkRun(a), lf = was ? a.learn : L.learnFlag(a, Date.now(), pace(), d.s.filter(Boolean).length); stamp(k, { learn: lf || undefined }); const b = active(), run = b && L.bulkRun(b); if (!was && run) done(`Nousuaika ${dur(run)} tallennettu`); };
const A = {
  async install() { const p = prompt; if (!p) { steps = !steps; return bar(); } prompt = null; await p.prompt(); if ((await p.userChoice).outcome !== 'accepted') { steps = true; bar(); } },
  hush() { $('#toast').hidden = true; },
  fold1(e) { d.open[e.dataset.k] = !!e.dataset.v; render(true); },
  tab(e) { d.tab = e.dataset.v; d.err = ''; render(true); scrollTo(0, 0); },
  step(e) { const k = e.dataset.k, v = num(d[k]); d[k] = fi(Math.max(0, v == null ? +e.dataset.s : v + +e.dataset.by)); d.err = ''; $('#i-' + k).value = d[k]; },
  surf(e) { d.surf = +e.dataset.v; render(true); }, bub(e) { d.bub = +e.dataset.v; render(true); }, sign(e) { d.s[+e.dataset.v] = !d.s[+e.dataset.v]; render(true); },
  // Suunnittelu
  skip(e) { f1('starter', e.dataset.v); }, ratio(e) { const v = e.dataset.v; if (v === 'own') ownStart(L.amounts(recipe()).feed); f1('ratio', v === 'own' ? v : +v); }, pick(e) { f1('pick', e.dataset.v); }, proof(e) { f1('fin', e.dataset.v); },
  earliest(e) { f1('ready', local(+e.dataset.v)); },
  start() { const now = Date.now(), s = choices(now).pick; if (!s.p.feasible || active()) return; begin(now, s, opts(), mode() === 'fed' ? fresh() : null); nav('leivo'); },
  // Taikina tehtiin ilman, että leivontaa oli aloitettu apissa
  mixed() {
    const b = active(), now = Date.now();
    if (b) { if (!['feed', 'starter'].includes(L.phase(b))) return nav('leivo'); const f = fresh(); save({ ...b, skipFeed: true, ...(f && !feedOf(b) && { feedId: f.id }) }, true); }
    else { const c = choices(now).pick, o = { ...opts(), skipFeed: true, proof: c.proof }; let s = L.suggest(o, now, c.t); if (!s.p.feasible) s = L.suggest(o, now); begin(now, s, o, fresh()); }
    A.wet(); nav('leivo');
  },
  // Leivonta
  feed() { const b = active(), f = newFeed({ ratio: b.recipe.ratio, ...(L.ownFeed(b.recipe.feed) && { mix: b.recipe.feed }) }); jf.remind = null; saveJ(); save(f, true); stamp('feed', { feedId: f.id }); },
  // "Valmis nyt" -leivonta ei vie seurannassa olevaa ruokintaa
  wet() { const b = active(), f = feedOf(b) || (b.skipFeed ? null : fresh()); if (f) save({ ...f, usedAt: Date.now() }, true); stamp('wet', { starterPeak: peak(f), usedFeed: f?.id ?? null }); },
  mix() { const b = active(); d.s = [false, false, false]; stamp('mix', live != null && !b.fixed ? { temp: live } : {}); },
  dh0() { const h = num(d.h0); if (bad(h, 1, 60, mH)) return; d.h0 = ''; save({ ...active(), h0: h }); render(true); done(`Lähtökorkeus ${fi(h)} cm tallennettu`); },
  dcheck() { const h = num(d.h), b = active(); if (bad(h, .5, 90, mH)) return; d.h = ''; save({ ...b, readings: [...b.readings, { t: Date.now(), h, s: [...d.s] }] }); render(true); done(`Mittaus ${fi(h)} cm tallennettu`); scrollTo({ top: 0, behavior: 'smooth' }); },
  dundo() { const b = active(); save({ ...b, readings: b.readings.slice(0, -1) }); done('Mittaus poistettu'); },
  goal(e) { const b = active(); save({ ...b, target: clamp(b.target + +e.dataset.by, 20, 120) }); },
  fold() { const b = active(); save({ ...b, t: { ...b.t, fold: [...b.t.fold, Date.now()] } }); },
  more(e) { const b = active(); d.open.lisa = true; save({ ...b, more: L.addMore(b, +e.dataset.by, Date.now()) }); render(true); }, nomore() { const { more, ...b } = active(); save(b); render(true); },
  riseok() { const { learn, ...b } = active(); save(b); render(true); done('Nousuaika otetaan mukaan arvioihin'); }, riseno() { save({ ...active(), learn: 'no' }); render(true); done('Tätä nousuaikaa ei käytetä arvioissa'); },
  fridge() { risen('fridge'); }, ball() { risen('ball'); }, shape() { risen('shape'); }, oven() { stamp('oven'); }, out() { stamp('out'); }, cut() { stamp('cut'); },
  dcore() { const c = num(d.core), b = active(); if (bad(c, 20, 110, 'Anna lämpötila asteina, esim. 96.')) return; d.core = ''; save({ ...b, core: [...(b.core || []), { t: Date.now(), c }] }); render(true); scrollTo({ top: 0, behavior: 'smooth' }); },
  undo() {
    const b = structuredClone(active()), t = b.t; d.err = ''; for (const k of ['cut', 'out', 'oven', 'shape', 'ball', 'fridge']) if (t[k]) { delete t[k]; if (!L.bulkRun(b)) delete b.learn; return save(b); }
    if (t.fold.length) { t.fold.pop(); return save(b); }
    if (t.mix && t.wet) { delete t.mix; b.h0 = null; b.readings = []; delete b.tempAvg; return save(b); }
    if (t.mix || t.wet) { delete t.mix; delete t.wet; b.h0 = null; b.readings = []; delete b.tempAvg; const f = recs[b.usedFeed]; delete b.usedFeed; if (f && !f.del) { const { usedAt, ...r } = f; save(r, true); } return save(b); }
    if (t.feed >= b.created) { delete t.feed; const f = b.feedId; delete b.feedId; save(b, true); if (f) drop(f); else render(true); }
  },
  bproof(e) { const b = active(), v = e.dataset.v; if (v === b.proof) return; const full = b.target + (b.off || 0), tg = L.inBowl(b.recipe.type, v) ? L.bowlTarget(full) : full; save({ ...b, proof: v, target: tg, off: full - tg }); render(true); },
  dropbake(e) { twice(e, () => { if (d.rate?.id === e.dataset.id) d.rate = null; d.tab = 'vaihe'; drop(e.dataset.id); scrollTo(0, 0); }); },
  // Juuri
  jmode(e) { jf.mode = e.dataset.v; jbest(); saveJ(); render(true); }, jratio(e) { const v = e.dataset.v; if (v === 'own') { ownStart(L.feedMix(jneed(), +jf.ratio || 1)); jf.ratio = v; } else jf.ratio = +v; saveJ(); render(true); },
  jremind(e) { jf.remind = { at: +e.dataset.at, ...jpick() }; saveJ(); later(); render(true); done(`Muistutus asetettu ${klo(jf.remind.at)}`); }, jnoremind() { jf.remind = null; saveJ(); later(); render(true); },
  jfeed() {
    const now = Date.now(); if (jf.mode === 'now' && d.ft.trim() && !L.hhmm(d.ft)) { d.err = mT; return render(true); }
    const fedAt = jf.mode === 'now' ? jfed(now) : now, f = newFeed({ fedAt, ...jpick(), temp: jtemp(), fixed: num(jf.temp) != null }), b = active();
    d.err = d.ft = ''; d.open.jp = false; jf.remind = null; saveJ(); form.starter = ''; saveF();
    if (b && ['feed', 'starter'].includes(L.phase(b)) && !b.skipFeed) save({ ...b, feedId: f.id, t: { ...b.t, feed: Math.max(fedAt, b.created) } }, true);
    save(f); render(true); scrollTo(0, 0); means();
  },
  ripe(e) { save({ ...recs[e.dataset.id], ripe: Date.now() }); render(true); scrollTo(0, 0); },
  fdrop(e) { twice(e, () => { const b = active(), id = e.dataset.id; if (b?.feedId === id && L.phase(b) === 'starter') { const { feedId, ...r } = b, { feed, ...t } = b.t; save({ ...r, t }, true); } drop(id); }); },
  jh0(e) { const h = num(d.h0); if (bad(h, .5, 40, mH)) return; const f = recs[e.dataset.id]; d.h0 = ''; d.eh0 = false; save({ ...f, h0: h, ...(f.h0 ? {} : { h0At: Date.now() }) }); render(true); done(`Lähtökorkeus ${fi(h)} cm tallennettu`); },
  jeh0(e) { d.eh0 = !d.eh0; d.err = ''; d.h0 = d.eh0 ? fi(recs[e.dataset.id].h0) : ''; render(true); },
  jcheck(e) { const h = num(d.h), f = recs[e.dataset.id]; if (bad(h, .5, 60, mH)) return; d.h = ''; save({ ...f, checks: [...f.checks, { t: Date.now(), h, surf: d.surf, bub: d.bub }] }); render(true); done(`Mittaus ${fi(h)} cm tallennettu`); scrollTo({ top: 0, behavior: 'smooth' }); },
  jundo(e) { const f = recs[e.dataset.id]; save({ ...f, checks: f.checks.slice(0, -1) }); done('Mittaus poistettu'); },
  // Reseptit
  rf(e) { d.rf = e.dataset.v; render(true); }, ot(e) { d.ot = e.dataset.v; render(true); },
  cnt(e) { const k = e.dataset.k, F = tgt(), rolls = k === 'pieces', was = num(F[k]) || (rolls ? 12 : 1), n = clamp(was + +e.dataset.by, 1, rolls ? 60 : 6); if (rolls) Object.assign(F, L.resize(num(F.flour) || 500, was, n, F.per)); t1(k, n); },
  use() { Object.assign(form, structuredClone(d.vf)); form.pick = form.ready = ''; saveF(); d.vf = null; nav('leivo'); },
  vreset() { d.vf = fromRec(recOf(d.vf.rid)); render(true); },
  mixadd() { const F = tgt(), k = Object.keys(FLOURS).find(k => !F.mix.some(x => x.k === k)); t1('mix', [...F.mix, { k, p: 10 }]); },
  mixdel(e) { t1('mix', tgt().mix.filter((_, i) => i !== +e.dataset.i)); }, adddel(e) { t1('add', tgt().add.filter((_, i) => i !== +e.dataset.i)); },
  nrnew() { if (!d.nr || d.nr.id) d.nr = blank(); d.err = ''; draft(); nav('oma'); }, nrcancel() { const id = d.nr?.id; d.nr = null; d.err = ''; draft(); nav(id ? 'resepti-' + id : 'reseptit'); },
  nrtype(e) { const r = d.nr, v = e.dataset.v; if (r.type !== v) { r.type = v; r.count = v === 'rolls' ? '12' : '1'; } draft(); render(true); },
  nradd(e) { const l = e.dataset.l; d.nr[l].push(l === 'mix' ? { k: Object.keys(FLOURS).find(k => !d.nr.mix.some(x => x.k === k)), p: '' } : { n: '', p: '' }); draft(); render(true); },
  nrdel(e) { d.nr[e.dataset.l].splice(+e.dataset.i, 1); draft(); render(true); },
  nredit(e) { const r = recs[e.dataset.v]; if (!r) return; d.nr = { ...blank(), ...structuredClone(r.grams), target: r.target || '', id: r.id }; d.err = ''; draft(); nav('oma'); },
  nrdrop(e) { twice(e, () => { const id = e.dataset.v; if (form.rid === id) { Object.assign(form, fromRec(byId('perus'))); saveF(); } d.vf = null; nav('reseptit'); drop(id); }); },
  nrsave() {
    const r = d.nr, z = v => num(v) ?? 0, G = { n: r.n.trim(), type: r.type, count: Math.round(z(r.count)), white: z(r.white), water: z(r.water), starter: z(r.starter), salt: z(r.salt), target: z(r.target), mix: r.mix.map(x => ({ k: x.k, p: z(x.p) })).filter(x => x.p > 0), add: r.add.map(x => ({ n: x.n.trim(), p: z(x.p) })).filter(x => x.p > 0 && x.n), note: r.note.trim() }, o = fromGrams(G);
    d.err = !G.n ? 'Anna reseptille nimi.' : G.count < 1 || G.count > 60 ? 'Tarkista kappalemäärä.' : !o || o.flour < 50 ? 'Anna jauhojen määrä grammoina.' : G.water <= 0 ? 'Anna veden määrä grammoina.' : G.starter <= 0 ? 'Anna juuren määrä grammoina.' : [G.white, G.salt].some(v => v < 0) || o.hyd > 150 || o.st > 150 || o.salt > 10 ? 'Jokin määrä näyttää väärältä. Tarkista vesi, juuri ja suola.' : G.target && (G.target < 20 || G.target > 120) ? 'Anna nousutavoite väliltä 20–120 % tai jätä se tyhjäksi.' : '';
    if (d.err) return render(true);
    const id = r.id || newId(), old = recs[id]; d.nr = null; d.vf = null; draft(); save({ id, kind: 'recipe', ...(old?.oven && { oven: old.oven }), ...o }, true); if (form.rid === id) { Object.assign(form, fromRec(recOf(id))); saveF(); } nav('resepti-' + id); done('Resepti tallennettu');
  },
  // Päiväkirja
  rate(e) { const b = recs[e.dataset.id] || active(); if (!b) return; d.err = ''; d.rate = { id: b.id, score: b.score || 0, crumb: b.crumb || '', crust: b.crust || '', extra: b.extra || [], note: b.note || '' }; nav('paivakirja'); },
  score(e) { d.rate.score = +e.dataset.v; render(true); }, crumb(e) { d.rate.crumb = e.dataset.v; render(true); }, crust(e) { d.rate.crust = e.dataset.v; render(true); }, extra(e) { d.rate.extra = tog(d.rate.extra, e.dataset.v); render(true); },
  saverate() { const r = d.rate, b = recs[r.id]; if (!r.score || !r.crumb || !r.crust) { d.err = 'Valitse arvosana, sisus ja kuori.'; return render(true); } d.err = ''; d.rate = null; const { id, ...x } = r; save({ ...b, ...x, note: r.note.trim(), ratedAt: b.ratedAt || Date.now() }); render(true); scrollTo(0, 0); done('Arvio tallennettu'); },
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
document.addEventListener('input', e => { const x = e.target.dataset; if (x.d) d[x.d] = e.target.value; if (x.f) { tgt()[x.f] = e.target.value; saveT(); } if (x.j) { jf[x.j] = e.target.value; saveJ(); liveUp(); } if (x.m && tgt().mix[x.m]) { tgt().mix[x.m][x.mk] = e.target.value; saveT(); } if (d.nr && x.n) { d.nr[x.n] = e.target.value; draft(); } if (d.nr && x.nl) { d.nr[x.nl][x.m2][x.mk] = e.target.value; draft(); } if (x.ad && tgt().add[x.ad]) { tgt().add[x.ad].p = e.target.value; saveT(); } if ('note' in x && d.rate) d.rate.note = e.target.value; });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
document.addEventListener('change', async e => {
  const el = e.target, x = el.dataset;
  if (x.set) { set[x.set] = el.type === 'checkbox' ? el.checked : el.value; synced = ''; saveSet(); if (x.set === 'sensor') await watch().catch(() => {}); el.blur(); return render(true); }
  if (x.j) jbest(); if (x.f || x.m || x.ad || x.j || x.re) return soon();
  if (x.w) { // Päivä ja kellonaika: ready = leipä valmis, to = juuri valmis
    const k = x.w, q = L.hhmm($(`#w-${k}-t`).value); if (!q) { toast(mT); last = ''; return render(true); }
    const v = `${$(`#w-${k}-d`).value}T${String(q[0]).padStart(2, '0')}:${String(q[1]).padStart(2, '0')}`; if (+new Date(v) <= Date.now()) toast('Valitsemasi aika on jo mennyt, joten ehdotan seuraavaa sopivaa.');
    if (k === 'to') { jf.to = v; jbest(); saveJ(); } else { form.ready = v; saveF(); } return soon();
  }
  if (x.t) { // Toteutuneen ajan korjaus: lähin mennyt hetki alkuperäisen ympärillä
    const b = structuredClone(active()), m = x.t.match(/^fold(\d)$/), old = m ? b.t.fold[m[1]] : b.t[x.t], q = L.hhmm(el.value); if (!q) { toast(mT); el.value = hd(old); return; } const [h, mi] = q;
    const n = new Date(old); n.setHours(+h, +mi, 0, 0); let t = +n; if (t - old > 12 * H) t -= 24 * H; if (old - t > 12 * H) t += 24 * H; if (t > Date.now()) t = Date.now();
    if (m) b.t.fold[m[1]] = t; else b.t[x.t] = t; el.blur(); if (x.t === 'feed' && feedOf(b)) save({ ...feedOf(b), fedAt: t }, true); save(b); return render(true);
  }
  if (x.photo && el.files[0]) { const id = x.photo; try { await photoPut(id, await shrink(el.files[0])); save({ ...recs[id], photo: true }); render(true); } catch { toast('Kuvaa ei saatu avattua.'); } return; }
  if (el.id === 'import' && el.files[0]) return restore(el.files[0]);
});
// Omien mittojen kentässä uusi luku korvaa vanhan
app.addEventListener('focusin', e => { const x = e.target; if (x.closest('.f3')) setTimeout(() => { if (document.activeElement === x) x.select(); }, 30); });
app.addEventListener('focusout', () => setTimeout(() => render(), 80));
addEventListener('hashchange', () => { d.err = d.ot = ''; d.h = d.h0 = ''; d.eh0 = false; if (view() !== 'resepti') d.vf = null; if (view() !== 'paivakirja') d.rate = null; render(true); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { ring(); render(); wake(); ha.connect(); later(); means(); } });
setInterval(() => { ring(); render(); wake(); }, 15e3);
// Kentän muutos piirretään vasta, kun kosketus on käsitelty. Muuten seuraavan kentän tai napin painallus menisi ohi.
let down = false, due = false;
const flush = () => { if (due && !down) { due = false; render(true); } }, soon = () => { due = true; setTimeout(flush); };
for (const [t, v] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) document.addEventListener(t, () => { down = v; if (!v) setTimeout(flush); }, true);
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
