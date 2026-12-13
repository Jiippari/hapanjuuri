// Yhteys Home Assistantiin: kirjautuminen (OAuth), WebSocket, lämpötila, hälytyslista ja tallennus käyttäjän tietoihin.
// Osoite ja tunnisteet ovat vain tämän laitteen localStoragessa.
const KEY = 'hj-ha', STATE = 'hj-ha-state';
const client = () => location.origin + '/', back = () => location.origin + location.pathname;
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

export function cleanUrl(s) {
  s = s.trim(); if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  const u = new URL(s); if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) throw new Error('https');
  return u.origin;
}
export class HA {
  constructor(on) { this.on = on; this.conf = read(KEY); this.status = this.conf ? 'connecting' : 'off'; this.n = 0; this.wait = new Map(); this.subs = new Map(); this.fail = 0; }
  set(s) { if (s !== this.status) { this.status = s; this.on('status', s); } }
  keep() { localStorage.setItem(KEY, JSON.stringify(this.conf)); }

  login(url) {
    url = cleanUrl(url); const state = crypto.randomUUID(); localStorage.setItem(STATE, JSON.stringify({ state, url }));
    location.href = url + '/auth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: client(), redirect_uri: back(), state });
  }
  // Paluu HA:n kirjautumisesta: vaihda koodi tunnisteiksi ja siivoa koodi osoitteesta
  async finish() {
    const q = new URLSearchParams(location.search), code = q.get('code'); if (!code) return false;
    const s = read(STATE); localStorage.removeItem(STATE); history.replaceState(null, '', back() + '#asetukset');
    if (!s || s.state !== q.get('state')) return false;
    const r = await this.post(s.url, { grant_type: 'authorization_code', code });
    if (!r.ok) throw new Error('login');
    const j = await r.json(); this.conf = { url: s.url, refresh: j.refresh_token, access: j.access_token, exp: Date.now() + j.expires_in * 1e3 }; this.keep(); return true;
  }
  post(url, o) { const f = new FormData(); f.append('client_id', client()); for (const k in o) f.append(k, o[k]); return fetch(url + '/auth/token', { method: 'POST', body: f, credentials: 'omit' }); }
  async token() {
    if (this.conf.exp > Date.now() + 6e4) return this.conf.access;
    const r = await this.post(this.conf.url, { grant_type: 'refresh_token', refresh_token: this.conf.refresh });
    if (r.status === 400 || r.status === 403) { this.set('auth'); throw new Error('auth'); }
    if (!r.ok) throw new Error('net');
    const j = await r.json(); this.conf.access = j.access_token; this.conf.exp = Date.now() + j.expires_in * 1e3; this.keep(); return j.access_token;
  }
  async connect() {
    if (!this.conf || this.ws || this.opening) return;
    this.opening = true; clearTimeout(this.timer); if (this.status !== 'on') this.set('connecting');
    try {
      const tok = await this.token(), ws = this.ws = new WebSocket(this.conf.url.replace(/^http/, 'ws') + '/api/websocket');
      ws.onmessage = e => { for (const m of [].concat(JSON.parse(e.data))) this.got(m, ws, tok); };
      ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.lost(); } };
    } catch { this.lost(); }
    this.opening = false;
  }
  lost() {
    for (const w of this.wait.values()) w.no(new Error('net')); this.wait.clear(); this.subs.clear();
    if (!this.conf || this.status === 'auth') return;
    this.set('down'); clearTimeout(this.timer); this.timer = setTimeout(() => this.connect(), Math.min(6e4, 3e3 * 2 ** this.fail++));
  }
  got(m, ws, tok) {
    if (m.type === 'auth_required') return ws.send(JSON.stringify({ type: 'auth', access_token: tok }));
    if (m.type === 'auth_invalid') { this.set('auth'); return ws.close(); }
    if (m.type === 'auth_ok') { this.fail = 0; this.set('on'); return this.on('ready'); }
    if (m.type === 'event') return this.subs.get(m.id)?.(m.event);
    const w = this.wait.get(m.id); if (!w) return; this.wait.delete(m.id); clearTimeout(w.t);
    m.success ? w.ok(m.result) : w.no(Object.assign(new Error(m.error?.message || 'virhe'), { code: m.error?.code }));
  }
  call(o, sub) {
    return new Promise((ok, no) => {
      if (this.status !== 'on' || !this.ws) return no(new Error('net'));
      const id = ++this.n; if (sub) this.subs.set(id, sub);
      this.wait.set(id, { ok, no, t: setTimeout(() => { this.wait.delete(id); no(new Error('aikakatkaisu')); }, 15e3) });
      this.ws.send(JSON.stringify({ id, ...o }));
    });
  }
  service(domain, service, data, entity, response) { return this.call({ type: 'call_service', domain, service, service_data: data, target: { entity_id: entity }, ...(response && { return_response: true }) }); }
  states() { return this.call({ type: 'get_states' }); }
  watch(entity, fn) { return this.call({ type: 'subscribe_entities', entity_ids: [entity] }, e => { const s = e.a?.[entity]?.s ?? e.c?.[entity]?.['+']?.s; if (s !== undefined) fn(isNaN(parseFloat(s)) ? null : parseFloat(s)); }); }

  // Aikapainotettu keskilämpö aikaväliltä
  async mean(entity, from, to) {
    const r = await this.call({ type: 'history/history_during_period', start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(), entity_ids: [entity], minimal_response: true, no_attributes: true, significant_changes_only: false });
    const L = (r?.[entity] || []).map(x => [Math.max(from, (x.lu ?? x.lc) * 1e3), parseFloat(x.s)]).filter(x => !isNaN(x[1])); if (!L.length) return null;
    let sum = 0, all = 0; L.forEach(([t, v], i) => { const d = (L[i + 1]?.[0] ?? to) - t; sum += v * d; all += d; }); return all > 0 ? Math.round(sum / all * 10) / 10 : L.at(-1)[1];
  }

  // Hälytyslista vastaamaan haluttua. Omat rivit tunnistaa kuvauksesta "hj:".
  async syncAlarms(list, want) {
    const r = await this.service('todo', 'get_items', { status: ['needs_action', 'completed'] }, list, true);
    const mine = (r.response?.[list]?.items || []).filter(i => i.description?.startsWith('hj:')), left = [...want], del = [];
    for (const i of mine) {
      const n = i.status === 'needs_action' ? left.findIndex(w => 'hj:' + w.k === i.description && w.msg === i.summary && Math.abs(new Date(i.due) - w.at) < 3e4) : -1;
      const late = Date.now() - new Date(i.due), test = i.description === 'hj:testi';
      // Juuri nyt erääntyvä jätetään rauhaan, jotta HA ehtii lähettää sen
      if (n >= 0) left.splice(n, 1); else if (i.status === 'completed' || (test ? late > 3e5 : Math.abs(late) > 12e4)) del.push(i.uid);
    }
    if (del.length) await this.service('todo', 'remove_item', { item: del }, list);
    for (const w of left) await this.addAlarm(list, w);
    return want.length;
  }
  addAlarm(list, w) { return this.service('todo', 'add_item', { item: w.msg, due_datetime: new Date(w.at).toISOString(), description: 'hj:' + w.k }, list); }

  load() { return this.call({ type: 'frontend/get_user_data', key: 'hapanjuuri' }).then(r => r?.value || null); }
  store(value) { return this.call({ type: 'frontend/set_user_data', key: 'hapanjuuri', value }); }

  async logout() {
    const c = this.conf; this.conf = null; localStorage.removeItem(KEY); clearTimeout(this.timer); const ws = this.ws; this.ws = null; ws?.close(); this.lost(); this.set('off');
    if (c) { const f = new FormData(); f.append('token', c.refresh); await fetch(c.url + '/auth/revoke', { method: 'POST', body: f, credentials: 'omit' }).catch(() => {}); }
  }
}
