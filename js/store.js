/* =====================================================================
   Almacenamiento local (IndexedDB) + sincronización opcional (Supabase)
   ---------------------------------------------------------------------
   - Todo se guarda primero en ESTE equipo, así la caja funciona sin internet.
   - Si se conecta una cuenta de Supabase, los cambios se suben y se bajan
     solos cada pocos segundos para verlos en otros equipos (Mac, celular).
   ===================================================================== */
(() => {
"use strict";
const DBNAME = 'mitienda', DBVER = 1;
const lsGet = k => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } };
const lsSet = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch {} };

/* ---------------- Store ---------------- */
const Store = {
  idb: null, ok: false,
  colls: new Map(),        // coleccion -> Map(id -> datos)
  outbox: new Map(),       // "coleccion/id" -> versión (cambios por subir)
  meta: {},                // datos internos (equipo, última sincronización…)
  listeners: new Set(),
  _w: new Map(), _wm: new Map(), _sched: false, _seq: 0,

  async open(){
    try {
      this.idb = await new Promise((res, rej) => {
        const r = indexedDB.open(DBNAME, DBVER);
        r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs'); if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta'); };
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
      });
      await new Promise((res, rej) => {
        const tx = this.idb.transaction(['docs','meta'], 'readonly');
        const docs = tx.objectStore('docs').openCursor();
        docs.onsuccess = () => { const c = docs.result; if (!c) return; const v = c.value; if (v && v.d) this.map(v.c).set(v.i, v.d); c.continue(); };
        const meta = tx.objectStore('meta').openCursor();
        meta.onsuccess = () => { const c = meta.result; if (!c) return; this.meta[c.key] = c.value; c.continue(); };
        tx.oncomplete = res; tx.onerror = () => rej(tx.error);
      });
      if (this.meta.outbox && typeof this.meta.outbox === 'object') for (const [k, v] of Object.entries(this.meta.outbox)) this.outbox.set(k, v);
      this.ok = true;
      try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}
    } catch (e) {
      console.warn('IndexedDB no disponible', e); this.ok = false;
    }
    return this.ok;
  },
  map(coll){ let m = this.colls.get(coll); if (!m){ m = new Map(); this.colls.set(coll, m); } return m; },
  get(coll, id){ return this.map(coll).get(id) || null; },
  all(coll){ return [...this.map(coll).values()]; },
  on(fn){ this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit(coll){ for (const fn of this.listeners) try { fn(coll); } catch (e) { console.error(e); } },

  put(coll, id, data, {sync = true, silent = false} = {}){
    id = String(id);
    const d = JSON.parse(JSON.stringify({...data, id}));
    this.map(coll).set(id, d);
    this._queue(coll, id, d, sync);
    if (!silent) this.emit(coll);
    return d;
  },
  del(coll, id, {sync = true} = {}){
    id = String(id);
    this.map(coll).delete(id);
    this._queue(coll, id, null, sync);
    this.emit(coll);
  },
  setMeta(k, v){ this.meta[k] = v; this._wm.set(k, v); this._schedule(); },
  _queue(coll, id, d, sync){
    const key = coll + '/' + id;
    this._w.set(key, {c: coll, i: id, d});
    if (sync){ this.outbox.set(key, Date.now() * 1000 + (this._seq++ % 1000)); this._wm.set('outbox', Object.fromEntries(this.outbox)); }
    this._schedule();
    if (sync && window.Sync) window.Sync.kick();
  },
  _schedule(){ if (this._sched) return; this._sched = true; Promise.resolve().then(() => this.flush()); },
  flush(){
    this._sched = false;
    if (!this.ok || !this.idb){ this._w.clear(); this._wm.clear(); return Promise.resolve(); }
    if (!this._w.size && !this._wm.size) return Promise.resolve();
    const w = this._w, wm = this._wm; this._w = new Map(); this._wm = new Map();
    return new Promise(res => {
      try {
        const tx = this.idb.transaction(['docs','meta'], 'readwrite');
        const ds = tx.objectStore('docs'), ms = tx.objectStore('meta');
        for (const [k, v] of w) ds.put(v, k);
        for (const [k, v] of wm) ms.put(v, k);
        tx.oncomplete = res; tx.onerror = () => { console.error(tx.error); res(); };
      } catch (e) { console.error(e); res(); }
    });
  },
  markClean(keys, vers){
    let n = 0;
    keys.forEach((k, i) => { if (this.outbox.get(k) === vers[i]){ this.outbox.delete(k); n++; } });
    if (n){ this._wm.set('outbox', Object.fromEntries(this.outbox)); this._schedule(); }
  },
  markAllDirty(){
    let v = Date.now() * 1000;
    for (const [coll, m] of this.colls) for (const id of m.keys()) this.outbox.set(coll + '/' + id, v++);
    this._wm.set('outbox', Object.fromEntries(this.outbox)); this._schedule();
  },
  /* aplica filas que llegan de la nube */
  applyRemote(rows, merge){
    const touched = new Set();
    for (const r of rows){
      const coll = r.coleccion, id = r.id, key = coll + '/' + id;
      const remote = r.borrado ? null : r.datos;
      if (this.outbox.has(key)){
        // hay un cambio local sin subir: se conserva el local (o se mezcla si se sabe)
        const local = this.get(coll, id);
        if (merge && remote && local){ const m = merge(coll, local, remote); if (m){ this.map(coll).set(id, m); this._queue(coll, id, m, true); touched.add(coll); } }
        continue;
      }
      if (remote){ this.map(coll).set(id, {...remote, id}); this._w.set(key, {c: coll, i: id, d: {...remote, id}}); }
      else { this.map(coll).delete(id); this._w.set(key, {c: coll, i: id, d: null}); }
      touched.add(coll);
    }
    this._schedule();
    for (const c of touched) this.emit(c);
    return touched.size;
  },
  async wipe(){
    this.colls.clear(); this.outbox.clear(); this.meta = {};
    if (this.ok && this.idb) await new Promise(res => { const tx = this.idb.transaction(['docs','meta'], 'readwrite'); tx.objectStore('docs').clear(); tx.objectStore('meta').clear(); tx.oncomplete = res; tx.onerror = res; });
  },
  exportAll(){ const out = {}; for (const [c, m] of this.colls) out[c] = [...m.values()]; return out; },
  importAll(obj){
    for (const [c, list] of Object.entries(obj || {})){ if (!Array.isArray(list) || c === 'bitacora') continue; for (const d of list) if (d && d.id !== undefined) { this.map(c).set(String(d.id), d); this._queue(c, String(d.id), d, true); } }
    this.emit('*');
  }
};
window.addEventListener('pagehide', () => Store.flush());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Store.flush(); });

/* ---------------- Sync (Supabase) ---------------- */
const TABLE = 'registros';
const Sync = {
  client: null, session: null, state: 'off', err: '', lastOk: null, busy: false, merge: null, onChange: null, _t: null, _kickT: null, _pullEvery: 15000,
  cfg(){ return lsGet('sync_cfg'); },
  setCfg(c){ lsSet('sync_cfg', c); },
  set(state, err = ''){ this.state = state; this.err = err; if (this.onChange) this.onChange(); },
  async init(){
    const c = this.cfg();
    if (!c || !c.url || !c.key){ this.set('off'); return; }
    if (!window.supabase || !window.supabase.createClient){ this.set('error', 'No cargó el módulo de sincronización.'); return; }
    try {
      this.client = window.supabase.createClient(c.url, c.key, {auth: {persistSession: true, autoRefreshToken: true, storageKey: 'mitienda-auth'}});
    } catch (e) { this.set('error', 'La dirección o la llave no son válidas.'); return; }
    this.client.auth.onAuthStateChange((ev, session) => {
      this.session = session;
      if (ev === 'SIGNED_OUT'){ this.stop(); this.set('login'); }
    });
    try { const {data} = await this.client.auth.getSession(); this.session = data.session; } catch {}
    if (!this.session){ this.set('login'); return; }
    this.start();
  },
  async signIn(email, password){
    const {data, error} = await this.client.auth.signInWithPassword({email, password});
    if (error) throw error; this.session = data.session; await this.linked(); this.start();
  },
  async signUp(email, password){
    const {data, error} = await this.client.auth.signUp({email, password});
    if (error) throw error;
    if (!data.session) return 'confirmar';
    this.session = data.session; await this.linked(); this.start(); return 'ok';
  },
  async linked(){
    // la primera vez que este equipo se liga a una cuenta, sube todo lo que ya tenía
    const uid = this.session?.user?.id; if (!uid) return;
    if (Store.meta.linkedTo !== uid){ Store.setMeta('linkedTo', uid); Store.setMeta('lastPull', null); Store.markAllDirty(); }
  },
  async signOut(){ try { await this.client.auth.signOut(); } catch {} this.stop(); this.set('login'); },
  disconnect(){ this.stop(); this.client = null; this.session = null; this.setCfg(null); this.set('off'); },
  start(){
    this.set('ok'); this.stop();
    this.cycle();
    this._t = setInterval(() => this.cycle(), this._pullEvery);
  },
  stop(){ clearInterval(this._t); this._t = null; },
  kick(){ if (this.state !== 'ok' && this.state !== 'offline') return; clearTimeout(this._kickT); this._kickT = setTimeout(() => this.cycle(), 1200); },
  pending(){ return Store.outbox.size; },
  async cycle(){
    if (!this.client || !this.session || this.busy) return;
    if (!navigator.onLine){ this.set('offline'); return; }
    this.busy = true; if (this.onChange) this.onChange();
    try {
      await this.pull();
      await this.push();
      this.lastOk = new Date(); this.set('ok');
    } catch (e) {
      const msg = String(e && (e.message || e));
      if (/JWT|auth|401|403/i.test(msg) && !/fetch/i.test(msg)){ this.set('login', 'La sesión expiró; vuelve a entrar.'); }
      else if (/fetch|network|Failed/i.test(msg)) this.set('offline');
      else if (/registros|relation|schema/i.test(msg)) this.set('error', 'Falta crear la tabla en Supabase (paso 3 de la guía).');
      else this.set('error', msg.slice(0, 160));
    } finally { this.busy = false; if (this.onChange) this.onChange(); }
  },
  async push(){
    const uid = this.session.user.id;
    for (let guard = 0; guard < 50 && Store.outbox.size; guard++){
      const keys = [...Store.outbox.keys()].slice(0, 300);
      const vers = keys.map(k => Store.outbox.get(k));
      const rows = keys.map(k => { const i = k.indexOf('/'); const coll = k.slice(0, i), id = k.slice(i + 1); const d = Store.get(coll, id); return {tienda: uid, coleccion: coll, id, datos: d || {}, borrado: !d}; });
      // la bitácora solo se agrega, nunca se cambia: se sube como "insertar si no existe"
      const bit = rows.filter(r => r.coleccion === 'bitacora'), resto = rows.filter(r => r.coleccion !== 'bitacora');
      if (resto.length){ const {error} = await this.client.from(TABLE).upsert(resto, {onConflict: 'tienda,coleccion,id'}); if (error) throw new Error(error.message || 'Error al subir'); }
      if (bit.length){ const {error} = await this.client.from(TABLE).upsert(bit, {onConflict: 'tienda,coleccion,id', ignoreDuplicates: true}); if (error) throw new Error(error.message || 'Error al subir'); }
      Store.markClean(keys, vers);
    }
  },
  async pull(){
    const last = Store.meta.lastPull;
    const since = last ? new Date(Date.parse(last) - 120000).toISOString() : '1970-01-01T00:00:00Z';
    let from = 0, maxU = last || null;
    for (let guard = 0; guard < 500; guard++){
      const {data, error} = await this.client.from(TABLE).select('coleccion,id,datos,borrado,actualizado').gt('actualizado', since).order('actualizado', {ascending: true}).range(from, from + 999);
      if (error) throw new Error(error.message || 'Error al bajar');
      if (!data || !data.length) break;
      Store.applyRemote(data, this.merge);
      for (const r of data) if (!maxU || r.actualizado > maxU) maxU = r.actualizado;
      if (data.length < 1000) break;
      from += 1000;
    }
    if (maxU && maxU !== last) Store.setMeta('lastPull', maxU);
  },
  linkFor(){ const c = this.cfg(); if (!c) return ''; const b = btoa(unescape(encodeURIComponent(JSON.stringify({u: c.url, k: c.key})))); return location.origin + location.pathname + '#conectar=' + b; },
  readLink(){
    const m = location.hash.match(/^#conectar=([A-Za-z0-9+/=_-]+)/); if (!m) return false;
    try { const o = JSON.parse(decodeURIComponent(escape(atob(m[1])))); if (o.u && o.k){ this.setCfg({url: o.u, key: o.k}); history.replaceState(null, '', location.pathname); return true; } } catch {}
    return false;
  }
};
window.addEventListener('online', () => Sync.cycle());
window.addEventListener('focus', () => Sync.kick());

window.Store = Store; window.Sync = Sync;
})();
