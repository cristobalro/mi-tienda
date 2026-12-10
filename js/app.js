/* =====================================================================
   Mi Tienda — punto de venta y administración para abarrotes
   Basado en el diseño "Caja" original (mostrador + ticket con banda amarilla).
   ===================================================================== */
(() => {
"use strict";
const APP_VERSION = '1.5.6';

/* ================= utilidades ================= */
const $ = (s, el=document) => el.querySelector(s);
const $$ = (s, el=document) => [...el.querySelectorAll(s)];
const fmtMoney = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});
const money = v => fmtMoney.format(Number(v)||0);
const r2 = v => Math.round(((Number(v)||0)+Number.EPSILON)*100)/100;
const r3 = v => Math.round(((Number(v)||0)+Number.EPSILON)*1000)/1000;
const num = v => { if (typeof v === 'number') return isFinite(v)?v:0; const n = parseFloat(String(v??'').replace(/[$,%\s]/g,'')); return isFinite(n)?n:0; };
const pad = n => String(n).padStart(2,'0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const hhmm = iso => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const esc = s => String(s??'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();
const safeId = s => { let t = String(s??'').trim().replace(/[^A-Za-z0-9_\-.:@+]/g,'_').slice(0,120); if (!t || t==='.' || t==='..') t = 'p'+uid(); return t; };
const qtyFmt = (q,u) => `${r3(q).toLocaleString('es-MX',{maximumFractionDigits:3})}${u==='kg'?' kg':''}`;
const pct = v => (v===null || !isFinite(v)) ? '—' : `${Math.round(v*100)}%`;
const parseYmd = s => { const [y,m,d] = String(s).split('-').map(Number); return new Date(y,m-1,d); };
const fechaLarga = s => parseYmd(s).toLocaleDateString('es-MX',{weekday:'long',day:'numeric',month:'long'});
const fechaCorta = s => parseYmd(s).toLocaleDateString('es-MX',{day:'numeric',month:'short'});
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate()+n); return ymd(d); };
const ls = {
  get(k){ try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } },
  set(k,v){ try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
async function sha256(s){ try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join(''); } catch { return 'plain:'+s; } }
function toast(msg){ const r = $('#toastRoot'); r.innerHTML = `<div class="toast" role="status">${esc(msg)}</div>`; clearTimeout(toast.t); toast.t = setTimeout(()=>{ r.innerHTML=''; }, 3000); }

/* ================= estado ================= */
const S = {
  modo:'admin', hoy: ymd(new Date()),
  cfg:{nombre:'Mi tienda', direccion:'', telefono:'', mensaje:'¡Gracias por su compra!', fondo:500, margen:25, margenes:{}, ancho:32,
    multi:false, empresas:[{id:'e1', nombre:'Empresa 1', corto:'', rfc:'', direccion:'', telefono:''}, {id:'e2', nombre:'Empresa 2', corto:'', rfc:'', direccion:'', telefono:''}]},
  cart:[], mayTicket:false, chip:'fav', view:'vender',
  draft:null, conteo:null, selAj:null, rango:'hoy', repCache:null, compraFiltro:'', empF: ls.get('pos_empf') || ''
};
const CFG_DEFAULT = {...S.cfg};
const DEV = (() => { let d = ls.get('pos_equipo'); if (!d || !/^[a-z0-9]+$/.test(d)){ d = Math.random().toString(36).slice(2,8); ls.set('pos_equipo', d); } return d; })();
const admin = () => S.modo === 'admin';

/* ================= candados y bitácora (historial de cambios) =================
   - Con PIN puesto, todo equipo abre en modo caja, salvo el marcado como "equipo del administrador".
   - Si se entra con PIN en otro equipo, se vuelve a bloquear sola tras 5 minutos sin uso.
   - Lo sensible queda en la colección "bitacora": cada registro se agrega una vez y nunca se edita ni se borra. */
const pinDoc = () => Store.get('config','pin');
const hayPin = () => !!(pinDoc() && pinDoc().h);
const eqAdmin = () => !!ls.get('pos_eq_admin');
const eqNom = () => String(ls.get('pos_equipo_nom') || '').trim() || ('Equipo ' + DEV);
const debeBloquear = () => hayPin() && !eqAdmin() && !desbloqueado;
const BLOQ_MIN = 5, PIN_MAX = 5, PIN_ESPERA_MIN = 5;
let desbloqueado = false, ultUso = Date.now();
const AREAS = {seg:'Seguridad', caja:'Caja', venta:'Ventas', prod:'Productos', inv:'Inventario', compra:'Compras', gasto:'Gastos', cfg:'Ajustes'};
function bit(area, txt, {imp=false, motivo='', det='', k='', rol='', aut=false}={}){
  const t = new Date().toISOString();
  const id = t.replace(/\D/g,'').slice(0,17) + DEV + Math.random().toString(36).slice(2,6);
  Store.put('bitacora', id, {t, f:ymd(new Date()), eq:DEV, eqn:eqNom(), rol: rol || S.modo, area, txt,
    ...(imp?{imp:1}:{}), ...(motivo?{motivo}:{}), ...(det?{det}:{}), ...(k?{k}:{}), ...(aut?{aut:1}:{})}, {silent:true});
  if (S.view === 'historial') renderAll();
}
/* Pide motivo y/o PIN del administrador. Devuelve {motivo} o null si se cancela. */
function pedirPin({titulo='Autorización del administrador', texto='', motivo=false, pin=true, accion='', boton='Aceptar', ph='Ej. el cliente ya no lo quiso'}={}){
  const conPin = pin && hayPin();
  if (!conPin && !motivo) return Promise.resolve({motivo:''});
  return new Promise(res => {
    const m = openModal(`<div class="modal-h"><h2>${esc(titulo)}</h2><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
      <div class="stack">${texto?`<p class="muted small">${texto}</p>`:''}
      ${motivo?`<label class="field"><span>Motivo (queda en el historial)</span><input type="text" id="pinMot" maxlength="140" autocomplete="off" autofocus placeholder="${esc(ph)}"></label>`:''}
      ${conPin?`<label class="field"><span>PIN del administrador</span><input type="password" id="pinIn" inputmode="numeric" autocomplete="off" ${motivo?'':'autofocus'}></label>`:''}
      <div class="small" id="pinErr" role="alert" style="color:var(--bad)"></div></div>
      <div class="modal-f"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="pinOk">${esc(boton)}</button></div>`, {onClose: () => res(null)});
    $$('[data-close]', m).forEach(b => b.onclick = closeModal);
    const err = t => { $('#pinErr', m).textContent = t; };
    const ok = async () => {
      const mot = motivo ? $('#pinMot', m).value.trim() : '';
      if (motivo && mot.length < 3){ err('Escribe el motivo.'); $('#pinMot', m).focus(); return; }
      if (conPin){
        const b = ls.get('pos_pin_fail') || {n:0, hasta:0};
        if (b.hasta > Date.now()){ err(`Demasiados intentos. Espera ${Math.ceil((b.hasta - Date.now())/60000)} min.`); return; }
        const h = await sha256('mitienda:' + $('#pinIn', m).value.trim());
        if (h !== pinDoc().h){
          const n = (b.n||0) + 1;
          ls.set('pos_pin_fail', n >= PIN_MAX ? {n:0, hasta:Date.now() + PIN_ESPERA_MIN*60000} : {n, hasta:0});
          bit('seg', `PIN incorrecto${accion ? ' al intentar ' + accion : ''}`, {imp:true, k:'pinmal'});
          err(n >= PIN_MAX ? `PIN incorrecto. Se bloqueó ${PIN_ESPERA_MIN} minutos.` : `PIN incorrecto (${n} de ${PIN_MAX}).`);
          $('#pinIn', m).value = ''; $('#pinIn', m).focus(); return;
        }
        ls.set('pos_pin_fail', null);
      }
      res({motivo:mot}); closeModal();
    };
    $('#pinOk', m).onclick = ok;
    m.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); ok(); } });
  });
}
function bloquear(auto){
  if (!admin()) return;
  bit('seg', auto ? `Administración se bloqueó sola (${BLOQ_MIN} minutos sin uso)` : 'Bloqueó administración: el equipo regresó a modo caja', {rol:'admin'});
  desbloqueado = false; ls.set('pos_modo', 'caja'); setModo('caja');
}
['pointerdown','keydown'].forEach(ev => document.addEventListener(ev, () => { ultUso = Date.now(); }, true));
setInterval(() => { if (admin() && hayPin() && !eqAdmin() && Date.now() - ultUso > BLOQ_MIN*60000) bloquear(true); }, 15000);

/* Si alguien atrasa la fecha u hora del equipo podría registrar en días pasados: se detecta y se frena la caja.
   Se compara con la hora más adelantada que ya vio este equipo y con la hora del servidor (última sincronización). */
let relojMal = false;
function revisarReloj(){
  const now = Date.now(), visto = num(ls.get('pos_max_t')), serv = Date.parse(Store.meta.lastPull || '') || 0;
  const mal = now < Math.max(visto, serv) - 15*60000;
  if (mal && !relojMal) bit('seg', `La fecha u hora del equipo está atrasada (marca ${new Date(now).toLocaleString('es-MX')}; ya se había visto ${new Date(Math.max(visto, serv)).toLocaleString('es-MX')})`, {imp:true, k:'reloj'});
  relojMal = mal;
  if (!mal && now > visto) ls.set('pos_max_t', now);
  const box = $('#relojBanner'); if (!box) return;
  box.innerHTML = mal ? `<div class="banner bad"><p><b>La fecha u hora de esta computadora está atrasada.</b> No se puede vender ni abrir caja hasta corregirla (Configuración de Windows → Hora e idioma → Establecer la hora automáticamente).</p>${admin()?'<button class="btn sm" id="relojOk">Ya la corregí / es correcta</button>':''}</div>` : '';
  const b = $('#relojOk'); if (b) b.onclick = async () => { const r = await pedirPin({titulo:'Aceptar la hora del equipo', texto:'Úsalo solo si la hora que muestra la computadora es la correcta.', motivo:true, accion:'aceptar la hora del equipo'}); if (!r) return;
    ls.set('pos_max_t', Date.now()); bit('seg', `Aceptó la hora del equipo como correcta (${new Date().toLocaleString('es-MX')})`, {imp:true, motivo:r.motivo}); relojMal = false; revisarReloj(); };
}
setInterval(revisarReloj, 30000);
const relojBloquea = () => { revisarReloj(); if (relojMal){ toast('La fecha u hora del equipo está atrasada. Corrígela para seguir.'); return true; } return false; };

/* ================= dos empresas en un mismo punto de venta =================
   Cada producto pertenece a una empresa (e1 o e2). Al cobrar, la venta se parte
   en un ticket por empresa; el cliente paga una sola suma. Lo que no tiene
   empresa (datos de antes de activar esta opción) cuenta como Empresa 1. */
const EMP_IDS = ['e1','e2'];
const multi = () => !!S.cfg.multi;
const empId = v => v === 'e2' ? 'e2' : 'e1';
const empOf = p => empId(p && p.emp);
const empInfo = id => { const e = (S.cfg.empresas||[]).find(x => x.id === id) || {}; return {id, ...e, nombre: (e.nombre||'').trim() || (id==='e2'?'Empresa 2':'Empresa 1')}; };
const empNom = id => empInfo(id).nombre;
const empCorto = id => { const e = empInfo(id); return (e.corto||'').trim() || e.nombre; };
const empChip = id => multi() ? `<span class="chip ${empId(id)}">${esc(empCorto(empId(id)))}</span>` : '';
/* filtro de empresa de las pantallas de administración ('' = las dos) */
const empF = () => multi() && EMP_IDS.includes(S.empF) ? S.empF : '';
const enEmp = id => !empF() || empId(id) === empF();
const empDefault = () => empF() || 'e1';
/* gastos: pueden ser de una empresa o compartidos a la mitad */
const gastoDe = (g, e) => { const ge = g.emp === 'ambas' ? 'ambas' : empId(g.emp); const m = num(g.monto); if (!e) return m; if (ge === 'ambas') return r2(m/2); return ge === e ? m : 0; };
function empRadios(name, sel, {ambas=false}={}){
  const opts = [...EMP_IDS.map(id => [id, empNom(id)]), ...(ambas ? [['ambas','Las dos (mitad y mitad)']] : [])];
  return `<div class="emp-sel" role="radiogroup">${opts.map(([v,l]) => `<label><input type="radio" name="${name}" value="${v}" ${v===sel?'checked':''}> ${esc(l)}</label>`).join('')}</div>`;
}
const radioVal = (m, name) => ($(`input[name="${name}"]:checked`, m) || {}).value;

/* Colecciones vivas (Map) del almacenamiento local */
const M = c => Store.map(c);
Object.defineProperty(S, 'compras', {get: () => M('compras')});
Object.defineProperty(S, 'gastos', {get: () => M('gastos')});
Object.defineProperty(S, 'provs', {get: () => M('proveedores')});
Object.defineProperty(S, 'dia', {get: () => Store.get('dias', fechaCaja())});

/* Productos: el catálogo vive en "productos" y la existencia se calcula sumando
   los movimientos de cada equipo ("stock"), así dos equipos nunca se pisan. */
let _prods = new Map(), prodsDirty = true;
function rebuildProds(){
  const st = new Map();
  for (const s of M('stock').values()){ const a = st.get(s.p) || {e:0, v:0}; a.e += num(s.e); a.v += num(s.v); st.set(s.p, a); }
  const m = new Map();
  for (const [id, p] of M('productos')){ const a = st.get(id) || {e:0, v:0}; m.set(id, {...p, id, existencia:r3(a.e), vendidos:r3(a.v)}); }
  _prods = m; prodsDirty = false;
}
Object.defineProperty(S, 'prods', {get(){ if (prodsDirty) rebuildProds(); return _prods; }});

/* ================= modelo ================= */
const margenObj = cat => { const m = S.cfg.margenes && S.cfg.margenes[cat]; return (m !== undefined && m !== '' ? num(m) : num(S.cfg.margen||25)) / 100; };
const sugerido = (costo, cat) => { const m = Math.min(0.9, margenObj(cat)); return costo > 0 ? Math.ceil(costo/(1-m)*2)/2 : 0; };
const margenDe = (precio, costo) => precio > 0 ? (precio - costo)/precio : null;
const mgClass = (m, cat) => { if (m === null) return ''; const o = margenObj(cat); return m < o - 0.05 ? 'bad' : m < o ? 'warn' : 'ok'; };
const P = {
  all(){ return [...S.prods.values()]; },
  byCode(code){ const c = String(code).trim(); if (!c) return null; const p = S.prods.get(safeId(c)); if (p && p.codigo === c) return p; return P.all().find(x => x.codigo === c) || null; },
  search(q, lim=12){ const t = norm(q); if (!t) return []; const words = t.split(/\s+/); return P.all().filter(p => { const h = norm(p.nombre + ' ' + (p.codigo||'') + ' ' + (p.categoria||'')); return words.every(w => h.includes(w)); }).sort((a,b) => (b.vendidos||0)-(a.vendidos||0)).slice(0,lim); },
  save(p){ const {existencia, vendidos, ...doc} = p; doc.actualizado = new Date().toISOString(); Store.put('productos', doc.id, doc); prodsDirty = true; },
  remove(id){ Store.del('productos', id); prodsDirty = true; },
  addStock(pid, de, dv=0){ if (!pid || (!de && !dv)) return; const key = pid+'~'+DEV; const cur = Store.get('stock', key) || {p:pid, e:0, v:0}; Store.put('stock', key, {p:pid, e:r3(num(cur.e)+de), v:r3(num(cur.v)+dv)}); prodsDirty = true; },
  setStock(pid, real){ const p = S.prods.get(pid); const cur = p ? num(p.existencia) : 0; P.addStock(pid, r3(real - cur)); },
  cats(){ return [...new Set(P.all().map(p => (p.categoria||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es')); },
  provNames(){ return [...new Set([...[...S.provs.values()].map(p=>p.nombre), ...P.all().map(p => (p.proveedor||'').trim())].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es')); },
  low(p){ return num(p.minimo) > 0 && num(p.existencia) <= num(p.minimo); },
  costoRef(p){ return num(p.ultCosto) || num(p.costo); }
};
/* Productos preparados (llevan receta) y cajas que se abren en piezas sueltas */
const esPrep = p => !!(p && p.tipo === 'prep' && Array.isArray(p.receta) && p.receta.length);
function costoPrep(p){ return r2((p.receta||[]).reduce((a,r)=>{ const c = S.prods.get(r.p); return a + (c ? P.costoRef(c) : 0)*num(r.q); },0) + (p.extras||[]).reduce((a,x)=>a+num(x.c),0)); }
function dispPrep(p){ let m = Infinity; for (const r of (p.receta||[])){ const c = S.prods.get(r.p); if (!c) return 0; if (num(r.q) > 0) m = Math.min(m, Math.floor(num(c.existencia)/num(r.q) + 1e-9)); } return m === Infinity ? 0 : Math.max(0, m); }
// cajas que se abren en este producto (puede haber varias: cajetilla de 20, de 14, cartón…), la más chica primero
const cajasDe = pid => P.all().filter(b => b.abre && b.abre.p === pid && num(b.abre.n) > 0 && b.id !== pid).sort((a,b) => num(a.abre.n) - num(b.abre.n));
const cajaDe = pid => cajasDe(pid)[0];
/* Abre las cajas necesarias (y si hace falta, las cajas de esas cajas) para tener 'need' de pid */
function asegurar(pid, need, auto = true, seen = new Set()){
  seen = new Set(seen).add(pid); let k0 = 0;
  for (const b0 of cajasDe(pid)){
    if (seen.has(b0.id)) continue;
    const falta = need - num(S.prods.get(pid)?.existencia); if (falta <= 1e-9) break;
    const k = Math.ceil(falta / num(b0.abre.n) - 1e-9);
    asegurar(b0.id, k, auto, seen);
    k0 += desarmar(S.prods.get(b0.id), k, auto);
  }
  return k0;
}
/* Abre k cajas en piezas sueltas: sale de la caja, entra al suelto con su costo por pieza */
function desarmar(box, k=1, auto=false){
  const n = num(box?.abre?.n), s = box && S.prods.get(box.abre.p); if (!s || n <= 0) return 0;
  k = Math.min(Math.floor(k), Math.floor(num(box.existencia) + 1e-9)); if (k <= 0) return 0;
  const cu = Math.round(P.costoRef(box)/n*10000)/10000, pzas = r3(k*n), ex = Math.max(0, num(s.existencia));
  const prom = ex > 0 && num(s.costo) > 0 ? (ex*num(s.costo) + pzas*cu)/(ex + pzas) : cu;
  P.addStock(box.id, -k); P.addStock(s.id, pzas);
  if (cu > 0) P.save({...s, costo:Math.round(prom*10000)/10000, ultCosto:cu});
  editDia(d => { d.conv = [...(d.conv||[]), {id:uid(), t:new Date().toISOString(), b:box.id, bn:box.nombre, s:s.id, sn:s.nombre, k, n, cu, e:empOf(box), auto:auto?1:0}]; });
  bit('inv', `Abrió ${k} × "${box.nombre}" en ${qtyFmt(pzas, s.unidad)} de "${s.nombre}" (${money(cu)} por pieza)${auto?' · automático al vender':''}`);
  return k;
}
/* Cajas cuyo costo subió desde que se fijó el precio de la pieza suelta */
function sueltosPorSubir(){ return P.all().filter(b => b.abre && S.prods.get(b.abre.p) && num(b.abre.cRef) > 0 && P.costoRef(b) > num(b.abre.cRef) + 0.005); }
function precioSugSuelto(b){ const sp = S.prods.get(b.abre.p); return Math.ceil(num(sp.precio) * P.costoRef(b) / num(b.abre.cRef) * 2) / 2; }
function sugerirSueltos(list){
  list = (list || sueltosPorSubir()).filter(b => b && b.abre && S.prods.get(b.abre.p) && num(b.abre.cRef) > 0 && P.costoRef(b) > num(b.abre.cRef) + 0.005);
  if (!list.length || !admin()) return false;
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Subió el costo</div><h2>¿Subir el precio de las piezas sueltas?</h2><div class="muted small">El costo de ${list.length>1?'estas cajas':'esta caja'} subió desde que pusiste el precio de la pieza suelta. El precio sugerido conserva tu margen.</div></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="tablewrap"><table><thead><tr><th>Producto suelto</th><th class="r">Costo de la caja</th><th class="r">Precio actual</th><th class="r">Nuevo precio</th></tr></thead><tbody>
      ${list.map(b => { const sp = S.prods.get(b.abre.p), a = num(b.abre.cRef), c = P.costoRef(b), n = num(b.abre.n); return `<tr><td><b>${esc(sp.nombre)}</b><div class="muted small">${n} por ${esc(b.nombre)}</div></td>
        <td class="r num">${money(a)} → <b>${money(c)}</b><div class="small" style="color:var(--bad)">+${Math.round((c/a-1)*100)}% · ${money(c/n)} por pieza</div></td><td class="r num">${money(sp.precio)}<div class="muted small">margen ahora ${pct(margenDe(num(sp.precio), c/n))}</div></td>
        <td class="r"><input type="number" data-sug="${esc(b.id)}" value="${precioSugSuelto(b)}" min="0" step="any" inputmode="decimal" style="width:96px;text-align:right"></td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="modal-f"><button class="btn" data-close>Después</button><button class="btn" id="sgMant">Mantener precios</button><button class="btn primary" id="sgOk">Aplicar nuevos precios</button></div>`, {wide:true});
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  const fija = b => P.save({...b, abre:{...b.abre, cRef:P.costoRef(b)}});
  $('#sgMant', m).onclick = () => { for (const b of list){ fija(b); bit('prod', `Mantuvo el precio de "${S.prods.get(b.abre.p)?.nombre}" aunque la caja subió a ${money(P.costoRef(b))}`); } closeModal(); toast('Precios sin cambio'); renderAll(); };
  $('#sgOk', m).onclick = () => { for (const b of list){ const sp = S.prods.get(b.abre.p), v = r2(num($(`[data-sug="${CSS.escape(b.id)}"]`, m).value));
      if (v > 0 && v !== num(sp.precio)){ P.save({...sp, precio:v}); bit('prod', `Subió el precio de "${sp.nombre}" (pieza suelta): ${money(num(sp.precio))} → ${money(v)} porque la caja subió a ${money(P.costoRef(b))}`, {imp:true, k:'precio'}); }
      fija(b); }
    closeModal(); toast('Precios actualizados'); renderAll(); };
  return true;
}
function saveDoc(coll, obj){ Store.put(coll, obj.id, obj); }
function delDoc(coll, id){ Store.del(coll, id); }
function saveCfg(){ Store.put('config', 'tienda', S.cfg); }
/* Día de la caja: un turno abierto sigue abierto aunque cambie la fecha o se apague el equipo,
   hasta que se haga su corte. Mientras tanto, ventas y movimientos se suman a ese turno. */
function fechaCaja(){
  if (S.fcSel){ if (Store.get('dias', S.fcSel)?.turno?.abierto) return S.fcSel; S.fcSel = null; }
  if (Store.get('dias', S.hoy)?.turno?.abierto) return S.hoy;
  let f = null; for (const [k, d] of M('dias')) if (k < S.hoy && d?.turno?.abierto && (!f || k > f)) f = k;
  return f || S.hoy;
}
/* Turnos de otros días que quedaron abiertos sin corte (p. ej. si ya se abrió otro hoy) */
function turnosSinCorte(){ const fc = fechaCaja(); return [...M('dias')].filter(([k, d]) => k !== fc && k <= S.hoy && d?.turno?.abierto).sort((a,b)=>a[0].localeCompare(b[0])); }
function avisoCaja(){
  const fc = fechaCaja(), tu = turnoAbierto(); let h = '';
  if (S.fcSel && tu) h += `<div class="banner warn"><p>Estás en el <b>turno ${tu.num} del ${fechaCorta(fc)}</b>, que quedó sin corte. Haz su corte en <b>Caja y corte</b>; lo que vendas ahora se sumaría a ese turno.</p><button class="btn sm" id="fcVolver">Volver al turno de hoy</button></div>`;
  else if (tu && fc !== S.hoy) h += `<div class="banner"><p><b>La caja sigue abierta desde el ${fechaCorta(fc)}</b> (turno ${tu.num}, desde las ${hhmm(tu.inicio)}). Las ventas se suman a ese turno hasta que hagas el corte.</p></div>`;
  if (admin() && !S.fcSel) for (const [f, d] of turnosSinCorte()) h += `<div class="banner warn"><p>Quedó <b>sin corte el turno ${d.turno.num} del ${fechaCorta(f)}</b> (abierto desde las ${hhmm(d.turno.inicio)}, vendido ${money(datosCorte(f, d.turno.num)?.total || 0)}).</p><button class="btn sm" data-fcsel="${f}">Hacer su corte</button></div>`;
  return h;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-fcsel]'); if (b){ S.fcSel = b.dataset.fcsel; bit('caja', `Retomó el turno sin corte del ${fechaCorta(S.fcSel)} para cerrarlo`); showView('caja'); renderAll(); return; }
  if (e.target.closest('#fcVolver')){ S.fcSel = null; renderAll(); }
});
function blankDia(){ return {fecha:fechaCaja(), turno:null, movs:[], cortes:[], entradas:[], ajustes:[]}; }
function editDia(fn){ const f = fechaCaja(); const d = structuredClone(Store.get('dias', f) || blankDia()); d.fecha = f; for (const k of ['movs','cortes','entradas','ajustes','conv']) if (!Array.isArray(d[k])) d[k] = []; fn(d); Store.put('dias', f, d); }
function ticketsDe(a, b){ const out = [], can = M('cancelaciones'); for (const c of M('tickets').values()){ if (c.fecha < a || c.fecha > b) continue; for (const t of (c.tickets||[])){ const k = can.get(t.id); out.push(k ? {...t, fecha:c.fecha, x:1, xt:k.xt} : {...t, fecha:c.fecha}); } } return out.sort((x,y)=>x.t.localeCompare(y.t)); }
function todayTickets(){ const f = fechaCaja(); return ticketsDe(f, f); }
function turnoAbierto(){ return S.dia && S.dia.turno && S.dia.turno.abierto ? S.dia.turno : null; }
function salidaCaja(monto, concepto, emp, k){ const tu = turnoAbierto(); if (!tu) return false; bit('caja', `Sacó ${money(r2(monto))} de la caja: ${concepto}`); editDia(d => d.movs.push({id:uid(), t:new Date().toISOString(), tu:tu.num, tipo:'salida', monto:r2(monto), concepto, modo:S.modo, ...(emp ? {e:emp} : {}), ...(k ? {k} : {})})); return true; }
/* Desglose por empresa de un grupo de tickets y movimientos de caja */
function porEmpresa(tickets, movs=[]){
  const out = {};
  for (const id of EMP_IDS){
    const ok = tickets.filter(t => !t.x && empId(t.e) === id);
    const by = m => r2(ok.filter(t => t.pago === m).reduce((a,t)=>a+t.total,0));
    const mv = tipo => r2(movs.filter(m => m.tipo === tipo && m.e && (m.e === 'ambas' ? true : empId(m.e) === id)).reduce((a,m)=>a+(m.e==='ambas'?m.monto/2:m.monto),0));
    const ef = by('efectivo'), ta = by('tarjeta'), tr = by('transferencia');
    out[id] = {tickets: ok.length, ef, ta, tr, total: r2(ef+ta+tr), costo: r2(ok.reduce((a,t)=>a+t.costo,0)), sal: mv('salida'), ent: mv('entrada')};
  }
  return out;
}
function resumenTurno(tu){
  const tk = todayTickets().filter(t => t.tu === tu.num);
  const ok = tk.filter(t => !t.x);
  const by = m => r2(ok.filter(t => t.pago === m).reduce((a,t)=>a+t.total,0));
  const movs = (S.dia?.movs||[]).filter(m => m.tu === tu.num);
  const ent = r2(movs.filter(m=>m.tipo==='entrada').reduce((a,m)=>a+m.monto,0));
  const sal = r2(movs.filter(m=>m.tipo==='salida').reduce((a,m)=>a+m.monto,0));
  const ef = by('efectivo'), ta = by('tarjeta'), tr = by('transferencia');
  const ventas = new Set(ok.map(t => t.g || t.id)).size;
  return { tickets: ok.length, ventas, cancelados: tk.length-ok.length, total: r2(ef+ta+tr), ef, ta, tr, ent, sal, fondo: num(tu.fondo), esperado: r2(num(tu.fondo)+ef+ent-sal), utilidad: r2(ok.reduce((a,t)=>a+t.total-t.costo,0)), movs, pe: porEmpresa(tk, movs) };
}
function precioLinea(p, q){
  const may = num(p.precioMay) > 0 && (S.mayTicket || (num(p.minMay) > 0 && q >= num(p.minMay)));
  return { precio: may ? num(p.precioMay) : num(p.precio), may };
}
/* Mezcla del día cuando dos equipos lo cambiaron a la vez */
Sync.merge = (coll, local, remote) => {
  if (coll !== 'dias') return null;
  const out = {...remote, ...local};
  for (const k of ['movs','cortes','entradas','ajustes','conv']){ const m = new Map(); for (const x of (remote[k]||[])) m.set(x.id, x); for (const x of (local[k]||[])) m.set(x.id, x); out[k] = [...m.values()].sort((a,b)=>String(a.t||a.fin||'').localeCompare(String(b.t||b.fin||''))); }
  const lt = local.turno, rt = remote.turno;
  if (lt && rt){ out.turno = rt.num > lt.num ? rt : (rt.num === lt.num && !rt.abierto ? rt : lt); } else out.turno = lt || rt || null;
  return out;
};

/* ================= carrito ================= */
function saveCart(){ ls.set('pos_carrito', {cart:S.cart, may:S.mayTicket}); }
/* ===== existencias en la venta: no se vende lo que no hay ===== */
// cuánto de cada producto usa un carrito (los preparados usan sus ingredientes)
function usoCarrito(cart){
  const u = new Map(), add = (pid, q) => u.set(pid, r3((u.get(pid)||0) + q));
  for (const l of cart){ if (l.snap) continue; const p = S.prods.get(l.id); if (!p) continue;
    if (esPrep(p)) for (const r of p.receta) add(r.p, num(r.q)*l.q); else add(p.id, l.q); }
  return u;
}
// lo que se puede vender de un producto: lo suelto más las cajas cerradas que se abren solas
// lo que se puede vender de un producto: lo suelto (si está en negativo, se descuenta) más las cajas cerradas que se abren solas
function dispVenta(pid, u = new Map(), seen = null){
  const p = S.prods.get(pid); if (!p) return 0;
  const root = !seen; seen = new Set(seen || []).add(pid);
  let tot = num(p.existencia) - (root ? 0 : (u.get(pid)||0));
  for (const b of cajasDe(pid)) if (!seen.has(b.id)) tot += Math.floor(Math.max(0, dispVenta(b.id, u, seen)) + 1e-9) * num(b.abre.n);
  return r3(root ? Math.max(0, tot) : tot);
}
// productos que el administrador autorizó vender sin existencia en la venta en curso
S.autEx = new Set();
function faltantes(cart){ const u = usoCarrito(cart), out = [];
  for (const [pid, q] of u){ if (S.autEx.has(pid)) continue; const hay = dispVenta(pid, u); if (q > hay + 1e-9) out.push({p:S.prods.get(pid), q, hay}); } return out; }
function avisaFalta(f, p, retry){
  const x = f[0]; S.ult = {id:(p || x.p).id, bloq:1}; S.pendAut = {f, retry};
  toast(`Sin existencia: ${x.p.nombre} (hay ${qtyFmt(x.hay, x.p.unidad)} en el sistema)`); errBeep(); renderCart();
}
// ¿cabe el carrito nuevo? solo revisa lo que usa el producto que se está agregando
function revisaExist(nuevo, p, retry){
  if (!p || p.id === 'varios') return true;
  const usa = usoCarrito([{id:p.id, q:1}]), f = faltantes(nuevo).filter(x => usa.has(x.p.id));
  if (!f.length) return true; avisaFalta(f, p, retry); return false;
}
/* Vender sin existencia: el administrador directo con motivo, la caja con su PIN */
async function autorizarSinExist(){
  const pa = S.pendAut; if (!pa) return;
  const lista = pa.f.map(x => `<b>${esc(x.p.nombre)}</b> (hay ${qtyFmt(x.hay, x.p.unidad)} en el sistema)`).join(', ');
  const r = await pedirPin({titulo:'Vender sin existencia', texto:`${lista}. La existencia quedará en negativo; después ajusta el inventario. Queda registrado en el Historial.`, motivo:true, accion:'vender sin existencia', boton:'Autorizar', ph:'Ej. llegó mercancía que no se ha capturado'});
  if (!r) return;
  for (const x of pa.f){ S.autEx.add(x.p.id); bit('venta', `Autorizó vender "${x.p.nombre}" sin existencia (había ${qtyFmt(x.hay, x.p.unidad)} en el sistema)`, {imp:true, k:'sinexist', motivo:r.motivo, aut:!admin()}); }
  S.pendAut = null; if (S.ult) S.ult = {id:S.ult.id};
  toast('Autorizado para esta venta'); if (pa.retry) pa.retry(); else renderCart();
}
document.addEventListener('click', e => { if (e.target.closest('#btnAutEx')) autorizarSinExist(); });
// venta promedio por día de los últimos 30 días (o desde la primera venta, si la tienda lleva menos); cuenta lo usado en preparados
function ventaDiaria(pid){
  let q = 0, ini = S.hoy; for (const c of M('tickets').values()) if (c.fecha && c.fecha < ini) ini = c.fecha;
  const desde = ini > addDays(S.hoy, -29) ? ini : addDays(S.hoy, -29), nd = Math.round((parseYmd(S.hoy) - parseYmd(desde))/864e5) + 1;
  for (const t of ticketsDe(desde, S.hoy)){ if (t.x) continue;
    for (const i of t.items){ if (i.v) continue; if (i.p === pid) q += num(i.q); else if (i.rc) for (const c of i.rc) if (c.p === pid) q += num(c.q); } }
  return q / nd;
}
function renderStock(){
  const box = $('#stockBox'); if (!box) return;
  const p = S.ult && S.prods.get(S.ult.id);
  if (!S.cart.length && !(S.ult && S.ult.bloq)) S.autEx.clear();
  if (!p || (!S.ult.bloq && !S.cart.some(l => l.id === p.id && !l.snap))){ box.hidden = true; return; }
  const u = usoCarrito(S.cart), prep = esPrep(p), un = p.unidad;
  const quedan = prep ? Math.max(0, Math.min(...p.receta.map(r => num(r.q) > 0 ? Math.floor((dispVenta(r.p, u) - (u.get(r.p)||0))/num(r.q) + 1e-9) : Infinity)))
    : Math.max(0, r3(dispVenta(p.id, u) - (u.get(p.id)||0)));
  const enVenta = S.cart.filter(l => l.id === p.id && !l.snap).reduce((a,l)=>a+l.q, 0);
  const hay = prep ? r3(quedan + enVenta) : dispVenta(p.id), nCajas = prep ? 0 : cajasDe(p.id).reduce((a,x) => a + Math.max(0, Math.floor(num(x.existencia))), 0);
  const vd = ventaDiaria(p.id), dias = vd > 0 ? quedan / vd : null;
  const aut = !S.ult.bloq && (S.autEx.has(p.id) || (prep && p.receta.some(r => S.autEx.has(r.p))));
  const nivel = aut ? 'warn' : S.ult.bloq || quedan <= 0 ? 'bad' : dias !== null && dias < 7 ? 'warn' : 'ok';
  const dTxt = d => d < 1 ? 'menos de 1 día' : `unos ${Math.floor(d)} día${Math.floor(d)>1?'s':''}`;
  const msg = aut ? `<b>Se vende sin existencia (autorizado).</b> Ajusta el inventario de este producto.`
    : S.ult.bloq ? `<b>No se puede vender más:</b> ${quedan > 0 ? 'solo quedan '+qtyFmt(quedan, un) : 'ya no hay en el sistema'}. Si sí hay en el anaquel, el administrador puede autorizar la venta. <button class="btn sm" id="btnAutEx" style="margin-left:6px">${admin() ? 'Vender sin existencia' : 'Autorizar con PIN'}</button>`
    : quedan <= 0 ? `<b>Es lo último que hay.</b> Avisa para resurtir.`
    : dias !== null && dias < 7 ? `<b>⚠ Alcanza para ${dTxt(dias)}</b> (se venden ${qtyFmt(r2(vd), un)} al día). Avisa para resurtir.`
    : dias !== null ? `Alcanza para ${dTxt(dias)}.` : 'Sin ventas en los últimos 30 días.';
  box.className = 'stockbox ' + nivel; box.hidden = false;
  box.innerHTML = `<div class="spread"><b class="small" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.nombre)}</b>
      <span class="mono small">${prep ? 'Alcanza para' : 'Existencia'} <b>${qtyFmt(hay, un)}</b>${nCajas > 0 ? ` <span class="muted">(con ${nCajas} caja${nCajas>1?'s':''})</span>` : ''}${!prep && num(p.existencia) < 0 ? ` <span class="chip bad">sueltos en ${qtyFmt(num(p.existencia), un)}</span>` : ''} · quedan <b>${qtyFmt(quedan, un)}</b></span></div>
    <div class="small">${msg}</div>`;
}
function errBeep(){ try { actx = actx || new (window.AudioContext||window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 220; g.gain.value = 0.06; o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.25); } catch {} }
function addToCart(p, q){
  if (!p) return;
  const line = S.cart.find(l => l.id === p.id && p.unidad !== 'kg' && !l.snap);
  const nuevo = line ? S.cart.map(l => l === line ? {...l, q:r3(l.q + q)} : l) : [...S.cart, {id:p.id, q:r3(q)}];
  if (!revisaExist(nuevo, p, () => addToCart(p, q))) return;
  S.ult = {id:p.id};
  if (line) line.q = r3(line.q + q); else S.cart.push({id:p.id, q:r3(q)});
  saveCart(); renderCart(); beep();
  const last = $('#lines').lastElementChild; if (last && !line) last.scrollIntoView({block:'nearest'});
}
let actx = null;
function beep(){ try { actx = actx || new (window.AudioContext||window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 1350; g.gain.value = 0.04; o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.06); } catch {} }
function cartLines(){
  return S.cart.map(l => { const p = l.snap || S.prods.get(l.id); if (!p) return null; const {precio, may} = l.snap ? {precio:num(l.snap.precio), may:false} : l.pr != null ? {precio:num(l.pr), may:false} : precioLinea(p, l.q); return { ...l, p, precio, may, pe: l.pr != null, imp: r2(precio*l.q), e: multi() ? empOf(p) : 'e1' }; }).filter(Boolean);
}
function cartTotal(){ return r2(cartLines().reduce((a,l)=>a+l.imp,0)); }
function renderCart(){
  if (!admin() && S.mayTicket) S.mayTicket = false;
  const L = cartLines(); const box = $('#lines');
  if (!L.length) box.innerHTML = `<div class="empty"><strong>Sin productos</strong>Escanea un código o toca un producto para empezar.</div>`;
  else box.innerHTML = L.map((l,i) => `
    <div class="line">
      <div class="nm"><span class="ln">${i+1}</span>${esc(l.p.nombre)} ${l.may?'<span class="chip acc">mayoreo</span>':''}${l.pe?'<span class="chip warn">precio cambiado</span>':''}${l.snap?'<span class="chip warn">sin registrar</span>':''}
        <div class="meta">${esc(l.p.codigo||'sin código')} ${empChip(l.e)}</div></div>
      <div class="qty">
        ${l.p.unidad==='kg' ? `<button data-gr="${i}" aria-label="Cambiar kilos" style="width:auto;padding:0 8px;font-family:var(--f-mono)">${qtyFmt(l.q,'kg')}</button>`
          : `<button data-dec="${i}" aria-label="Quitar uno">−</button><input type="number" data-q="${i}" value="${l.q}" min="0" step="1" aria-label="Cantidad"><button data-inc="${i}" aria-label="Agregar uno">+</button>`}
      </div>
      ${l.snap ? `<span class="pu">${money(l.precio)}</span>` : `<button class="pu" data-pr="${i}" title="Cambiar precio">${money(l.precio)}${l.p.unidad==='kg'?'<small>/kg</small>':''}</button>`}
      <div class="tot">${money(l.imp)}</div>
      <button class="x" data-del="${i}" aria-label="Quitar producto">✕</button>
    </div>`).join('');
  const n = L.reduce((a,l)=>a+(l.p.unidad==='kg'?1:l.q),0);
  $('#cartTotal').textContent = money(cartTotal());
  $('#artCount').textContent = `${r3(n)} ${n===1?'artículo':'artículos'}`;
  $('#folioLbl').textContent = multi() ? `Venta ${new Set(todayTickets().map(t => t.g || t.id)).size+1} · ${fechaCaja()}` : `Folio ${todayTickets().length+1} · ${fechaCaja()}`;
  // si la venta trae productos de las dos empresas, se ve cuánto es de cada una
  const sub = {}; for (const l of L) sub[l.e] = r2((sub[l.e]||0) + l.imp);
  const ce = $('#cartEmp'), ks = EMP_IDS.filter(id => id in sub);
  ce.hidden = !(multi() && ks.length > 1);
  if (!ce.hidden) ce.innerHTML = ks.map(id => `<div><span>${empChip(id)} ${esc(empNom(id))}</span><span class="mono">${money(sub[id])}</span></div>`).join('');
  $('#mayBox').hidden = !admin();
  $('#mayTicket').checked = S.mayTicket;
  $('#btnCobrar').disabled = !L.length;
  renderStock();
}
function lineaDesc(i){ const l = S.cart[i]; const p = l && (l.snap || S.prods.get(l.id)); if (!p) return null;
  const pr = l.snap ? num(l.snap.precio) : l.pr != null ? num(l.pr) : precioLinea(p, l.q).precio; return {n:p.nombre, q:l.q, u:p.unidad, pr, imp:r2(pr*l.q)}; }
function bitQuita(i, q){ const d = lineaDesc(i); if (!d) return; const qq = q ?? d.q;
  bit('venta', `Quitó ${qtyFmt(qq, d.u)} de "${d.n}" de la venta en curso (${money(r2(d.pr*qq))})`, {k:'quita', imp:!admin()}); }
$('#lines').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.inc){ const l = S.cart[+b.dataset.inc]; if (!l.snap){ const p = S.prods.get(l.id); if (!revisaExist(S.cart.map(x => x === l ? {...x, q:x.q+1} : x), p, () => { l.q++; S.ult = {id:l.id}; saveCart(); renderCart(); })) return; S.ult = {id:l.id}; } l.q++; }
  else if (b.dataset.dec){ const l = S.cart[+b.dataset.dec]; bitQuita(+b.dataset.dec, 1); l.q = Math.max(0, l.q-1); if (!l.q) S.cart.splice(+b.dataset.dec,1); }
  else if (b.dataset.del){ bitQuita(+b.dataset.del); S.cart.splice(+b.dataset.del,1); }
  else if (b.dataset.gr){ const i = +b.dataset.gr; const p = S.prods.get(S.cart[i].id); if (p) granelModal(p, i); return; }
  else if (b.dataset.pr){ cambiarPrecio(+b.dataset.pr); return; }
  saveCart(); renderCart();
});
$('#lines').addEventListener('change', e => {
  const i = e.target.dataset.q; if (i === undefined) return;
  const q = Math.max(0, Math.round(num(e.target.value)));
  if (S.cart[+i] && q < S.cart[+i].q) bitQuita(+i, r3(S.cart[+i].q - q));
  const l = S.cart[+i];
  if (l && q > l.q && !l.snap && !revisaExist(S.cart.map(x => x === l ? {...x, q} : x), S.prods.get(l.id), () => { l.q = q; S.ult = {id:l.id}; saveCart(); renderCart(); })){ renderCart(); return; }
  if (l && !l.snap) S.ult = {id:l.id};
  if (!q) S.cart.splice(+i,1); else S.cart[+i].q = q;
  saveCart(); renderCart();
});
/* Cambiar el precio de un producto desde la venta: el administrador directo, la caja con PIN */
async function cambiarPrecio(i){
  const l = S.cart[i]; const p = l && S.prods.get(l.id); if (!p) return;
  if (!admin()){
    const r = await pedirPin({titulo:'Cambiar precio', texto:`Para cambiar el precio de <b>${esc(p.nombre)}</b> se necesita el PIN del administrador.`, accion:'cambiar un precio en la caja', boton:'Continuar'});
    if (!r) return;
  }
  const ant = l.pr != null ? num(l.pr) : precioLinea(p, l.q).precio;
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Cambiar precio</div><h2>${esc(p.nombre)}</h2><div class="muted small">Precio actual ${money(num(p.precio))}${p.unidad==='kg'?' por kilo':''}${num(p.precioMay)>0?' · mayoreo '+money(num(p.precioMay)):''}</div></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="stack">
      <label class="field"><span>Nuevo precio${p.unidad==='kg'?' por kilo':''}</span><input type="number" id="npPrecio" min="0" step="any" inputmode="decimal" value="${ant}" style="font-size:1.4rem;font-family:var(--f-mono)"></label>
      <div class="stack" style="gap:6px" role="radiogroup">
        <label class="switch"><input type="radio" name="npAlc" value="venta" checked> Solo en esta venta</label>
        <label class="switch"><input type="radio" name="npAlc" value="prod"> Cambiar también el precio del producto (de aquí en adelante)</label>
      </div>
      <div class="small muted" id="npInfo"></div>
    </div>
    <div class="modal-f"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="npOk">Guardar precio</button></div>`);
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  const inp = $('#npPrecio', m); setTimeout(() => { inp.focus(); inp.select(); }, 30);
  const info = () => { const v = num(inp.value), c = P.costoRef(p); $('#npInfo', m).innerHTML = v > 0 && c > 0 ? `Costo ${money(c)} · ${v < c ? '<b style="color:var(--bad)">por debajo del costo</b>' : 'margen '+Math.round((v-c)/v*100)+'%'}` : ''; };
  inp.oninput = info; info();
  const ok = () => {
    const v = r2(num(inp.value)); if (!(v > 0)){ inp.focus(); return; }
    const soloVenta = radioVal(m, 'npAlc') === 'venta';
    const quien = admin() ? '' : ' (autorizado con PIN en la caja)';
    if (soloVenta){
      S.cart[i].pr = v;
      bit('venta', `Cambió el precio de "${p.nombre}" solo en la venta en curso: ${money(ant)} → ${money(v)}${quien}`, {imp:true, k:'precio', ...(admin()?{}:{aut:'admin (PIN)'})});
    } else {
      const ex = S.prods.get(p.id); const np = {...ex, precio:v, actualizado:new Date().toISOString()};
      P.save(np); delete S.cart[i].pr;
      bit('prod', `Cambió el precio de "${p.nombre}" desde la caja: ${money(num(ex.precio))} → ${money(v)}${quien}`, {imp:true, k:'precio', ...(admin()?{}:{aut:'admin (PIN)'})});
    }
    closeModal(); saveCart(); renderCart(); if (!soloVenta) renderAll(); toast('Precio actualizado'); focusScan();
  };
  $('#npOk', m).onclick = ok;
  m.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON'){ e.preventDefault(); ok(); } });
}
$('#mayTicket').addEventListener('change', e => { S.mayTicket = e.target.checked; saveCart(); renderCart(); });
$('#btnVaciar').addEventListener('click', () => { if (!S.cart.length) return;
  bit('venta', `Vació la venta en curso: ${S.cart.length} productos por ${money(cartTotal())}`, {k:'quita', imp:!admin()}); S.cart = []; S.mayTicket = false; saveCart(); renderCart(); focusScan(); });
$('#btnCobrar').addEventListener('click', () => cobrarModal());

/* ================= escaneo ================= */
let scanSel = 0, scanResults = [];
const isTouch = () => matchMedia('(pointer: coarse)').matches;
function focusScan(){ if (S.view === 'vender' && !$('#modalRoot').firstChild && !isTouch()) $('#scan').focus(); }
function pickProduct(p, q=1){
  $('#scan').value = ''; $('#scanMsg').innerHTML = ''; scanResults = [];
  if (p.unidad === 'kg') granelModal(p); else addToCart(p, q);
}
function handleScan(rawIn){
  const raw = (rawIn ?? $('#scan').value).trim();
  if (!raw){ if (S.cart.length) cobrarModal(); return; }
  let q = 1, code = raw;
  const m = raw.match(/^(\d+(?:\.\d+)?)\s*\*\s*(.+)$/);
  if (m){ q = num(m[1]) || 1; code = m[2].trim(); }
  const p = P.byCode(code);
  if (p) return pickProduct(p, q);
  if (rawIn === undefined && scanResults.length) return pickProduct(scanResults[scanSel] || scanResults[0], q);
  const r = P.search(code); if (r.length === 1 && rawIn === undefined) return pickProduct(r[0], q);
  if (/^[0-9A-Za-z\-]{4,}$/.test(code)){
    $('#scan').value = code;
    $('#scanMsg').innerHTML = `<div class="banner warn" style="margin:8px 0 0"><p>El código <b class="mono">${esc(code)}</b> no está registrado.${admin()?'':' Véndelo como "Varios" y avisa a la encargada para que lo dé de alta.'}</p>
      ${admin()?'<button class="btn primary" id="regNuevo">Registrar producto</button>':''}<button class="btn" id="regVarios">Vender como Varios</button></div>`;
    if (admin()) $('#regNuevo').onclick = () => prodModal({codigo:code}, saved => { $('#scanMsg').innerHTML=''; $('#scan').value=''; if (saved) pickProduct(S.prods.get(saved.id) || saved, q); });
    $('#regVarios').onclick = () => variosModal(code, q);
  }
}
function variosModal(code, q=1){
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Producto sin registrar</div><h2>Vender como Varios</h2><div class="muted small">Queda anotado en el reporte para darlo de alta después.</div></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="fgrid"><label class="field"><span>Qué es</span><input type="text" id="vaNom" placeholder="Ej. Veladora" autofocus></label><label class="field"><span>Precio por pieza</span><input type="number" id="vaPre" min="0" step="any" inputmode="decimal"></label><label class="field"><span>Piezas</span><input type="number" id="vaQ" min="1" step="1" value="${q}"></label></div>
    ${multi()?`<div class="field" style="margin-top:10px"><span>¿De qué empresa es?</span>${empRadios('vaEmp', ls.get('pos_varios_emp') || 'e1')}</div>`:''}
    <div class="modal-f"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="vaOk">Agregar</button></div>`);
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  const ok = () => { const pr = r2(num($('#vaPre',m).value)), qq = Math.max(1, Math.round(num($('#vaQ',m).value))); if (pr <= 0){ $('#vaPre',m).focus(); return; }
    const emp = multi() ? empId(radioVal(m, 'vaEmp')) : 'e1'; if (multi()) ls.set('pos_varios_emp', emp);
    S.cart.push({id:'varios', q:qq, snap:{id:'varios', nombre:'Varios: '+($('#vaNom',m).value.trim()||'sin nombre'), codigo:code||'', precio:pr, costo:0, unidad:'pza', emp}});
    saveCart(); $('#scan').value=''; $('#scanMsg').innerHTML=''; closeModal(); renderCart(); };
  $('#vaOk', m).onclick = ok;
  m.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); ok(); } });
}
$('#scan').addEventListener('keydown', e => {
  if (e.key === 'Enter'){ e.preventDefault(); handleScan(); }
  else if (e.key === 'ArrowDown' && scanResults.length){ e.preventDefault(); scanSel = Math.min(scanResults.length-1, scanSel+1); renderScanResults(); }
  else if (e.key === 'ArrowUp' && scanResults.length){ e.preventDefault(); scanSel = Math.max(0, scanSel-1); renderScanResults(); }
  else if (e.key === 'Escape'){ $('#scan').value=''; $('#scanMsg').innerHTML=''; scanResults=[]; }
});
$('#scan').addEventListener('input', () => {
  const v = $('#scan').value.trim().replace(/^\d+(?:\.\d+)?\s*\*\s*/,'');
  scanSel = 0;
  if (v.length < 2 || /^\d{6,}$/.test(v)){ scanResults = []; $('#scanMsg').innerHTML=''; return; }
  scanResults = P.search(v, 8); renderScanResults();
});
function renderScanResults(){
  if (!scanResults.length){ $('#scanMsg').innerHTML = `<div class="hint">Sin coincidencias.</div>`; return; }
  $('#scanMsg').innerHTML = `<div class="results">${scanResults.map((p,i)=>`<button data-pid="${esc(p.id)}" class="${i===scanSel?'sel':''}"><span>${esc(p.nombre)} <span class="muted small">${esc(p.codigo||'')}</span> ${empChip(p.emp)}</span><span class="mono">${money(p.precio)}${p.unidad==='kg'?'/kg':''}</span></button>`).join('')}</div>`;
}
$('#scanMsg').addEventListener('click', e => { const b = e.target.closest('[data-pid]'); if (b){ const p = S.prods.get(b.dataset.pid); if (p) pickProduct(p); } });

/* Escáner con la cámara (celulares Android y Chrome/Edge con cámara) */
const camOK = 'BarcodeDetector' in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
$('#btnCam').hidden = !camOK;
function camaraModal(onCode){
  let stream = null, stop = false;
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Cámara</div><h2>Apunta al código de barras</h2></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <video class="cam-video" id="camV" playsinline muted></video>
    <p class="muted small" id="camMsg" style="margin-top:8px">Iniciando cámara…</p>
    <div class="modal-f"><button class="btn" data-close>Cerrar</button></div>`, {onClose: () => { stop = true; if (stream) stream.getTracks().forEach(t => t.stop()); }});
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  (async () => {
    try {
      const det = new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf','qr_code']});
      stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});
      const v = $('#camV', m); v.srcObject = stream; await v.play(); $('#camMsg', m).textContent = 'Buscando código…';
      const loop = async () => { if (stop) return; try { const r = await det.detect(v); if (r && r.length){ const code = r[0].rawValue; closeModal(); onCode(code); return; } } catch {} requestAnimationFrame(loop); };
      loop();
    } catch (e) { const el = $('#camMsg', m); if (el) el.textContent = 'No se pudo abrir la cámara. Revisa que la app tenga permiso.'; }
  })();
}
$('#btnCam').onclick = () => camaraModal(code => handleScan(code));

/* ================= catálogo rápido ================= */
function renderChips(){
  const cats = P.cats();
  const chips = [['fav','Favoritos'],['top','Más vendidos'],...cats.map(c=>['c:'+c,c])];
  if (!chips.some(c=>c[0]===S.chip)) S.chip = 'fav';
  $('#chips').innerHTML = chips.map(([k,l]) => `<button data-chip="${esc(k)}" aria-pressed="${k===S.chip}">${esc(l)}</button>`).join('');
}
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-chip]'); if (!b) return; S.chip = b.dataset.chip; renderChips(); renderGrid(); focusScan(); });
function renderGrid(){
  let list = P.all();
  if (S.chip === 'fav'){ const f = list.filter(p=>p.fav); list = f.length ? f : list.sort((a,b)=>(b.vendidos||0)-(a.vendidos||0)); }
  else if (S.chip === 'top') list = list.filter(p=>(p.vendidos||0)>0).sort((a,b)=>(b.vendidos||0)-(a.vendidos||0));
  else if (S.chip.startsWith('c:')) list = list.filter(p => (p.categoria||'') === S.chip.slice(2)).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
  list = list.slice(0, 48);
  if (!S.prods.size){ $('#pgrid').innerHTML = `<div class="empty" style="grid-column:1/-1"><strong>Aún no hay productos</strong>${admin()?'Ve a <a href="#productos">Productos</a> e importa tu Excel, o carga productos de ejemplo para probar.<div style="margin-top:10px"><button class="btn" id="btnEjemplos">Cargar productos de ejemplo</button></div>':'Pide a la encargada que cargue los productos.'}</div>`; const be = $('#btnEjemplos'); if (be) be.onclick = cargarEjemplos; return; }
  if (!list.length){ $('#pgrid').innerHTML = `<div class="empty" style="grid-column:1/-1">Nada en esta sección todavía.</div>`; return; }
  $('#pgrid').innerHTML = list.map(p => `<button class="tile${multi()?' t-'+empOf(p):''}" data-pid="${esc(p.id)}" ${multi()?`title="${esc(empNom(empOf(p)))}"`:''}><span class="n">${esc(p.nombre)}</span><span class="b"><span class="p">${money(p.precio)}${p.unidad==='kg'?'<small>/kg</small>':''}</span>${esPrep(p) ? `<span class="s" title="Alcanzan los ingredientes para ${dispPrep(p)}">prep · ${dispPrep(p)}</span>` : `<span class="s ${P.low(p)?'low':''}">${qtyFmt(num(p.existencia), p.unidad)}</span>`}</span></button>`).join('');
}
$('#pgrid').addEventListener('click', e => { const b = e.target.closest('[data-pid]'); if (!b) return; const p = S.prods.get(b.dataset.pid); if (p) pickProduct(p); });
function cargarEjemplos(){
  const ej = [
    ['7501055300075','Refresco cola 600 ml','Bebidas','pza',13.5,18,24,12,true],
    ['7501055310883','Agua natural 1 L','Bebidas','pza',7,12,30,12,true],
    ['7501000111206','Pan blanco grande','Panadería','pza',38,48,8,4,true],
    ['7501020515343','Leche entera 1 L','Lácteos','pza',23,29,20,10,true],
    ['7501058619525','Huevo blanco 12 pzas','Abarrotes','pza',36,45,10,5,true],
    ['7501011104019','Aceite vegetal 1 L','Abarrotes','pza',34,44,12,6,false],
    ['7501030401018','Papas fritas 45 g','Botanas','pza',12,18,25,10,true],
    ['7501000913213','Galletas marías 170 g','Galletas','pza',11,16,20,8,false],
    ['','Frijol negro a granel','Granos','kg',24,32,25,5,false],
    ['','Azúcar estándar a granel','Granos','kg',22,30,30,5,false],
    ['','Tortillas de maíz','Tortillería','kg',18,24,15,0,true],
    ['7501025403089','Jabón de barra 250 g','Limpieza','pza',14,20,15,6,false]
  ];
  for (const [codigo,nombre,categoria,unidad,costo,precio,ex,minimo,fav] of ej){
    const id = codigo ? safeId(codigo) : 'p'+uid();
    P.save({id, codigo, nombre, categoria, unidad, costo, ultCosto:costo, precio, precioMay:0, minMay:0, minimo, proveedor:'', fav, ejemplo:true});
    P.addStock(id, ex);
  }
  toast('Se cargaron 12 productos de ejemplo. Bórralos desde Productos cuando cargues los tuyos.'); renderAll();
}

/* ================= modales ================= */
let modalClose = null;
function openModal(html, {wide=false, onClose=null}={}){
  if (modalClose){ const cb = modalClose; modalClose = null; try { cb(); } catch {} }
  $('#modalRoot').innerHTML = `<div class="modal-back"><div class="modal ${wide?'wide':''}" role="dialog" aria-modal="true">${html}</div></div>`;
  modalClose = onClose;
  const back = $('#modalRoot .modal-back');
  back.addEventListener('mousedown', e => { if (e.target === back) closeModal(); });
  const f = $('#modalRoot [autofocus]') || (!isTouch() && $('#modalRoot input,#modalRoot button')); if (f) setTimeout(()=>{ f.focus(); if (f.select) try{f.select();}catch{} }, 20);
  return $('#modalRoot .modal');
}
function closeModal(){ const cb = modalClose; modalClose = null; $('#modalRoot').innerHTML = ''; if (cb) cb(); setTimeout(focusScan, 10); }
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#modalRoot').firstChild){ e.preventDefault(); closeModal(); return; }
  if (e.key === 'F2' && S.view === 'vender' && !$('#modalRoot').firstChild){ e.preventDefault(); if (S.cart.length) cobrarModal(); }
});
document.addEventListener('keydown', e => {
  if (S.view !== 'vender' || $('#modalRoot').firstChild) return;
  const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) $('#scan').focus();
});

function granelModal(p, idx){
  const cur = idx !== undefined ? S.cart[idx].q : '';
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Venta a granel</div><h2>${esc(p.nombre)}</h2><div class="mono muted">${money(p.precio)} por kg</div></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="fgrid">
      <label class="field"><span>Kilos</span><input type="number" id="grKg" step="0.001" min="0" inputmode="decimal" value="${cur}" autofocus></label>
      <label class="field"><span>o importe en pesos</span><input type="number" id="grImp" step="0.5" min="0" inputmode="decimal" value="${cur?r2(cur*num(p.precio)):''}"></label>
    </div>
    <div class="quick" style="margin-top:10px">${[0.25,0.5,1,2].map(k=>`<button data-kg="${k}">${k} kg</button>`).join('')}</div>
    <div class="modal-f"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="grOk">${idx!==undefined?'Actualizar':'Agregar'}</button></div>`);
  const kg = $('#grKg', m), imp = $('#grImp', m);
  kg.oninput = () => { imp.value = kg.value ? r2(num(kg.value)*num(p.precio)) : ''; };
  imp.oninput = () => { kg.value = imp.value && num(p.precio) ? r3(num(imp.value)/num(p.precio)) : ''; };
  $$('[data-kg]', m).forEach(b => b.onclick = () => { kg.value = b.dataset.kg; kg.oninput(); });
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  const ok = () => { const q = r3(num(kg.value)); if (q <= 0){ kg.focus(); return; }
    const nuevo = idx !== undefined ? S.cart.map((x,j) => j === idx ? {...x, q} : x) : [...S.cart, {id:p.id, q}];
    if (!revisaExist(nuevo, p, () => { if (idx !== undefined) S.cart[idx].q = q; else S.cart.push({id:p.id, q}); S.ult = {id:p.id}; saveCart(); renderCart(); })){ closeModal(); return; }
    S.ult = {id:p.id};
    if (idx !== undefined) S.cart[idx].q = q; else S.cart.push({id:p.id, q});
    saveCart(); closeModal(); renderCart(); };
  $('#grOk', m).onclick = ok;
  m.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); ok(); } });
}

function cobrarModal(){
  if (!S.cart.length) return;
  if (relojBloquea()) return;
  if (!turnoAbierto()){ toast('Primero abre la caja con el fondo inicial.'); showView('vender'); $('#fondoIni')?.focus(); return; }
  { const f = faltantes(S.cart); if (f.length){ avisaFalta(f, null, cobrarModal); return; } }
  const total = cartTotal();
  let metodo = 'efectivo';
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Cobrar</div><div class="bigtotal">${money(total)}</div>${(() => { const sub = {}; for (const l of cartLines()) sub[l.e] = r2((sub[l.e]||0)+l.imp); const ks = Object.keys(sub); return multi() && ks.length > 1 ? `<div class="small muted">${EMP_IDS.filter(k=>k in sub).map(k => `${esc(empCorto(k))} ${money(sub[k])}`).join(' + ')} · 2 tickets</div>` : ''; })()}</div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="seg" id="metodo" role="group" aria-label="Forma de pago" style="margin-bottom:14px"><button data-m="efectivo" aria-pressed="true">Efectivo</button><button data-m="tarjeta">Tarjeta</button><button data-m="transferencia">Transferencia</button></div>
    <div id="efBox" class="stack">
      <label class="field"><span>Recibido</span><input type="number" id="recibido" min="0" step="any" inputmode="decimal" autofocus style="font-size:1.4rem;font-family:var(--f-mono)"></label>
      <div class="quick">${[['Exacto',total],...[20,50,100,200,500,1000].filter(v=>v>=total).slice(0,4).map(v=>['$'+v,v])].map(([l,v])=>`<button data-rec="${v}">${l}</button>`).join('')}</div>
      <div class="cambio" id="cambioBox"><span>Cambio</span><strong id="cambio">$0.00</strong></div>
    </div>
    <div class="modal-f"><button class="btn" data-close>Regresar</button><button class="btn primary big" id="confirmar">Confirmar venta</button></div>`);
  const rec = $('#recibido', m);
  const upd = () => {
    const box = $('#cambioBox', m);
    if (rec.value === ''){ box.className='cambio'; box.firstElementChild.textContent='Cambio'; $('#cambio',m).textContent = money(0); return; }
    const c = r2(num(rec.value) - total);
    if (c < 0){ box.className='cambio falta'; box.firstElementChild.textContent='Falta'; $('#cambio',m).textContent = money(-c); }
    else { box.className='cambio'; box.firstElementChild.textContent='Cambio'; $('#cambio',m).textContent = money(c); }
  };
  rec.oninput = upd;
  $$('[data-rec]', m).forEach(b => b.onclick = () => { rec.value = b.dataset.rec; upd(); $('#confirmar',m).focus(); });
  $$('#metodo button', m).forEach(b => b.onclick = () => { metodo = b.dataset.m; $$('#metodo button', m).forEach(x => x.setAttribute('aria-pressed', x===b)); $('#efBox', m).hidden = metodo !== 'efectivo'; if (metodo==='efectivo') rec.focus(); else $('#confirmar',m).focus(); });
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  const ok = () => {
    let r = total;
    if (metodo === 'efectivo'){ r = rec.value === '' ? total : num(rec.value); if (r2(r) < total){ rec.focus(); return; } }
    const tk = registrarVenta(metodo, r2(r));
    if (tk){ exitoModal(tk); if (ls.get('auto_print')) imprimirTicket(tk); }
  };
  $('#confirmar', m).onclick = ok;
  m.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON'){ e.preventDefault(); ok(); } });
}
function registrarVenta(pago, recibido){
  const tu = turnoAbierto(); if (!tu) return null;
  const L = cartLines(); if (!L.length) return null;
  { const f = faltantes(S.cart); if (f.length){ closeModal(); avisaFalta(f); return null; } }
  const now = new Date().toISOString();
  const items = L.map(l => ({ p:l.snap?'varios':l.id, c:l.p.codigo||'', n:l.p.nombre, q:l.q, u:l.p.unidad==='kg'?'kg':'pza', pr:l.precio, co: !l.snap && esPrep(l.p) ? costoPrep(l.p) : num(l.p.costo), m:l.may?1:0, imp:l.imp, v:l.snap?1:0, e:l.e, ...(l.pe ? {lp:precioLinea(l.p, l.q).precio} : {}), ...(!l.snap && esPrep(l.p) ? {rc: l.p.receta.map(r => ({p:r.p, q:r3(num(r.q)*l.q)}))} : {}) }));
  const gtotal = r2(items.reduce((a,i)=>a+i.imp,0));
  const rec = pago==='efectivo' ? recibido : gtotal, cam = pago==='efectivo' ? r2(recibido-gtotal) : 0;
  // un ticket por empresa; si hay dos, quedan ligados por "g" y comparten el pago
  const emps = EMP_IDS.filter(id => items.some(i => i.e === id));
  const g = emps.length > 1 ? uid() : null;
  const hoy = todayTickets();
  const nuevos = emps.map(e => {
    const its = items.filter(i => i.e === e).map(({e:_, ...i}) => i);
    const total = r2(its.reduce((a,i)=>a+i.imp,0)), costo = r2(its.reduce((a,i)=>a+i.q*i.co,0));
    const folio = (multi() ? hoy.filter(x => empId(x.e) === e).length : hoy.length) + 1;
    return { id:uid(), f:folio, t:now, tu:tu.num, items:its, total, costo, pago, rec: g ? total : rec, cam: g ? 0 : cam, x:0, eq:DEV, modo:S.modo, e, ...(g ? {g, gn:emps.length, gt:gtotal, grec:rec, gcam:cam} : {}) };
  });
  const fc = fechaCaja(), pre = `${fc}_${DEV}_`;
  const mine = [...M('tickets').entries()].filter(([k]) => k.startsWith(pre)).sort((a,b)=>a[1].n-b[1].n);
  let id, data; const last = mine[mine.length-1];
  if (last && (last[1].tickets||[]).length + nuevos.length <= 80){ id = last[0]; data = {...last[1], tickets:[...(last[1].tickets||[]), ...nuevos]}; }
  else { id = pre + uid(); data = {fecha:fc, n:Date.now(), eq:DEV, tickets:nuevos}; }
  Store.put('tickets', id, data);
  // si no alcanzan las piezas sueltas, se abre una caja automáticamente
  const usa = new Map(); for (const i of items){ if (i.v) continue; for (const c of (i.rc || [{p:i.p, q:i.q}])) usa.set(c.p, r3((usa.get(c.p)||0) + c.q)); }
  for (const [pid, q] of usa) if (cajasDe(pid).length) asegurar(pid, q);
  for (const i of items){ if (i.v) continue; if (i.rc){ for (const c of i.rc) P.addStock(c.p, -c.q, c.q); P.addStock(i.p, 0, i.q); } else P.addStock(i.p, -i.q, i.q); }
  S.cart = []; S.mayTicket = false; S.ult = null; S.pendAut = null; S.autEx.clear(); saveCart();
  renderAll();
  return nuevos.map(t => ({...t, fecha:fc}));
}
/* Datos de cobro de una venta (uno o varios tickets ligados) */
const ventaPago = tk => { const t = tk[0]; return t.g ? {total:t.gt, rec:t.grec, cam:t.gcam, pago:t.pago} : {total:t.total, rec:t.rec, cam:t.cam, pago:t.pago}; };
const grupoDe = t => t.g ? todayTicketsOf(t.fecha).filter(x => x.g === t.g) : [t];
const todayTicketsOf = f => ticketsDe(f || fechaCaja(), f || fechaCaja());
function exitoModal(tk){
  const v = ventaPago(tk);
  const etiqueta = `Venta ${numVenta(tk[0])} registrada`;
  const m = openModal(`
    <div class="stack" style="text-align:center;align-items:center">
      <span class="chip ok">${etiqueta}</span>
      <div class="lbl" style="margin-top:6px">${v.pago==='efectivo'?'Cambio':'Pagado con '+v.pago}</div>
      <div class="bigtotal">${money(v.pago==='efectivo'?v.cam:v.total)}</div>
      <div class="muted small">Total ${money(v.total)}${v.pago==='efectivo'?' · recibido '+money(v.rec):''}</div>
    </div>
    <div class="modal-f" style="justify-content:center"><button class="btn" id="verTk">Ver ticket</button><button class="btn" id="impTk">Imprimir</button><button class="btn primary big" id="nueva" autofocus>Nueva venta</button></div>`);
  $('#nueva', m).onclick = closeModal;
  $('#verTk', m).onclick = () => ticketModal(tk);
  $('#impTk', m).onclick = () => imprimirTicket(tk);
}
/* Número de venta del día (en dos empresas una venta puede ser 2 tickets internos) */
function numVenta(t){
  if (!multi()) return t.f;
  const tk = todayTicketsOf(t.fecha).slice().sort((a,b) => String(a.t).localeCompare(String(b.t)));
  const keys = []; for (const x of tk){ const k = x.g || x.id; if (!keys.includes(k)) keys.push(k); }
  const n = keys.indexOf(t.g || t.id); return n < 0 ? t.f : n + 1;
}
/* Texto del ticket impreso. Con dos empresas se imprime UNO solo, con el nombre de la empresa 1 */
function ticketTexto(tk){
  tk = Array.isArray(tk) ? tk : [tk]; const t = tk[0];
  const W_ = num(S.cfg.ancho) >= 40 ? 42 : 32, line = '-'.repeat(W_);
  const center = s => { s = String(s); const p = Math.max(0, Math.floor((W_-s.length)/2)); return ' '.repeat(p)+s; };
  const lr = (a,b) => { a = String(a); b = String(b); const sp = Math.max(1, W_ - a.length - b.length); return a + ' '.repeat(sp) + b; };
  const d = new Date(t.t);
  const out = [];
  if (multi()){
    const e = empInfo('e1');
    out.push(center(e.nombre || S.cfg.nombre || 'Mi tienda'));
    const dir = e.direccion || S.cfg.direccion, tel = e.telefono || S.cfg.telefono;
    if (dir) out.push(center(dir));
    if (tel) out.push(center('Tel. '+tel));
  } else {
    out.push(center(S.cfg.nombre||'Mi tienda'));
    if (S.cfg.direccion) out.push(center(S.cfg.direccion));
    if (S.cfg.telefono) out.push(center('Tel. '+S.cfg.telefono));
  }
  out.push(line, lr(`Folio ${numVenta(t)}`, `${d.toLocaleDateString('es-MX')} ${hhmm(t.t)}`), line);
  for (const i of tk.flatMap(x => x.items)){ out.push(i.n.slice(0,W_)); out.push(lr(`  ${qtyFmt(i.q,i.u)} x ${money(i.pr)}`, money(i.imp))); }
  const v = ventaPago(tk);
  out.push(line, lr('TOTAL', money(v.total)), lr(`Pago (${v.pago})`, money(v.rec)));
  if (v.pago === 'efectivo') out.push(lr('Cambio', money(v.cam)));
  if (tk.some(x => x.x)) out.push(line, center('*** CANCELADO ***'));
  out.push(line, center(S.cfg.mensaje||''));
  return out.join('\n');
}
function imprimirTicket(tk){
  tk = Array.isArray(tk) ? tk : [tk];
  const ancho = num(S.cfg.ancho) >= 40 ? 80 : 58;
  // cada ticket en su propia hoja: las impresoras de rollo cortan entre uno y otro
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Ticket ${numVenta(tk[0])}</title><style>@page{size:${ancho}mm auto;margin:2mm}body{font:${num(S.cfg.tkLetra)||9.5}px/1.3 Consolas,"Courier New",monospace;margin:0;width:${ancho-6}mm;color:#000}pre{white-space:pre-wrap;margin:0;font:inherit}</style></head><body><pre>${esc(ticketTexto(tk))}</pre></body></html>`;
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const d = f.contentWindow.document; d.open(); d.write(html); d.close();
  setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { toast('No se pudo abrir la impresión.'); } setTimeout(() => f.remove(), 60000); }, 150);
}
function ticketModal(tk){
  tk = Array.isArray(tk) ? tk : [tk];
  const m = openModal(`
    <div class="modal-h"><h2>Ticket ${numVenta(tk[0])}</h2><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="receipt">${esc(ticketTexto(tk))}</div>
    ${tk.length > 1 && admin() ? `<div class="small muted" style="margin-top:8px">Interno: ${tk.map(t => `${empChip(t.e)} folio ${t.f} · ${money(t.total)}`).join(' &nbsp; ')}</div>` : ''}
    <div class="modal-f"><button class="btn" id="dlTk">Imprimir</button><button class="btn primary" data-close>Listo</button></div>`);
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  $('#dlTk', m).onclick = () => imprimirTicket(tk);
}

/* ================= formulario de producto ================= */
/* Qué cambió al editar un producto (para el historial) */
function difProd(a, b, exA, exB){
  const F = [['nombre','nombre'],['codigo','código'],['precio','precio',1],['ultCosto','costo',1],['precioMay','precio mayoreo',1],['minMay','mayoreo desde'],['categoria','categoría'],['unidad','unidad'],['minimo','mínimo'],['proveedor','proveedor']];
  const out = {txt:[], imp:false, precio:false, exis:false};
  for (const [k, lbl, din] of F){
    let x = k === 'ultCosto' ? P.costoRef(a) : a[k], y = b[k];
    const isNum = din || ['minMay','minimo'].includes(k);
    if (isNum){ x = num(x); y = num(y); } else { x = String(x ?? ''); y = String(y ?? ''); }
    if (x === y) continue;
    out.txt.push(`${lbl} ${din ? money(x) : (x === '' ? '(vacío)' : x)} → ${din ? money(y) : (y === '' ? '(vacío)' : y)}`);
    if (din){ out.imp = true; out.precio = true; }
  }
  if (multi() && empOf(a) !== empOf(b)){ out.txt.push(`empresa ${empCorto(empOf(a))} → ${empCorto(empOf(b))}`); out.imp = true; }
  if (r3(num(exA)) !== r3(num(exB))){ out.txt.push(`existencia ${num(exA)} → ${num(exB)}`); out.imp = true; out.exis = true; }
  return out;
}
function prodModal(init={}, done){
  const p = init.id ? {...init} : {codigo:'', nombre:'', categoria:'', unidad:'pza', costo:'', precio:'', precioMay:'', minMay:'', existencia:0, minimo:'', proveedor:'', fav:false, emp:empDefault(), ...init};
  const isNew = !init.id;
  const empAnt = empOf(S.prods.get(p.id) || p);
  const cats = P.cats(), provs = P.provNames();
  const hist = (p.hist||[]).slice().reverse();
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">${isNew?'Nuevo producto':'Editar producto'}</div><h2>${isNew?'Registrar producto':esc(p.nombre)}</h2></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <form id="pf" class="stack" novalidate>
      ${multi()?`<div class="field"><span>Empresa (de qué inventario sale)</span>${empRadios('pf_emp', empOf(p))}<div class="small" id="pf_empnote" style="color:var(--warn)"></div></div>`:''}
      <div class="fgrid">
        <label class="field" style="grid-column:1/-1"><span>Nombre</span><input type="text" id="pf_nombre" value="${esc(p.nombre)}" ${p.codigo&&isNew?'autofocus':''} required></label>
        <label class="field"><span>Código de barras</span><div class="row" style="flex-wrap:nowrap;gap:6px"><input type="text" id="pf_codigo" value="${esc(p.codigo)}" placeholder="Escanéalo aquí" ${!p.codigo&&isNew?'autofocus':''}>${camOK?'<button type="button" class="btn sm" id="pf_cam" aria-label="Escanear con la cámara">📷</button>':''}</div></label>
        <label class="field"><span>Categoría</span><input type="text" id="pf_cat" value="${esc(p.categoria)}" list="pf_cats" autocomplete="off"></label>
        <label class="field"><span>Se vende por</span><select id="pf_unidad"><option value="pza" ${p.unidad!=='kg'?'selected':''}>Pieza</option><option value="kg" ${p.unidad==='kg'?'selected':''}>Kilo (granel)</option></select></label>
        <label class="field"><span>Proveedor principal</span><input type="text" id="pf_prov" value="${esc(p.proveedor||'')}" list="pf_provs" autocomplete="off"></label>
      </div>
      <datalist id="pf_cats">${cats.map(c=>`<option value="${esc(c)}">`).join('')}</datalist>
      <datalist id="pf_provs">${provs.map(c=>`<option value="${esc(c)}">`).join('')}</datalist>
      <div class="fgrid">
        <label class="field"><span>Costo por pieza</span><input type="number" id="pf_costo" value="${esc(P.costoRef(p)||p.costo)}" min="0" step="any" inputmode="decimal"></label>
        <label class="field"><span>Precio de venta</span><input type="number" id="pf_precio" value="${esc(p.precio)}" min="0" step="any" inputmode="decimal"></label>
        <label class="field"><span>Precio mayoreo</span><input type="number" id="pf_may" value="${esc(p.precioMay||'')}" min="0" step="any" inputmode="decimal"></label>
        <label class="field"><span>Mayoreo desde (pzas)</span><input type="number" id="pf_minmay" value="${esc(p.minMay||'')}" min="0" step="1"></label>
      </div>
      <div class="row small"><span id="pf_margen" class="muted"></span><button type="button" class="btn sm" id="pf_sug" hidden></button></div>
      <div class="fgrid" id="pf_exBox">
        <label class="field"><span>Existencia</span><input type="number" id="pf_exist" value="${esc(p.existencia??0)}" step="any" inputmode="decimal"></label>
        <label class="field"><span>Mínimo para resurtir</span><input type="number" id="pf_min" value="${esc(p.minimo||'')}" min="0" step="any"></label>
      </div>
      <label class="switch"><input type="checkbox" id="pf_fav" ${p.fav?'checked':''}> Mostrar en Favoritos de la caja</label>
      <div class="pf-sec stack">
        <label class="switch"><input type="checkbox" id="pf_prep" ${esPrep(p)?'checked':''}> Producto preparado: se arma con otros productos (ej. sopa preparada)</label>
        <div id="pf_recBox" class="stack" hidden>
          <div class="lbl">Ingredientes · se descuentan del inventario al vender</div>
          <div id="pf_recRows" class="stack" style="gap:6px"></div>
          <div><button type="button" class="btn sm" id="pf_recAdd">+ Agregar ingrediente</button></div>
          <div class="lbl">Otros costos por pieza · agua, hechura, desechables…</div>
          <div id="pf_extRows" class="stack" style="gap:6px"></div>
          <div><button type="button" class="btn sm" id="pf_extAdd">+ Agregar costo</button></div>
          <div class="sum"><span>Ingredientes</span><span class="num" id="pf_cIng">—</span><span>Otros costos</span><span class="num" id="pf_cExt">—</span><span class="tot">Costo total por pieza</span><span class="num tot" id="pf_cTot">—</span></div>
          <div class="row" style="align-items:flex-end"><label class="field" style="max-width:150px"><span>Margen que quieres %</span><input type="number" id="pf_mg" min="0" max="90" step="1" value="${Math.round((num(p.mgPrep)||margenObj(p.categoria))*100)}"></label><button type="button" class="btn" id="pf_mgOk">Calcular precio</button><span class="muted small" id="pf_mgTxt"></span></div>
        </div>
      </div>
      <div class="pf-sec stack" id="pf_abreSec">
        <label class="switch"><input type="checkbox" id="pf_abreOn" ${p.abre?'checked':''}> Se abre en piezas sueltas (ej. cajetilla → cigarros sueltos)</label>
        <div id="pf_abreBox" class="fgrid" hidden>
          <label class="field"><span>Piezas que trae</span><input type="number" id="pf_abreN" min="2" step="1" value="${esc(p.abre?.n||'')}" placeholder="20"></label>
          <label class="field" style="grid-column:span 2"><span>Producto suelto</span><select id="pf_abreP"><option value="__new">＋ Crear nuevo producto suelto</option>${P.all().filter(x => x.id !== p.id && !esPrep(x)).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es')).map(x=>`<option value="${esc(x.id)}" ${p.abre?.p===x.id?'selected':''}>${esc(x.nombre)}</option>`).join('')}</select></label>
          <label class="field" id="pf_abreNomBox" style="grid-column:span 2"><span>Nombre del producto suelto</span><input type="text" id="pf_abreNom" placeholder="Ej. Cigarro Marca X suelto"></label>
          <label class="field" id="pf_abrePrBox"><span>Precio de venta por pieza suelta</span><input type="number" id="pf_abrePr" min="0" step="any" inputmode="decimal"></label>
          <div class="muted small" id="pf_abreTxt" style="grid-column:1/-1"></div>
        </div>
      </div>
      ${hist.length?`<div class="stack" style="gap:6px"><div class="lbl">Últimas compras</div><div class="tablewrap"><table><thead><tr><th>Fecha</th><th>Proveedor</th><th class="r">Costo por pieza</th></tr></thead><tbody>${hist.map(h=>`<tr><td>${fechaCorta(h.f)}</td><td>${esc(h.prov||'—')}</td><td class="r num">${money(h.c)}</td></tr>`).join('')}</tbody></table></div></div>`:''}
      <div class="small" id="pf_err" role="alert" style="color:var(--bad)"></div>
      <div class="modal-f" style="justify-content:space-between">
        <div id="pf_delbox">${isNew?'':'<button type="button" class="btn danger" id="pf_del">Eliminar</button>'}</div>
        <div class="row"><button type="button" class="btn" data-close>Cancelar</button><button type="submit" class="btn primary">Guardar</button></div>
      </div>
    </form>`, {wide: hist.length > 0 || esPrep(p)});
  const marg = () => { const c = num($('#pf_costo',m).value), pr = num($('#pf_precio',m).value), cat = $('#pf_cat',m).value.trim(); const mg = margenDe(pr, c);
    $('#pf_margen',m).innerHTML = c>0 && pr>0 ? `Ganas <b>${money(pr-c)}</b> por ${$('#pf_unidad',m).value==='kg'?'kilo':'pieza'} · margen <span class="mg ${mgClass(mg,cat)}">${pct(mg)}</span> (objetivo ${Math.round(margenObj(cat)*100)}%)` : 'Pon costo y precio para ver tu margen.';
    const sg = sugerido(c, cat); const b = $('#pf_sug',m); b.hidden = !(c>0) || sg === pr; b.textContent = `Usar precio sugerido ${money(sg)}`; b.onclick = () => { $('#pf_precio',m).value = sg; marg(); }; };
  ['#pf_costo','#pf_precio','#pf_unidad','#pf_cat'].forEach(s => $(s,m).addEventListener('input', marg)); marg();
  if (multi() && !isNew) $$('input[name="pf_emp"]', m).forEach(r => r.addEventListener('change', () => { const v = radioVal(m,'pf_emp'); $('#pf_empnote',m).textContent = v !== empAnt ? `Las ${qtyFmt(num(p.existencia),p.unidad)} que hay pasarán al inventario de ${empNom(v)}. Las ventas y compras anteriores se quedan en ${empNom(empAnt)}.` : ''; }));
  $$('[data-close]', m).forEach(b => b.onclick = () => { closeModal(); done && done(null); });
  $('#pf_codigo', m).addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); $('#pf_nombre',m).focus(); } });
  const pc = $('#pf_cam', m); if (pc) pc.onclick = () => {
    // guarda lo escrito, abre cámara y regresa al formulario con el código
    const snap = {...p, id:p.id, nombre:$('#pf_nombre',m).value, categoria:$('#pf_cat',m).value, unidad:$('#pf_unidad',m).value, proveedor:$('#pf_prov',m).value, costo:$('#pf_costo',m).value, ultCosto:0, precio:$('#pf_precio',m).value, precioMay:$('#pf_may',m).value, minMay:$('#pf_minmay',m).value, existencia:$('#pf_exist',m).value, minimo:$('#pf_min',m).value, fav:$('#pf_fav',m).checked, emp: multi() ? empId(radioVal(m,'pf_emp')) : p.emp};
    camaraModal(code => prodModal(isNew ? {...snap, id:undefined, codigo:code} : {...snap, codigo:code}, done));
  };
  // ---- preparado: receta y costos extra ----
  const opts = P.all().filter(x => x.id !== p.id && !esPrep(x)).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
  let rec = (p.receta||[]).map(r => ({...r})), ext = (p.extras||[]).map(x => ({...x}));
  if (!ext.length) ext = [{n:'Agua', c:''}, {n:'Hechura (mano de obra)', c:''}, {n:'Desechables (vaso, cuchara, tapa)', c:''}];
  const costoRec = () => ({ing: r2(rec.reduce((a,r)=>{ const c = S.prods.get(r.p); return a + (c ? P.costoRef(c) : 0)*num(r.q); },0)), ext: r2(ext.reduce((a,x)=>a+num(x.c),0))});
  const prepOn = () => $('#pf_prep', m).checked;
  const recCalc = () => { const c = costoRec(), tot = r2(c.ing + c.ext); $('#pf_cIng',m).textContent = money(c.ing); $('#pf_cExt',m).textContent = money(c.ext); $('#pf_cTot',m).textContent = money(tot);
    if (prepOn()){ $('#pf_costo',m).value = tot; marg(); }
    $$('[data-rc]', m).forEach(el => { const r = rec[+el.dataset.rc]; const c = r && S.prods.get(r.p); el.textContent = c ? money(P.costoRef(c)*num(r.q)) : ''; }); };
  const recRender = () => {
    $('#pf_recRows',m).innerHTML = rec.length ? rec.map((r,i) => { const c = S.prods.get(r.p); return `<div class="row" style="flex-wrap:nowrap;gap:6px">
      <select data-rp="${i}" style="flex:1;min-width:0"><option value="">Elige un producto…</option>${opts.map(x=>`<option value="${esc(x.id)}" ${x.id===r.p?'selected':''}>${esc(x.nombre)}${x.unidad==='kg'?' (kg)':''}</option>`).join('')}</select>
      <input type="number" data-rq="${i}" value="${esc(r.q??'')}" min="0" step="any" inputmode="decimal" style="width:84px" placeholder="${c?.unidad==='kg'?'kg':'cant.'}" aria-label="Cantidad">
      <span class="muted small" style="width:28px">${c?.unidad==='kg'?'kg':'pza'}</span><span class="num small" data-rc="${i}" style="width:64px;text-align:right"></span>
      <button type="button" class="btn ghost sm" data-rx="${i}" aria-label="Quitar ingrediente">✕</button></div>`; }).join('') : '<p class="muted small">Agrega la sopa, el limón, la salsa… Usa fracciones: medio limón = 0.5, si se vende por kilo pon los kilos (0.03).</p>';
    $('#pf_extRows',m).innerHTML = ext.map((x,i) => `<div class="row" style="flex-wrap:nowrap;gap:6px"><input type="text" data-en="${i}" value="${esc(x.n)}" style="flex:1;min-width:0" aria-label="Concepto"><input type="number" data-ec="${i}" value="${esc(x.c??'')}" min="0" step="any" inputmode="decimal" style="width:96px" placeholder="$" aria-label="Costo"><button type="button" class="btn ghost sm" data-ex="${i}" aria-label="Quitar costo">✕</button></div>`).join('');
    recCalc(); };
  const recBox = $('#pf_recBox', m);
  recBox.addEventListener('input', e => { const t = e.target, d = t.dataset;
    if (d.rq !== undefined) rec[+d.rq].q = t.value; else if (d.en !== undefined) ext[+d.en].n = t.value; else if (d.ec !== undefined) ext[+d.ec].c = t.value; recCalc(); });
  recBox.addEventListener('change', e => { const d = e.target.dataset; if (d.rp !== undefined){ rec[+d.rp].p = e.target.value; recRender(); } });
  recBox.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.rx !== undefined){ rec.splice(+d.rx, 1); recRender(); } else if (d.ex !== undefined){ ext.splice(+d.ex, 1); recRender(); } });
  $('#pf_recAdd', m).onclick = () => { rec.push({p:'', q:1}); recRender(); };
  $('#pf_extAdd', m).onclick = () => { ext.push({n:'', c:''}); recRender(); $(`[data-en="${ext.length-1}"]`, m)?.focus(); };
  $('#pf_mgOk', m).onclick = () => { const c = num($('#pf_costo',m).value), mg = Math.min(90, Math.max(0, num($('#pf_mg',m).value)))/100; if (!(c > 0)){ toast('Primero agrega ingredientes o costos.'); return; }
    const pr = Math.ceil(c/(1-mg)*2)/2; $('#pf_precio',m).value = pr; $('#pf_mgTxt',m).textContent = `Precio ${money(pr)} · ganas ${money(pr-c)} por pieza`; marg(); };
  const prepToggle = () => { const on = prepOn(); recBox.hidden = !on; $('#pf_exBox',m).hidden = on; $('#pf_costo',m).readOnly = on; $('#pf_abreSec',m).hidden = on;
    if (on){ $('#pf_unidad',m).value = 'pza'; recRender(); } };
  $('#pf_prep', m).addEventListener('change', prepToggle); prepToggle();
  // ---- caja que se abre en piezas sueltas ----
  const abreUpd = () => { const on = $('#pf_abreOn',m).checked; $('#pf_abreBox',m).hidden = !on; if (!on) return;
    const nuevo = $('#pf_abreP',m).value === '__new'; $('#pf_abreNomBox',m).hidden = !nuevo;
    const sel = $('#pf_abreP',m).value; if (sel !== abreSelAnt){ abreSelAnt = sel; const sp = S.prods.get(sel); $('#pf_abrePr',m).value = sp ? num(sp.precio) || '' : ''; }
    const n = num($('#pf_abreN',m).value), c = num($('#pf_costo',m).value), nom = $('#pf_nombre',m).value.trim() || 'este producto';
    $('#pf_abreTxt',m).innerHTML = n >= 2 ? `Al abrir 1 ${esc(nom)} entran <b>${n}</b> piezas ${nuevo?`al producto nuevo <b>${esc($('#pf_abreNom',m).value.trim() || nom+' suelto')}</b>`:'al producto suelto'}${c>0?` con costo de <b>${money(c/n)}</b> cada una`:''}.${num($('#pf_abrePr',m).value)>0 && c>0 ? ` Vendida a ${money(num($('#pf_abrePr',m).value))} ganas ${money(num($('#pf_abrePr',m).value)-c/n)} por pieza (margen ${pct(margenDe(num($('#pf_abrePr',m).value), c/n))}).`:''}` : 'Escribe cuántas piezas trae.'; };
  let abreSelAnt = null;
  ['#pf_abreOn','#pf_abreN','#pf_abreP','#pf_abrePr','#pf_abreNom','#pf_costo','#pf_nombre'].forEach(sel => $(sel,m).addEventListener('input', abreUpd)); $('#pf_abreOn',m).addEventListener('change', abreUpd); abreUpd();
  const del = $('#pf_del', m);
  if (del) del.onclick = () => {
    $('#pf_delbox', m).innerHTML = `<div class="confirmrow"><span class="small">¿Eliminar este producto?</span><button type="button" class="btn danger solid" id="pf_delok">Sí, eliminar</button><button type="button" class="btn" id="pf_delno">No</button></div>`;
    $('#pf_delok', m).onclick = () => { bit('prod', `Eliminó el producto "${p.nombre}"${p.codigo?' ('+p.codigo+')':''} con existencia de ${qtyFmt(num(p.existencia), p.unidad)}`, {imp:true}); P.remove(p.id); closeModal(); toast('Producto eliminado'); renderAll(); done && done(null); };
    $('#pf_delno', m).onclick = () => { $('#pf_delbox', m).innerHTML = '<button type="button" class="btn danger" id="pf_del2">Eliminar</button>'; $('#pf_del2', m).onclick = del.onclick; };
  };
  $('#pf', m).addEventListener('submit', e => {
    e.preventDefault();
    const nombre = $('#pf_nombre',m).value.trim(), codigo = $('#pf_codigo',m).value.trim(), precio = num($('#pf_precio',m).value);
    const err = $('#pf_err', m);
    if (!nombre){ err.textContent = 'Escribe el nombre del producto.'; $('#pf_nombre',m).focus(); return; }
    if (precio <= 0){ err.textContent = 'Pon el precio de venta.'; $('#pf_precio',m).focus(); return; }
    if (codigo){ const other = P.byCode(codigo); if (other && other.id !== p.id){ err.textContent = `Ese código ya es de "${other.nombre}"${multi()?` (${empNom(empOf(other))})`:''}. Un mismo código solo puede estar en una empresa.`; return; } }
    const prep = prepOn(); const recOk = rec.filter(r => r.p && num(r.q) > 0).map(r => ({p:r.p, q:r3(num(r.q))}));
    if (prep && !recOk.length){ err.textContent = 'Agrega al menos un ingrediente con su cantidad.'; return; }
    const abreOn = !prep && $('#pf_abreOn',m).checked, abreN = Math.floor(num($('#pf_abreN',m).value)), abreSel = $('#pf_abreP',m).value;
    if (abreOn && abreN < 2){ err.textContent = 'Escribe cuántas piezas trae la caja (2 o más).'; $('#pf_abreN',m).focus(); return; }
    if (abreOn && !(num($('#pf_abrePr',m).value) > 0)){ err.textContent = 'Pon el precio de la pieza suelta.'; $('#pf_abrePr',m).focus(); return; }
    let id = p.id;
    if (!id) { id = codigo ? safeId(codigo) : 'p'+uid(); if (S.prods.has(id)) id = 'p'+uid(); }
    const costo = num($('#pf_costo',m).value); const prev = S.prods.get(id) || {};
    const np = { ...prev, id, codigo, nombre, categoria:$('#pf_cat',m).value.trim(), unidad:$('#pf_unidad',m).value, proveedor:$('#pf_prov',m).value.trim(),
      costo: costo !== P.costoRef(prev) ? costo : num(prev.costo), ultCosto: costo, precio, precioMay:num($('#pf_may',m).value), minMay:num($('#pf_minmay',m).value),
      minimo:num($('#pf_min',m).value), fav:$('#pf_fav',m).checked, emp: multi() ? empId(radioVal(m,'pf_emp')) : empOf(prev.id ? prev : p) };
    delete np.ejemplo;
    if (prep){ np.tipo = 'prep'; np.receta = recOk; np.extras = ext.filter(x => (x.n||'').trim() && num(x.c) > 0).map(x => ({n:x.n.trim(), c:r2(num(x.c))})); np.mgPrep = num($('#pf_mg',m).value)/100; np.costo = np.ultCosto = costoPrep(np); np.unidad = 'pza'; np.minimo = 0; delete np.abre; }
    else { delete np.tipo; delete np.receta; delete np.extras; delete np.mgPrep; }
    if (abreOn){
      let sid = abreSel;
      if (sid === '__new'){ sid = 'p'+uid(); const cu = costo > 0 ? Math.round(costo/abreN*10000)/10000 : 0;
        P.save({id:sid, codigo:'', nombre:$('#pf_abreNom',m).value.trim() || `${nombre} suelto`, categoria:np.categoria, unidad:'pza', proveedor:np.proveedor, costo:cu, ultCosto:cu, precio:r2(num($('#pf_abrePr',m).value)), precioMay:0, minMay:0, minimo:0, fav:true, emp:np.emp});
        bit('prod', `Dio de alta "${$('#pf_abreNom',m).value.trim() || nombre+' suelto'}" para vender por pieza (${abreN} por caja de "${nombre}") a ${money(num($('#pf_abrePr',m).value))}`); }
      else { const sp = S.prods.get(sid), prS = r2(num($('#pf_abrePr',m).value));
        if (sp && num(sp.precio) !== prS){ P.save({...sp, precio:prS}); bit('prod', `Cambió el precio de "${sp.nombre}" (pieza suelta): ${money(num(sp.precio))} → ${money(prS)}`, {imp:true, k:'precio'}); } }
      // costo de la caja con el que se fijó el precio suelto: si sube, se sugerirá subir el precio
      np.abre = {p:sid, n:abreN, cRef: costo > 0 ? costo : P.costoRef(prev)};
    } else if (!prep) delete np.abre;
    const nuevaEx = prep ? num(prev.existencia) : r3(num($('#pf_exist',m).value)); const exAnt = num(prev.existencia);
    P.save(np); if (nuevaEx !== exAnt) P.addStock(id, r3(nuevaEx - exAnt));
    if (prep && JSON.stringify(prev.receta||[]) !== JSON.stringify(np.receta)) bit('prod', `${isNew?'Creó':'Cambió'} la receta de "${nombre}": ${np.receta.map(r => `${r3(r.q)} ${S.prods.get(r.p)?.nombre||'?'}`).join(', ')}${np.extras.length?' + '+np.extras.map(x=>`${x.n} ${money(x.c)}`).join(', '):''} · costo ${money(np.costo)}`);
    if (isNew) bit('prod', `Dio de alta "${nombre}"${codigo?' ('+codigo+')':''}: precio ${money(precio)}, costo ${money(costo)}, existencia ${qtyFmt(nuevaEx, np.unidad)}${multi()?' · '+empCorto(np.emp):''}`);
    else { const ch = difProd(prev, np, exAnt, nuevaEx); if (ch.txt.length) bit(ch.exis ? 'inv' : 'prod', `Modificó "${nombre}": ${ch.txt.join('; ')}`, {imp: ch.imp, k: ch.precio ? 'precio' : ch.exis ? 'ajuste' : ''}); }
    closeModal(); toast(isNew?'Producto registrado':'Cambios guardados'); renderAll(); done && done(np);
  });
}

/* ================= caja y corte ================= */
function renderCajaCerrada(){
  const box = $('#cajaCerrada');
  if (turnoAbierto()){ box.innerHTML = avisoCaja(); return; }
  const n = (S.dia?.cortes||[]).length;
  box.innerHTML = `<div class="banner warn"><p><b>La caja está cerrada.</b> ${n?'Ya se hizo '+n+' corte'+(n>1?'s':'')+' hoy. Abre otro turno para seguir vendiendo.':'Ábrela con el dinero que hay en el cajón para empezar a vender.'}</p>
    <label class="row small" style="gap:6px">Fondo <input type="number" id="fondoIni" value="${num(S.cfg.fondo)}" min="0" step="any" style="width:110px;font-family:var(--f-mono)" aria-label="Fondo inicial"></label>
    <button class="btn primary" id="btnAbrir">Abrir caja</button></div>`;
  $('#btnAbrir').onclick = () => abrirCaja(num($('#fondoIni').value));
  $('#fondoIni').onkeydown = e => { if (e.key === 'Enter') abrirCaja(num($('#fondoIni').value)); };
}
function abrirCaja(fondo){
  if (relojBloquea()) return;
  editDia(d => { const nn = Math.max(d.turno?.num||0, ...(d.cortes||[]).map(c=>c.tu||0)) + 1; d.turno = {num:nn, inicio:new Date().toISOString(), fondo:r2(fondo), abierto:1, eq:DEV}; bit('caja', `Abrió caja (turno ${nn}) con fondo de ${money(r2(fondo))}`); });
  toast('Caja abierta'); renderAll(); focusScan();
}
function renderCaja(){
  const tu = turnoAbierto(), cols = $('#cajaCols');
  if (!tu){
    cols.innerHTML = avisoCaja() + `<div class="card stack"><h3>Caja cerrada</h3><p class="muted">Abre un turno para registrar ventas y movimientos de efectivo.</p>
      <div class="row"><label class="field" style="max-width:180px"><span>Fondo inicial</span><input type="number" id="fondoIni2" value="${num(S.cfg.fondo)}" min="0" step="any"></label><button class="btn primary" id="btnAbrir2" style="align-self:flex-end">Abrir caja</button></div></div>` + (admin()?cortesCard():'');
    $('#btnAbrir2').onclick = () => abrirCaja(num($('#fondoIni2').value));
  } else {
    const r = resumenTurno(tu);
    const resumen = admin() ? `
      <div class="card stack">
        <div class="spread"><h3>Turno ${tu.num}</h3><span class="chip ok">Abierta desde ${fechaCaja()!==S.hoy?fechaCorta(fechaCaja())+' ':''}${hhmm(tu.inicio)}</span></div>
        <div class="sum">
          <span>Fondo inicial</span><span class="num">${money(r.fondo)}</span>
          <span>Ventas en efectivo</span><span class="num">${money(r.ef)}</span>
          <span>Entradas de efectivo</span><span class="num">${money(r.ent)}</span>
          <span>Salidas de efectivo</span><span class="num">−${money(r.sal)}</span>
          <span class="tot">Debe haber en el cajón</span><span class="num tot">${money(r.esperado)}</span>
        </div>
        <div class="sum muted small">
          <span>Ventas con tarjeta</span><span class="num">${money(r.ta)}</span>
          <span>Ventas por transferencia</span><span class="num">${money(r.tr)}</span>
          <span>Total vendido (${r.ventas} ventas)</span><span class="num">${money(r.total)}</span>
        </div>
        ${multi() ? empDesglose(r.pe) : ''}
      </div>` : `
      <div class="card stack">
        <div class="spread"><h3>Turno ${tu.num}</h3><span class="chip ok">Abierta desde ${fechaCaja()!==S.hoy?fechaCorta(fechaCaja())+' ':''}${hhmm(tu.inicio)}</span></div>
        <div class="sum"><span>Ventas registradas</span><span class="num">${r.ventas}</span><span>Fondo con el que abriste</span><span class="num">${money(r.fondo)}</span></div>
      </div>`;
    cols.innerHTML = avisoCaja() + resumen + `
      <div class="card stack">
        <h3>Meter o sacar efectivo</h3>
        <p class="muted small">Por ejemplo: pago a un repartidor, cambio que trajeron, un retiro.</p>
        <div class="seg" id="movTipo" role="group"><button data-t="salida" aria-pressed="true">Salida</button><button data-t="entrada">Entrada</button></div>
        <div class="fgrid"><label class="field"><span>Monto</span><input type="number" id="movMonto" min="0" step="any" inputmode="decimal"></label><label class="field"><span>Concepto</span><input type="text" id="movConc" placeholder="Pago al de los refrescos"></label>
          ${multi()?`<label class="field"><span>Es de</span><select id="movEmp"><option value="">La caja en general</option>${EMP_IDS.map(id=>`<option value="${id}">${esc(empNom(id))}</option>`).join('')}<option value="ambas">Las dos (mitad y mitad)</option></select></label>`:''}</div>
        <div class="row"><button class="btn" id="movOk">Registrar</button></div>
        ${r.movs.length?`<div class="tablewrap"><table><tbody>${r.movs.map(mv=>`<tr><td class="mono">${hhmm(mv.t)}</td><td>${esc(mv.concepto||'')} ${mv.e==='ambas'&&multi()?'<span class="chip">las dos</span>':mv.e?empChip(mv.e):''}</td><td class="r num dif ${mv.tipo==='salida'?'neg':'pos'}">${mv.tipo==='salida'?'−':'+'}${money(mv.monto)}</td></tr>`).join('')}</tbody></table></div>`:''}
      </div>
      <div class="card stack">
        <h3>Hacer corte</h3>
        ${admin()?'':'<p class="muted small">Cuenta todo el efectivo del cajón, incluido el fondo, y escribe el total.</p>'}
        <label class="field"><span>Efectivo contado en el cajón</span><input type="number" id="corteCont" min="0" step="any" inputmode="decimal" style="font-family:var(--f-mono);font-size:1.2rem"></label>
        ${admin()?'<div class="cambio" id="corteDif"><span>Diferencia</span><strong>—</strong></div>':''}
        <label class="field"><span>Nota (opcional)</span><input type="text" id="corteNota"></label>
        <div id="corteBox"><button class="btn primary" id="corteOk">Cerrar turno</button></div>
      </div>` + (admin()?cortesCard():'');
    let tipo = 'salida';
    $$('#movTipo button').forEach(b => b.onclick = () => { tipo = b.dataset.t; $$('#movTipo button').forEach(x=>x.setAttribute('aria-pressed', x===b)); });
    $('#movOk').onclick = () => {
      const monto = r2(num($('#movMonto').value)); if (monto <= 0){ $('#movMonto').focus(); return; }
      const concepto = $('#movConc').value.trim() || (tipo==='salida'?'Salida':'Entrada');
      const me = $('#movEmp') ? $('#movEmp').value : '';
      editDia(d => d.movs.push({id:uid(), t:new Date().toISOString(), tu:tu.num, tipo, monto, concepto, modo:S.modo, ...(me ? {e:me} : {})}));
      bit('caja', `${tipo==='salida'?'Sacó':'Metió'} ${money(monto)} ${tipo==='salida'?'de':'a'} la caja: ${concepto}`, {imp: tipo==='salida' && !admin()});
      toast('Movimiento registrado'); renderCaja();
    };
    const cont = $('#corteCont');
    if (admin()) cont.oninput = () => { const box = $('#corteDif'); if (cont.value===''){ box.className='cambio'; box.lastElementChild.textContent='—'; box.firstElementChild.textContent='Diferencia'; return; }
      const dif = r2(num(cont.value) - r.esperado); box.className = 'cambio' + (dif<0?' falta':''); box.firstElementChild.textContent = dif<0?'Faltante':dif>0?'Sobrante':'Cuadra exacto'; box.lastElementChild.textContent = money(Math.abs(dif)); };
    $('#corteOk').onclick = () => {
      if (cont.value === ''){ cont.focus(); toast('Escribe cuánto efectivo contaste.'); return; }
      $('#corteBox').innerHTML = `<div class="confirmrow"><span class="small">¿Cerrar el turno ${tu.num}?</span><button class="btn primary" id="corteSi">Sí, cerrar</button><button class="btn" id="corteNo">No</button></div>`;
      $('#corteNo').onclick = () => renderCaja();
      $('#corteSi').onclick = () => {
        const rr = resumenTurno(tu), contado = r2(num(cont.value));
        editDia(d => { d.cortes.push({id:uid(), tu:tu.num, inicio:tu.inicio, fin:new Date().toISOString(), fondo:rr.fondo, ef:rr.ef, ta:rr.ta, tr:rr.tr, ent:rr.ent, sal:rr.sal, esperado:rr.esperado, contado, dif:r2(contado-rr.esperado), tickets:rr.ventas, cancelados:rr.cancelados, total:rr.total, utilidad:rr.utilidad, nota:$('#corteNota').value.trim(), ciego: admin()?0:1, ...(multi() ? {pe:rr.pe} : {})}); d.turno = {...d.turno, abierto:0}; });
        { const dd = r2(contado - rr.esperado); bit('caja', `Cerró el turno ${tu.num}: debía haber ${money(rr.esperado)}, se contó ${money(contado)} (${dd===0?'cuadró exacto':dd<0?'faltante de '+money(-dd):'sobrante de '+money(dd)})`, {imp: dd !== 0, k: dd !== 0 ? 'cortedif' : ''}); }
        renderCaja(); renderAll();
        if (admin()) { toast('Corte guardado'); return; }
        const mm = openModal(`<div class="stack" style="text-align:center;align-items:center"><span class="chip ok">Corte guardado</span><h2>Turno ${tu.num} cerrado</h2><p class="muted">Entrega el efectivo y la nota a la encargada.</p></div><div class="modal-f" style="justify-content:center"><button class="btn primary" id="okCorte" autofocus>Listo</button></div>`);
        $('#okCorte', mm).onclick = closeModal;
      };
    };
  }
  if (admin()) renderCortesLista();
  renderVentasHoy();
}
/* Tabla de cuánto del cajón y de lo cobrado es de cada empresa */
function empDesglose(pe){
  if (!pe) return '';
  const neto = x => r2(x.ef + x.ent - x.sal);
  return `<div class="stack" style="gap:6px"><div class="lbl">Por empresa</div><div class="tablewrap"><table><thead><tr><th>Empresa</th><th class="r">Efectivo</th><th class="r">Tarjeta</th><th class="r">Transf.</th><th class="r">Vendido</th><th class="r" title="Entradas menos salidas de caja asignadas a la empresa">Mov. de caja</th><th class="r" title="Efectivo de ventas más entradas menos salidas">Efectivo que le toca</th></tr></thead><tbody>
    ${EMP_IDS.map(id => { const x = pe[id] || {ef:0,ta:0,tr:0,total:0,ent:0,sal:0}; const mv = r2(x.ent - x.sal); return `<tr><td>${empChip(id)}</td><td class="r num">${money(x.ef)}</td><td class="r num">${money(x.ta)}</td><td class="r num">${money(x.tr)}</td><td class="r num"><b>${money(x.total)}</b></td><td class="r num">${mv?(mv>0?'+':'−')+money(Math.abs(mv)):'—'}</td><td class="r num"><b>${money(neto(x))}</b></td></tr>`; }).join('')}
    </tbody></table></div><p class="muted small">El fondo y los movimientos "de la caja en general" no se reparten. Lo cobrado con tarjeta o transferencia llega a una sola cuenta: revisa a qué empresa le toca.</p></div>`;
}
function cortesCard(){
  const cs = S.dia?.cortes||[];
  return `<div class="card stack" id="corteRepCard"><div class="spread"><h3>Reporte de corte</h3>
      <label class="row small" style="gap:6px">Día <input type="date" id="crFecha" value="${fechaCaja()}" max="${S.hoy}" style="width:auto"></label></div>
    <div id="crLista"></div></div>`;
}
function cortesDe(fecha){
  const d = Store.get('dias', fecha);
  const cs = (d?.cortes||[]).slice().sort((a,b)=>a.tu-b.tu);
  const tu = d?.turno?.abierto ? d.turno : null;
  return {d, cs, tu};
}
function renderCortesLista(){
  const box = $('#crLista'); if (!box) return;
  const fecha = $('#crFecha').value || S.hoy; const {cs, tu} = cortesDe(fecha);
  if (!cs.length && !tu){ box.innerHTML = '<p class="muted small">No hay cortes ese día.</p>'; return; }
  box.innerHTML = `<div class="tablewrap"><table><thead><tr><th>Turno</th><th>Horario</th><th class="r">Vendido</th><th class="r">Diferencia</th><th></th></tr></thead><tbody>
    ${cs.map(c=>`<tr><td>${c.tu}${c.ciego?' <span class="chip">ciego</span>':''}</td><td class="mono">${hhmm(c.inicio)}–${hhmm(c.fin)}</td><td class="r num">${money(c.total)}</td><td class="r dif ${c.dif<0?'neg':c.dif>0?'pos':''}">${c.dif>0?'+':''}${money(c.dif)}</td><td class="r"><button class="btn sm" data-crep="${c.tu}">Ver reporte</button></td></tr>`).join('')}
    ${tu?`<tr><td>${tu.num} <span class="chip ok">abierto</span></td><td class="mono">${hhmm(tu.inicio)}–ahora</td><td class="r num">${money(datosCorte(fecha, tu.num)?.total || 0)}</td><td class="r muted">—</td><td class="r"><button class="btn sm" data-crep="${tu.num}">Ver avance</button></td></tr>`:''}
    </tbody></table></div>`;
}
document.addEventListener('change', e => { if (e.target.id === 'crFecha') renderCortesLista(); });
document.addEventListener('click', e => { const b = e.target.closest('[data-crep]'); if (b) corteReporte($('#crFecha').value || S.hoy, +b.dataset.crep); });

/* Tipo de una salida de caja (las anteriores a la v1.4 se deducen del concepto) */
function tipoSalida(m){
  if (m.k) return m.k;
  const c = String(m.concepto||'');
  if (/^(Pago a|Compra a) /.test(c)) return 'compra';
  if (CATS_GASTO.some(g => c === g || c.startsWith(g + ':'))) return 'gasto';
  return 'otro';
}
/* Todo lo que pasó en un turno, con su rentabilidad */
function datosCorte(fecha, nt){
  const {d, cs, tu} = cortesDe(fecha);
  const c = cs.find(x => x.tu === nt); const abierto = !c && tu && tu.num === nt;
  if (!c && !abierto) return null;
  const tk = ticketsDe(fecha, fecha).filter(t => t.tu === nt);
  const ok = tk.filter(t => !t.x), can = tk.filter(t => t.x);
  const movs = (d?.movs||[]).filter(m => m.tu === nt).slice().sort((a,b)=>String(a.t).localeCompare(String(b.t)));
  const sum = (a, f) => r2(a.reduce((x,y)=>x+f(y),0));
  const by = m => sum(ok.filter(t => t.pago === m), t => t.total);
  const ef = by('efectivo'), ta = by('tarjeta'), tr = by('transferencia'), total = r2(ef+ta+tr);
  const items = ok.flatMap(t => t.items.map(i => ({...i, e:t.e, t:t.t})));
  const costo = sum(items, i => i.q*num(i.co));
  const bruta = r2(total - costo);
  const ent = sum(movs.filter(m => m.tipo==='entrada'), m => m.monto);
  const sals = movs.filter(m => m.tipo==='salida');
  const salK = k => sum(sals.filter(m => tipoSalida(m) === k), m => m.monto);
  const salCompra = salK('compra'), salGasto = salK('gasto'), salOtro = salK('otro'), sal = r2(salCompra+salGasto+salOtro);
  const gastosDia = [...S.gastos.values()].filter(g => g.fecha === fecha && !g.caja);
  const gastosDiaTot = sum(gastosDia, g => num(g.monto));
  const neta = r2(bruta - salGasto);
  const ventas = new Set(ok.map(t => t.g || t.id)).size;
  const arts = r3(items.reduce((a,i)=>a+(i.u==='kg'?0:i.q),0)), kilos = r3(items.reduce((a,i)=>a+(i.u==='kg'?i.q:0),0));
  const sinCosto = items.filter(i => !i.v && !(num(i.co) > 0)), varios = items.filter(i => i.v);
  const bajoCosto = items.filter(i => num(i.co) > 0 && num(i.pr) < num(i.co));
  const cambiados = items.filter(i => i.lp != null);
  const dif = sum(cambiados, i => (num(i.pr) - num(i.lp)) * i.q);
  // por producto
  const pm = new Map();
  for (const i of items){ const k = i.v ? 'v:'+i.n : i.p; const x = pm.get(k) || {n:i.n, u:i.u, q:0, venta:0, costo:0, cat:(S.prods.get(i.p)?.categoria)||(i.v?'Varios':'Sin categoría')}; x.q = r3(x.q+i.q); x.venta = r2(x.venta+i.imp); x.costo = r2(x.costo+i.q*num(i.co)); pm.set(k, x); }
  const prods = [...pm.values()].map(x => ({...x, util:r2(x.venta-x.costo)}));
  const cm = new Map(); for (const x of prods){ const y = cm.get(x.cat) || {cat:x.cat, venta:0, costo:0}; y.venta = r2(y.venta+x.venta); y.costo = r2(y.costo+x.costo); cm.set(x.cat, y); }
  const cats = [...cm.values()].map(y => ({...y, util:r2(y.venta-y.costo)})).sort((a,b)=>b.venta-a.venta);
  const hm = new Map(); for (const t of ok){ const h = new Date(t.t).getHours(); hm.set(h, r2((hm.get(h)||0)+t.total)); }
  const horas = [...hm.entries()].sort((a,b)=>a[0]-b[0]);
  const fondo = num(c ? c.fondo : tu.fondo), esperado = r2(fondo + ef + ent - sal);
  const inicio = c ? c.inicio : tu.inicio, fin = c ? c.fin : new Date().toISOString();
  const emp = multi() ? EMP_IDS.map(id => { const o = ok.filter(t => empId(t.e) === id); const v = sum(o, t => t.total), co = sum(o.flatMap(t=>t.items), i => i.q*num(i.co)); return {id, venta:v, costo:co, util:r2(v-co)}; }) : null;
  return { fecha, num:nt, abierto, c, inicio, fin, min: Math.max(1, Math.round((new Date(fin) - new Date(inicio))/60000)),
    fondo, ef, ta, tr, total, ent, sal, salCompra, salGasto, salOtro, esperado, contado: c ? c.contado : null, dif: c ? c.dif : null, nota: c?.nota||'', ciego: c?.ciego,
    costo, bruta, neta, mBruto: total ? bruta/total : null, mNeto: total ? neta/total : null, markup: costo ? bruta/costo : null,
    ventas, tickets: ok.length, promedio: ventas ? r2(total/ventas) : 0, arts, kilos, can, canTot: sum(can, t => t.total),
    movs, gastosDia, gastosDiaTot, netaDia: r2(neta - gastosDiaTot), sinCosto, sinCostoTot: sum(sinCosto, i => i.imp), varios, variosTot: sum(varios, i => i.imp),
    bajoCosto, cambiados, difPrecio: r2(dif), prods, cats, horas, emp, eqs: [...new Set(tk.map(t => t.eq))].length };
}
function corteReporte(fecha, nt){
  const R = datosCorte(fecha, nt); if (!R){ toast('No encontré ese corte.'); return; }
  const P_ = v => pct(v); const neg = v => v < 0 ? 'neg' : '';
  const top = R.prods.slice().sort((a,b)=>b.venta-a.venta).slice(0,10);
  const topU = R.prods.slice().sort((a,b)=>b.util-a.util).slice(0,5);
  const maxH = Math.max(1, ...R.horas.map(h=>h[1]));
  const dur = R.min >= 60 ? `${Math.floor(R.min/60)} h ${R.min%60} min` : `${R.min} min`;
  const alertas = [];
  if (R.dif) alertas.push(`Caja con ${R.dif<0?'<b>faltante</b>':'sobrante'} de ${money(Math.abs(R.dif))}.`);
  if (R.can.length) alertas.push(`${R.can.length} venta${R.can.length>1?'s':''} cancelada${R.can.length>1?'s':''} por ${money(R.canTot)}.`);
  if (R.cambiados.length) alertas.push(`${R.cambiados.length} producto${R.cambiados.length>1?'s':''} con precio cambiado en la venta (${R.difPrecio<0?'se dejó de cobrar '+money(-R.difPrecio):'se cobró '+money(R.difPrecio)+' de más'} contra el precio de lista).`);
  if (R.bajoCosto.length) alertas.push(`${R.bajoCosto.length} producto${R.bajoCosto.length>1?'s':''} vendido${R.bajoCosto.length>1?'s':''} por debajo del costo.`);
  if (R.sinCosto.length) alertas.push(`${money(R.sinCostoTot)} vendidos en productos <b>sin costo registrado</b>: inflan el margen.`);
  if (R.varios.length) alertas.push(`${money(R.variosTot)} vendidos como "Varios" (productos sin registrar, sin costo).`);
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Reporte de corte${R.abierto?' · turno abierto (avance)':''}</div><h2>Turno ${R.num} · ${fechaCorta(R.fecha)}</h2>
      <div class="muted small">${hhmm(R.inicio)}–${R.abierto?'ahora':hhmm(R.fin)} · ${dur}${R.ciego?' · corte a ciegas':''}${R.nota?' · Nota: '+esc(R.nota):''}</div></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="stack" style="gap:16px">
      <div class="kpis">
        <div class="kpi"><div class="lbl">Ventas</div><div class="v">${money(R.total)}</div><div class="d">${R.ventas} ventas · ticket promedio ${money(R.promedio)}</div></div>
        <div class="kpi"><div class="lbl">Utilidad bruta</div><div class="v">${money(R.bruta)}</div><div class="d">Margen bruto ${P_(R.mBruto)}</div></div>
        <div class="kpi ${neg(R.neta)}"><div class="lbl">Utilidad neta</div><div class="v">${money(R.neta)}</div><div class="d">Margen neto ${P_(R.mNeto)} · después de gastos del turno</div></div>
        <div class="kpi ${R.dif<0?'neg':''}"><div class="lbl">Diferencia de caja</div><div class="v">${R.dif===null?'—':(R.dif>0?'+':'')+money(R.dif)}</div><div class="d">${R.dif===null?'El turno sigue abierto':R.dif===0?'Cuadró exacto':R.dif<0?'Faltante':'Sobrante'}</div></div>
      </div>
      ${alertas.length?`<div class="banner warn"><div class="stack" style="gap:4px">${alertas.map(a=>`<p>${a}</p>`).join('')}</div></div>`:''}
      <div class="cols">
        <div class="card stack"><h3>Cuadre de caja</h3><div class="sum">
          <span>Fondo inicial</span><span class="num">${money(R.fondo)}</span>
          <span>+ Ventas en efectivo</span><span class="num">${money(R.ef)}</span>
          <span>+ Entradas de efectivo</span><span class="num">${money(R.ent)}</span>
          <span>− Pagos a proveedores</span><span class="num">${money(R.salCompra)}</span>
          <span>− Gastos pagados de la caja</span><span class="num">${money(R.salGasto)}</span>
          <span>− Retiros y otras salidas</span><span class="num">${money(R.salOtro)}</span>
          <span class="tot">Debía haber</span><span class="num tot">${money(R.esperado)}</span>
          ${R.contado!==null?`<span>Contado</span><span class="num">${money(R.contado)}</span><span>Diferencia</span><span class="num dif ${R.dif<0?'neg':R.dif>0?'pos':''}">${R.dif>0?'+':''}${money(R.dif)}</span>`:''}
        </div></div>
        <div class="card stack"><h3>Rentabilidad</h3><div class="sum">
          <span>Ventas</span><span class="num">${money(R.total)}</span>
          <span>− Costo de lo vendido</span><span class="num">${money(R.costo)}</span>
          <span class="tot">Utilidad bruta</span><span class="num tot">${money(R.bruta)}</span>
          <span>Margen bruto (sobre venta)</span><span class="num">${P_(R.mBruto)}</span>
          <span>Ganancia promedio sobre costo</span><span class="num">${P_(R.markup)}</span>
          <span>− Gastos pagados en el turno</span><span class="num">${money(R.salGasto)}</span>
          <span class="tot">Utilidad neta del turno</span><span class="num tot">${money(R.neta)}</span>
          <span>Margen neto</span><span class="num">${P_(R.mNeto)}</span>
        </div>
        ${R.gastosDiaTot?`<p class="muted small">Ese día hay además ${money(R.gastosDiaTot)} de gastos que no salieron de la caja. Restándolos, la utilidad sería ${money(R.netaDia)}.</p>`:''}
        <p class="muted small">Los pagos a proveedores no son gasto: son mercancía que entra al inventario.</p></div>
      </div>
      <div class="cols">
        <div class="card stack"><h3>Ventas</h3><div class="sum">
          <span>Efectivo</span><span class="num">${money(R.ef)} <span class="muted small">${P_(R.total?R.ef/R.total:null)}</span></span>
          <span>Tarjeta</span><span class="num">${money(R.ta)} <span class="muted small">${P_(R.total?R.ta/R.total:null)}</span></span>
          <span>Transferencia</span><span class="num">${money(R.tr)} <span class="muted small">${P_(R.total?R.tr/R.total:null)}</span></span>
          <span>Número de ventas</span><span class="num">${R.ventas}</span>
          <span>Ticket promedio</span><span class="num">${money(R.promedio)}</span>
          <span>Piezas vendidas${R.kilos?' / kilos':''}</span><span class="num">${R.arts}${R.kilos?' / '+R.kilos+' kg':''}</span>
          <span>Ventas por hora</span><span class="num">${money(R.total/Math.max(1,R.min/60))}</span>
          <span>Canceladas</span><span class="num">${R.can.length} · ${money(R.canTot)}</span>
        </div></div>
        <div class="card stack"><h3>Ventas por hora</h3>${R.horas.length?`<div class="bars-h">${R.horas.map(([h,v])=>`<div class="barrow"><span>${String(h).padStart(2,'0')}:00</span><span class="mono" style="text-align:right">${money(v)}</span><span class="track"><i style="width:${(v/maxH*100).toFixed(1)}%"></i></span></div>`).join('')}</div>`:'<p class="muted small">Sin ventas.</p>'}</div>
      </div>
      ${R.emp?`<div class="stack" style="gap:6px"><h3>Por empresa</h3><div class="tablewrap"><table><thead><tr><th>Empresa</th><th class="r">Ventas</th><th class="r">Costo</th><th class="r">Utilidad</th><th class="r">Margen</th></tr></thead><tbody>${R.emp.map(x=>`<tr><td>${empChip(x.id)} ${esc(empNom(x.id))}</td><td class="r num">${money(x.venta)}</td><td class="r num">${money(x.costo)}</td><td class="r num">${money(x.util)}</td><td class="r num">${P_(x.venta?x.util/x.venta:null)}</td></tr>`).join('')}</tbody></table></div></div>`:''}
      <div class="stack" style="gap:6px"><h3>Por categoría</h3><div class="tablewrap"><table><thead><tr><th>Categoría</th><th class="r">Ventas</th><th class="r">Utilidad</th><th class="r">Margen</th><th class="r">% de la venta</th></tr></thead><tbody>${R.cats.map(x=>`<tr><td>${esc(x.cat)}</td><td class="r num">${money(x.venta)}</td><td class="r num">${money(x.util)}</td><td class="r num">${P_(x.venta?x.util/x.venta:null)}</td><td class="r num">${P_(R.total?x.venta/R.total:null)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sin ventas</td></tr>'}</tbody></table></div></div>
      <div class="cols">
        <div class="stack" style="gap:6px"><h3>Lo más vendido</h3><div class="tablewrap"><table><thead><tr><th>Producto</th><th class="r">Cant.</th><th class="r">Venta</th></tr></thead><tbody>${top.map(x=>`<tr><td>${esc(x.n)}</td><td class="r num">${qtyFmt(x.q,x.u)}</td><td class="r num">${money(x.venta)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">—</td></tr>'}</tbody></table></div></div>
        <div class="stack" style="gap:6px"><h3>Lo que más dejó</h3><div class="tablewrap"><table><thead><tr><th>Producto</th><th class="r">Utilidad</th><th class="r">Margen</th></tr></thead><tbody>${topU.map(x=>`<tr><td>${esc(x.n)}</td><td class="r num">${money(x.util)}</td><td class="r num">${P_(x.venta?x.util/x.venta:null)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">—</td></tr>'}</tbody></table></div></div>
      </div>
      ${R.cambiados.length||R.bajoCosto.length?`<div class="stack" style="gap:6px"><h3>Precios a revisar</h3><div class="tablewrap"><table><thead><tr><th>Hora</th><th>Producto</th><th class="r">Precio lista</th><th class="r">Cobrado</th><th class="r">Costo</th></tr></thead><tbody>${[...new Set([...R.cambiados, ...R.bajoCosto])].map(i=>`<tr><td class="mono">${hhmm(i.t)}</td><td>${esc(i.n)} ${i.lp!=null?'<span class="chip warn">cambiado</span>':''}${num(i.pr)<num(i.co)?' <span class="chip bad">bajo costo</span>':''}</td><td class="r num">${i.lp!=null?money(i.lp):'—'}</td><td class="r num">${money(i.pr)}</td><td class="r num">${money(i.co)}</td></tr>`).join('')}</tbody></table></div></div>`:''}
      <div class="stack" style="gap:6px"><h3>Movimientos de efectivo</h3>${R.movs.length?`<div class="tablewrap"><table><thead><tr><th>Hora</th><th>Tipo</th><th>Concepto</th><th class="r">Monto</th></tr></thead><tbody>${R.movs.map(mv=>`<tr><td class="mono">${hhmm(mv.t)}</td><td>${mv.tipo==='entrada'?'Entrada':({compra:'Pago a proveedor',gasto:'Gasto',otro:'Salida'})[tipoSalida(mv)]}</td><td>${esc(mv.concepto||'')}</td><td class="r num dif ${mv.tipo==='salida'?'neg':'pos'}">${mv.tipo==='salida'?'−':'+'}${money(mv.monto)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted small">Sin entradas ni salidas.</p>'}</div>
      ${R.can.length?`<div class="stack" style="gap:6px"><h3>Ventas canceladas</h3><div class="tablewrap"><table><thead><tr><th>Hora</th><th>Artículos</th><th class="r">Total</th></tr></thead><tbody>${R.can.map(t=>`<tr><td class="mono">${hhmm(t.t)}</td><td>${esc(t.items.map(i=>i.n).join(', ').slice(0,90))}</td><td class="r num">${money(t.total)}</td></tr>`).join('')}</tbody></table></div></div>`:''}
    </div>
    <div class="modal-f"><button class="btn" id="crXls">Descargar Excel</button><button class="btn" id="crImp">Imprimir resumen</button><button class="btn primary" data-close>Listo</button></div>`, {wide:true});
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  $('#crXls', m).onclick = () => corteExcel(R);
  $('#crImp', m).onclick = () => corteImprimir(R);
}
function corteExcel(R){
  const n = v => r2(v), p = v => v===null||!isFinite(v) ? '' : Math.round(v*1000)/10;
  const res = [
    ['Turno', R.num], ['Fecha', R.fecha], ['Horario', `${hhmm(R.inicio)}-${R.abierto?'abierto':hhmm(R.fin)}`],
    ['Fondo inicial', n(R.fondo)], ['Ventas en efectivo', n(R.ef)], ['Ventas con tarjeta', n(R.ta)], ['Ventas por transferencia', n(R.tr)], ['Ventas totales', n(R.total)],
    ['Entradas de efectivo', n(R.ent)], ['Pagos a proveedores', n(R.salCompra)], ['Gastos pagados de la caja', n(R.salGasto)], ['Retiros y otras salidas', n(R.salOtro)],
    ['Debía haber', n(R.esperado)], ['Contado', R.contado===null?'':n(R.contado)], ['Diferencia', R.dif===null?'':n(R.dif)],
    ['Costo de lo vendido', n(R.costo)], ['Utilidad bruta', n(R.bruta)], ['Margen bruto %', p(R.mBruto)], ['Ganancia promedio sobre costo %', p(R.markup)],
    ['Utilidad neta del turno', n(R.neta)], ['Margen neto %', p(R.mNeto)], ['Gastos del día fuera de caja', n(R.gastosDiaTot)], ['Utilidad restando gastos del día', n(R.netaDia)],
    ['Número de ventas', R.ventas], ['Ticket promedio', n(R.promedio)], ['Piezas vendidas', R.arts], ['Kilos vendidos', R.kilos],
    ['Ventas canceladas', R.can.length], ['Monto cancelado', n(R.canTot)], ['Ventas sin costo registrado', n(R.sinCostoTot)], ['Ventas como Varios', n(R.variosTot)],
    ['Diferencia por precios cambiados', n(R.difPrecio)], ['Nota', R.nota]
  ].map(([Concepto, Valor]) => ({Concepto, Valor}));
  xlsxDownload(`corte-${R.fecha}-turno${R.num}.xlsx`, [
    ['Resumen', res],
    ['Productos', R.prods.sort((a,b)=>b.venta-a.venta).map(x => ({Producto:x.n, Categoria:x.cat, Cantidad:x.q, Unidad:x.u, Venta:n(x.venta), Costo:n(x.costo), Utilidad:n(x.util), 'Margen %':p(x.venta?x.util/x.venta:null)}))],
    ['Categorias', R.cats.map(x => ({Categoria:x.cat, Venta:n(x.venta), Costo:n(x.costo), Utilidad:n(x.util), 'Margen %':p(x.venta?x.util/x.venta:null)}))],
    ['Movimientos', R.movs.map(mv => ({Hora:hhmm(mv.t), Tipo:mv.tipo==='entrada'?'Entrada':({compra:'Pago a proveedor',gasto:'Gasto',otro:'Salida'})[tipoSalida(mv)], Concepto:mv.concepto||'', Monto:n(mv.tipo==='salida'?-mv.monto:mv.monto)}))]
  ]);
}
function corteImprimir(R){
  const W_ = num(S.cfg.ancho) >= 40 ? 42 : 32, line = '-'.repeat(W_);
  const lr = (a,b) => { a = String(a); b = String(b); return a + ' '.repeat(Math.max(1, W_ - a.length - b.length)) + b; };
  const center = s => ' '.repeat(Math.max(0, Math.floor((W_-String(s).length)/2))) + s;
  const o = [center(multi() ? (empInfo('e1').nombre || S.cfg.nombre) : (S.cfg.nombre||'Mi tienda')), center(`CORTE TURNO ${R.num}${R.abierto?' (AVANCE)':''}`), center(`${fechaCorta(R.fecha)} ${hhmm(R.inicio)}-${R.abierto?'ahora':hhmm(R.fin)}`), line,
    lr('Fondo inicial', money(R.fondo)), lr('+ Ventas efectivo', money(R.ef)), lr('+ Entradas', money(R.ent)), lr('- Pagos proveedor', money(R.salCompra)), lr('- Gastos', money(R.salGasto)), lr('- Retiros/otros', money(R.salOtro)),
    lr('Debia haber', money(R.esperado))];
  if (R.contado !== null) o.push(lr('Contado', money(R.contado)), lr('Diferencia', money(R.dif)));
  o.push(line, lr('Ventas efectivo', money(R.ef)), lr('Ventas tarjeta', money(R.ta)), lr('Ventas transferencia', money(R.tr)), lr('TOTAL VENTAS', money(R.total)), lr('Num. ventas', R.ventas), lr('Ticket promedio', money(R.promedio)), lr('Canceladas', `${R.can.length} / ${money(R.canTot)}`), line,
    lr('Costo vendido', money(R.costo)), lr('Utilidad bruta', money(R.bruta)), lr('Margen bruto', pct(R.mBruto)), lr('Ganancia s/costo', pct(R.markup)), lr('Utilidad neta', money(R.neta)), lr('Margen neto', pct(R.mNeto)), line);
  if (R.nota) o.push('Nota: ' + R.nota);
  const ancho = num(S.cfg.ancho) >= 40 ? 80 : 58;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Corte ${R.num}</title><style>@page{size:${ancho}mm auto;margin:2mm}body{font:${num(S.cfg.tkLetra)||9.5}px/1.3 Consolas,"Courier New",monospace;margin:0;width:${ancho-6}mm;color:#000}pre{white-space:pre-wrap;margin:0;font:inherit}</style></head><body><pre>${esc(o.join('\n'))}</pre></body></html>`;
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(f);
  const d = f.contentWindow.document; d.open(); d.write(html); d.close();
  setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { toast('No se pudo abrir la impresión.'); } setTimeout(() => f.remove(), 60000); }, 150);
}
function renderVentasHoy(){
  const tk = todayTickets().slice().reverse(); const tu = turnoAbierto();
  const ok = tk.filter(t=>!t.x);
  const nv = new Set(ok.map(t => t.g || t.id)).size;
  $('#ventasHoyLbl').textContent = tk.length ? (admin() ? `${nv} ventas · ${money(ok.reduce((a,t)=>a+t.total,0))}` : `${nv} ventas`) : '';
  if (!tk.length){ $('#ventasHoy').innerHTML = `<div class="card empty"><strong>Todavía no hay ventas hoy</strong>Aparecerán aquí en cuanto se cobre la primera.</div>`; return; }
  $('#ventasHoy').innerHTML = `<div class="tablewrap"><table><thead><tr>${multi()?'<th>Empresa</th>':''}<th>Folio</th><th>Hora</th><th>Artículos</th><th>Pago</th><th class="r">Total</th><th></th></tr></thead><tbody>
    ${tk.map(t=>`<tr>${multi()?`<td>${empChip(t.e)}${t.g?' <span class="muted small" title="Esta venta se cobró junto con otro ticket">+1</span>':''}</td>`:''}<td class="mono">${t.f}</td><td class="mono">${hhmm(t.t)}</td><td style="min-width:180px">${esc(t.items.map(i=>i.n).join(', ').slice(0,90))}</td><td>${t.x?'<span class="chip bad">cancelada</span>':esc(t.pago)}</td><td class="r num" style="${t.x?'text-decoration:line-through;color:var(--muted)':''}">${money(t.total)}</td>
      <td class="r" style="white-space:nowrap"><button class="btn ghost sm" data-ver="${t.id}">Ver</button>${!t.x && tu && t.tu===tu.num?`<span data-cbox="${t.id}"><button class="btn ghost sm" style="color:var(--bad)" data-can="${t.id}">Cancelar</button></span>`:''}</td></tr>`).join('')}
    </tbody></table></div><p class="muted small" style="margin-top:8px">${admin()?'Solo se pueden cancelar ventas del turno abierto. Las de turnos cerrados y días anteriores quedan fijas.':'Para cancelar una venta se necesita el PIN del administrador.'}</p>`;
}
$('#ventasHoy').addEventListener('click', e => {
  const v = e.target.closest('[data-ver]'); if (v){ const t = todayTickets().find(x=>x.id===v.dataset.ver); if (t) ticketModal(grupoDe(t)); return; }
  const c = e.target.closest('[data-can]');
  if (c){ cancelarModal(c.dataset.can); return; }
});
async function cancelarModal(id){
  const t = todayTickets().find(x => x.id === id); if (!t || t.x) return;
  const tu = turnoAbierto(); if (!tu || t.tu !== tu.num){ toast('Solo se pueden cancelar ventas del turno abierto.'); return; }
  const g = grupoDe(t).filter(x => !x.x), tot = r2(g.reduce((a,x)=>a+x.total,0));
  const desc = g.length > 1 ? `Se cancelan los tickets ${g.map(o=>`${o.f} de ${esc(empCorto(empId(o.e)))}`).join(' y ')} (se cobraron juntos) por <b>${money(tot)}</b>. La mercancía regresa a su inventario.`
    : `Ticket ${t.f} de las ${hhmm(t.t)} por <b>${money(tot)}</b>. La mercancía regresa al inventario.`;
  const r = await pedirPin({titulo:'Cancelar venta', texto:desc, motivo:true, pin:!admin(), accion:`cancelar la venta ${t.f}`, boton:'Cancelar la venta'});
  if (r) cancelarVenta(id, r.motivo);
}
function cancelarVenta(id, motivo=''){
  const t0 = todayTickets().find(x => x.id === id); if (!t0 || t0.x) return;
  const tu = turnoAbierto(); if (!tu || t0.tu !== tu.num) return;
  // si se cobró junto con el ticket de la otra empresa, se cancelan los dos (fue un solo pago)
  const grupo = grupoDe(t0).filter(t => !t.x);
  for (const t of grupo){
    // la cancelación se guarda aparte para no chocar con el equipo que registró la venta
    Store.put('cancelaciones', t.id, {fecha:t.fecha, xt:new Date().toISOString(), eq:DEV, motivo, por:S.modo});
    for (const it of t.items){ if (it.v) continue; if (it.rc){ for (const c of it.rc) P.addStock(c.p, c.q, -c.q); P.addStock(it.p, 0, -it.q); } else P.addStock(it.p, it.q, -it.q); }
  }
  bit('venta', `Canceló la venta ${grupo.map(t => (multi()?empCorto(empId(t.e))+' ':'')+'folio '+t.f).join(' y ')} de las ${hhmm(t0.t)} por ${money(r2(grupo.reduce((a,t)=>a+t.total,0)))} (${grupo.flatMap(t=>t.items).map(i=>i.n).join(', ').slice(0,120)})`, {imp:true, motivo, k:'cancel', aut:!admin()});
  toast(grupo.length > 1 ? `Venta cancelada (${grupo.map(t=>`${empCorto(empId(t.e))} folio ${t.f}`).join(' y ')}); la mercancía regresó a su inventario` : `Venta ${t0.f} cancelada; la mercancía regresó al inventario`); renderAll();
}

/* ================= compras ================= */
function newDraft(){ return {id:uid(), prov:'', fecha:S.hoy, folio:'', pago:'contado', dias:0, sinIva:false, lines:[], emp:empDefault()}; }
function saveDraft(){ ls.set('pos_compra_borrador', S.draft); }
function lineCalc(l, sinIva){
  const pzas = r3(num(l.cant)*Math.max(1,num(l.porCaja)) + num(l.reg));
  const base = r2(num(l.cant)*num(l.costo)*(1-num(l.desc)/100));
  const iva = sinIva ? r2(base*num(l.iva)/100) : 0;
  const imp = r2(base + iva);
  const cr = pzas > 0 ? imp/pzas : 0;
  return {pzas, base, iva, imp, cr: Math.round(cr*10000)/10000};
}
function draftTotals(d){ let sub=0, iva=0; for (const l of d.lines){ const c = lineCalc(l, d.sinIva); sub += c.base; iva += c.iva; } return {sub:r2(sub), iva:r2(iva), total:r2(sub+iva)}; }
function findProv(name){ return [...S.provs.values()].find(p => norm(p.nombre) === norm(name)); }
function renderCompras(){
  const box = $('#comprasBox');
  const list = [...S.compras.values()].filter(c => enEmp(c.emp)).sort((a,b)=>(b.t||'').localeCompare(a.t||''));
  const mes = S.hoy.slice(0,7);
  const delMes = list.filter(c => (c.fecha||'').startsWith(mes));
  const porPagar = list.filter(c => c.pago === 'credito' && !c.pagada).sort((a,b)=>(a.vence||'').localeCompare(b.vence||''));
  const vencidas = porPagar.filter(c => c.vence && c.vence < S.hoy);
  const bajos = P.all().filter(p => enEmp(p.emp)).filter(p => { const c = P.costoRef(p); const mg = margenDe(num(p.precio), c); return c > 0 && mg !== null && mg < margenObj(p.categoria); }).length;
  box.innerHTML = `
    <div class="spread" style="margin-bottom:12px"><h2>Compras</h2><div class="row"><button class="btn" id="btnProvs">Proveedores (${S.provs.size})</button>${S.draft?'':'<button class="btn primary" id="btnNuevaCompra">Nueva compra</button>'}</div></div>
    <div class="kpis" style="margin-bottom:16px">
      <div class="kpi"><div class="lbl">Comprado este mes</div><div class="v">${money(delMes.reduce((a,c)=>a+num(c.total),0))}</div><div class="d">${delMes.length} compras</div></div>
      <div class="kpi ${vencidas.length?'neg':''}"><div class="lbl">Por pagar a proveedores</div><div class="v">${money(porPagar.reduce((a,c)=>a+num(c.total),0))}</div><div class="d">${porPagar.length} notas${vencidas.length?` · ${vencidas.length} vencidas`:''}</div></div>
      <div class="kpi"><div class="lbl">Productos con margen bajo</div><div class="v">${bajos}</div><div class="d">debajo de tu objetivo · <a href="#productos" class="small">ver</a></div></div>
    </div>
    ${S.draft ? draftHTML() : ''}
    <div class="stack" style="margin-top:16px">
      ${porPagar.length?`<h3>Por pagar</h3><div class="tablewrap"><table><thead><tr><th>Vence</th><th>Proveedor</th><th>Folio</th><th class="r">Total</th><th></th></tr></thead><tbody>${porPagar.map(c=>`<tr><td>${c.vence<S.hoy?'<span class="chip bad">vencida</span> ':c.vence<=addDays(S.hoy,3)?'<span class="chip warn">pronto</span> ':''}${fechaCorta(c.vence)}</td><td>${esc(c.prov)} ${empChip(c.emp)}</td><td class="mono small">${esc(c.folio||'—')}</td><td class="r num">${money(c.total)}</td><td class="r"><span data-pbox="${c.id}"><button class="btn sm" data-pagar="${c.id}">Marcar pagada</button></span></td></tr>`).join('')}</tbody></table></div>`:''}
      <div class="spread"><h3>Compras registradas</h3><input type="search" id="cFiltro" placeholder="Filtrar por proveedor o producto" value="${esc(S.compraFiltro)}" style="max-width:280px" aria-label="Filtrar compras"></div>
      <div id="cLista"></div>
    </div>`;
  renderComprasLista(list);
  $('#btnProvs').onclick = provsModal;
  const nb = $('#btnNuevaCompra'); if (nb) nb.onclick = () => { S.draft = newDraft(); saveDraft(); renderCompras(); $('#cpProv').focus(); };
  $('#cFiltro').oninput = e => { S.compraFiltro = e.target.value; renderComprasLista(list); };
  if (S.draft) bindDraft();
}
function renderComprasLista(list){
  const f = norm(S.compraFiltro);
  const L = list.filter(c => !f || norm(c.prov+' '+(c.folio||'')+' '+c.items.map(i=>i.n).join(' ')).includes(f)).slice(0,100);
  $('#cLista').innerHTML = !L.length ? `<div class="card empty"><strong>Sin compras todavía</strong>Registra la primera con "Nueva compra": se suma al inventario y ves tu margen.</div>`
    : `<div class="tablewrap"><table><thead><tr><th>Fecha</th><th>Proveedor</th><th>Folio</th><th class="r">Productos</th><th>Pago</th><th class="r">Total</th><th></th></tr></thead><tbody>${L.map(c=>`<tr><td>${fechaCorta(c.fecha)}</td><td>${esc(c.prov)} ${empChip(c.emp)}</td><td class="mono small">${esc(c.folio||'—')}</td><td class="r">${c.items.length}</td><td>${c.pago==='credito'?(c.pagada?'<span class="chip ok">crédito · pagada</span>':'<span class="chip warn">crédito</span>'):c.pago==='caja'?'efectivo de caja':'contado'}</td><td class="r num">${money(c.total)}</td><td class="r"><button class="btn ghost sm" data-vcompra="${c.id}">Ver</button></td></tr>`).join('')}</tbody></table></div>`;
}
$('#comprasBox').addEventListener('click', e => {
  const v = e.target.closest('[data-vcompra]'); if (v){ compraModal(S.compras.get(v.dataset.vcompra)); return; }
  const pg = e.target.closest('[data-pagar]');
  if (pg){ const id = pg.dataset.pagar; $(`[data-pbox="${id}"]`).innerHTML = `<span class="confirmrow"><button class="btn sm" data-pg2="${id}" data-con="caja">Con efectivo de la caja</button><button class="btn sm" data-pg2="${id}" data-con="otro">Transferencia u otro</button><button class="btn ghost sm" data-pgno aria-label="Cancelar">✕</button></span>`; return; }
  if (e.target.closest('[data-pgno]')){ renderCompras(); return; }
  const p2 = e.target.closest('[data-pg2]');
  if (p2){ const c = S.compras.get(p2.dataset.pg2); if (!c) return;
    if (p2.dataset.con === 'caja' && !salidaCaja(c.total, `Pago a ${c.prov}${c.folio?' folio '+c.folio:''}`, multi() ? empId(c.emp) : undefined, 'compra')){ toast('Para pagar con efectivo de la caja, primero ábrela.'); return; }
    saveDoc('compras', {...c, pagada:1, fpago:S.hoy, con:p2.dataset.con}); bit('compra', `Marcó como pagada la nota de ${c.prov}${c.folio?' folio '+c.folio:''} por ${money(c.total)} (${p2.dataset.con==='caja'?'con efectivo de la caja':'transferencia u otro'})`); toast('Nota marcada como pagada'); renderCompras(); }
});
function draftHTML(){
  const d = S.draft; const tot = draftTotals(d); const provs = P.provNames();
  const rows = d.lines.map((l,i) => {
    const p = S.prods.get(l.p); const c = lineCalc(l, d.sinIva); const cat = p?.categoria||'';
    const prev = p ? P.costoRef(p) : 0; const ch = prev > 0 ? (c.cr - prev)/prev : null;
    const precioAct = num(p?.precio); const mgAct = margenDe(precioAct, c.cr); const sg = sugerido(c.cr, cat);
    const mgNew = margenDe(num(l.precioNuevo), c.cr);
    const otros = p && p.costosProv ? Object.entries(p.costosProv).filter(([k,v]) => norm(k) !== norm(d.prov) && v.c > 0 && v.c < c.cr - 0.005).sort((a,b)=>a[1].c-b[1].c)[0] : null;
    return `<tr>
      <td style="min-width:170px"><b>${esc(l.n)}</b><div class="muted small">${r3(num(l.cant))} × ${num(l.porCaja)>1?'caja de '+num(l.porCaja):'pza'} a ${money(l.costo)}${num(l.desc)?` · −${num(l.desc)}%`:''}${num(l.reg)?` · +${num(l.reg)} de regalo`:''}${d.sinIva&&num(l.iva)?` · +IVA ${num(l.iva)}%`:''}</div>${otros?`<div class="small" style="color:var(--warn)">Con ${esc(otros[0])} te costó ${money(otros[1].c)}</div>`:''}</td>
      <td class="r num">${qtyFmt(c.pzas)}</td>
      <td class="r num">${money(c.imp)}</td>
      <td class="r num"><b>${money(c.cr)}</b>${ch!==null&&Math.abs(ch)>=0.005?`<div class="small ${ch>0?'up':'down'}">${ch>0?'▲':'▼'} ${Math.abs(Math.round(ch*100))}% vs ${money(prev)}</div>`:''}</td>
      <td class="r num">${money(precioAct)}<div class="small mg ${mgClass(mgAct,cat)}">${pct(mgAct)}</div></td>
      <td class="r"><input type="number" data-pn="${i}" value="${num(l.precioNuevo)}" min="0" step="0.5" aria-label="Nuevo precio de venta de ${esc(l.n)}"><div class="small"><span class="mg ${mgClass(mgNew,cat)}">${pct(mgNew)}</span>${sg!==num(l.precioNuevo)?` · <button class="btn ghost sm" style="padding:0 4px" data-usg="${i}">usar ${money(sg)}</button>`:''}</div></td>
      <td class="r"><button class="btn ghost sm" data-ldel="${i}" aria-label="Quitar">✕</button></td></tr>`;
  }).join('');
  return `<div class="card stack" style="border-color:var(--accent)">
    <div class="spread"><h3>Nueva compra</h3><span id="dcBox"><button class="btn ghost sm" id="dDescartar">Descartar</button></span></div>
    ${multi()?`<div class="field"><span>¿Qué empresa compra? (la mercancía entra a su inventario)</span>${empRadios('cpEmp', empId(d.emp))}</div>`:''}
    <div class="fgrid">
      <label class="field"><span>Proveedor</span><input type="text" id="cpProv" list="cpProvs" value="${esc(d.prov)}" autocomplete="off"></label>
      <datalist id="cpProvs">${provs.map(c=>`<option value="${esc(c)}">`).join('')}</datalist>
      <label class="field"><span>Fecha</span><input type="date" id="cpFecha" value="${esc(d.fecha)}"></label>
      <label class="field"><span>Folio de factura o nota</span><input type="text" id="cpFolio" value="${esc(d.folio)}"></label>
      <label class="field"><span>Forma de pago</span><select id="cpPago"><option value="contado" ${d.pago==='contado'?'selected':''}>Contado (transferencia o mi dinero)</option><option value="caja" ${d.pago==='caja'?'selected':''}>Efectivo de la caja</option><option value="credito" ${d.pago==='credito'?'selected':''}>Crédito</option></select></label>
      <label class="field" ${d.pago==='credito'?'':'hidden'} id="cpDiasBox"><span>Días de crédito</span><input type="number" id="cpDias" min="0" step="1" value="${num(d.dias)}"></label>
    </div>
    <label class="switch"><input type="checkbox" id="cpSinIva" ${d.sinIva?'checked':''}> Los costos de la factura vienen sin IVA (se lo sumo a cada producto)</label>
    <div class="card" style="background:var(--surface-2)">
      <div class="lbl" style="margin-bottom:8px">Agregar producto</div>
      <input type="search" id="cpProd" placeholder="Escanea o busca el producto" autocomplete="off" aria-label="Producto">
      <div id="cpRes"></div>
      <div id="cpSel" class="small muted" style="margin:8px 0"></div>
      <div class="calc">
        <label class="field"><span>Cantidad</span><input type="number" id="cpCant" min="0" step="any" inputmode="decimal"></label>
        <label class="field"><span>Piezas por caja</span><input type="number" id="cpPor" min="1" step="1" value="1"></label>
        <label class="field"><span id="cpCostoLbl">Costo por pieza</span><input type="number" id="cpCosto" min="0" step="any" inputmode="decimal"></label>
        <label class="field"><span>Piezas de regalo</span><input type="number" id="cpReg" min="0" step="1" value="0"></label>
        <label class="field"><span>Descuento %</span><input type="number" id="cpDesc" min="0" max="100" step="any" value="0"></label>
        <label class="field" ${d.sinIva?'':'hidden'} id="cpIvaBox"><span>IVA</span><select id="cpIva"><option value="16">16%</option><option value="0">0% (básicos)</option></select></label>
        <button class="btn primary" id="cpAdd">Agregar</button>
      </div>
    </div>
    ${d.lines.length?`<div class="tablewrap"><table><thead><tr><th>Producto</th><th class="r">Piezas</th><th class="r">Importe</th><th class="r">Costo real/pza</th><th class="r">Precio actual</th><th class="r">Nuevo precio</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="spread"><button class="btn sm" id="cpSugTodo">Poner precio sugerido a los de margen bajo</button>
        <div class="sum" style="min-width:240px"><span>Subtotal</span><span class="num">${money(tot.sub)}</span>${d.sinIva?`<span>IVA</span><span class="num">${money(tot.iva)}</span>`:''}<span class="tot">Total de la compra</span><span class="num tot">${money(tot.total)}</span></div></div>
      <div class="row" style="justify-content:flex-end"><span class="muted small">Al guardar se suma al inventario y se actualizan costo y precio de venta.</span><button class="btn primary big" id="cpGuardar">Guardar compra</button></div>`
    :`<p class="muted small">Agrega los productos de la factura o nota. Verás el costo real por pieza, tu margen y el precio sugerido.</p>`}
  </div>`;
}
let cpSel = null;
function bindDraft(){
  const d = S.draft; cpSel = null;
  const sync = () => { d.prov = $('#cpProv').value.trim(); d.fecha = $('#cpFecha').value || S.hoy; d.folio = $('#cpFolio').value.trim(); d.pago = $('#cpPago').value; d.dias = num($('#cpDias').value); saveDraft(); };
  $('#cpProv').addEventListener('change', () => { sync(); const pv = findProv(d.prov); if (pv && num(pv.dias) && !d.dias){ d.dias = num(pv.dias); saveDraft(); } renderCompras(); });
  ['#cpFecha','#cpFolio','#cpDias'].forEach(s => $(s).addEventListener('change', sync));
  $('#cpPago').addEventListener('change', () => { sync(); $('#cpDiasBox').hidden = d.pago !== 'credito'; if (d.pago==='credito' && !d.dias){ d.dias = num(findProv(d.prov)?.dias) || 15; $('#cpDias').value = d.dias; saveDraft(); } });
  $$('input[name="cpEmp"]').forEach(r => r.addEventListener('change', () => { const v = radioVal(document, 'cpEmp');
    const ajenos = d.lines.filter(l => empOf(S.prods.get(l.p)) !== v);
    if (ajenos.length){ toast(`Ya agregaste productos de ${empNom(empId(d.emp))}. Quítalos o descarta la compra para cambiar de empresa.`); renderCompras(); return; }
    d.emp = v; saveDraft(); renderCompras(); }));
  $('#cpSinIva').addEventListener('change', e => { d.sinIva = e.target.checked; saveDraft(); renderCompras(); });
  $('#dDescartar').onclick = () => { $('#dcBox').innerHTML = `<span class="confirmrow"><span class="small">¿Descartar esta compra?</span><button class="btn danger solid sm" id="dSi">Sí</button><button class="btn sm" id="dNo">No</button></span>`; $('#dNo').onclick = renderCompras; $('#dSi').onclick = () => { S.draft = null; saveDraft(); renderCompras(); }; };
  const inp = $('#cpProd'), res = $('#cpRes');
  const pick = p => { if (!p) return; if (multi() && empOf(p) !== empId(d.emp)){ toast(`"${p.nombre}" es de ${empNom(empOf(p))}. Esta compra es de ${empNom(empId(d.emp))}.`); return; } cpSel = p; inp.value = p.nombre; res.innerHTML = '';
    const last = p.costosProv && Object.entries(p.costosProv).find(([k]) => norm(k) === norm(d.prov)); const por = Math.max(1, num(p.porCaja)||1);
    $('#cpPor').value = por; $('#cpCostoLbl').textContent = por>1?'Costo por caja':'Costo por pieza';
    $('#cpCosto').value = last ? r2(last[1].c*por) : P.costoRef(p) ? r2(P.costoRef(p)*por) : '';
    $('#cpSel').innerHTML = `Hay ${qtyFmt(num(p.existencia),p.unidad)} · costo actual ${money(P.costoRef(p))} · precio ${money(p.precio)}${last?` · la última vez con este proveedor: ${money(last[1].c)} por pieza`:''}`;
    $('#cpCant').focus(); };
  const pickById = id => pick(S.prods.get(id));
  const nuevo = v => { const isCode = /^[0-9A-Za-z\-]{6,}$/.test(v) && /\d/.test(v); prodModal(isCode?{codigo:v, proveedor:d.prov, emp:empId(d.emp)}:{nombre:v, proveedor:d.prov, emp:empId(d.emp)}, np => { if (np) setTimeout(()=>{ renderCompras(); pickById(np.id); }, 30); }); };
  inp.addEventListener('input', () => { const v = inp.value.trim(); cpSel = null; if (v.length < 2){ res.innerHTML=''; return; } const ex = P.byCode(v); const list = ex ? [ex] : P.search(v, 30).filter(p => !multi() || empOf(p) === empId(d.emp)).slice(0, 6);
    res.innerHTML = `<div class="results">${list.map(p=>`<button data-pid="${esc(p.id)}"><span>${esc(p.nombre)} <span class="muted small">${esc(p.codigo||'')}</span> ${empChip(p.emp)}</span><span class="mono small">${money(P.costoRef(p))}</span></button>`).join('')}<button data-nuevo="1"><span><b>+ Producto nuevo:</b> ${esc(v)}</span><span></span></button></div>`; });
  inp.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); const v = inp.value.trim(); if (!v) return; const ex = P.byCode(v); const s = P.search(v,2);
    if (ex) pick(ex); else if (s.length === 1) pick(s[0]); else if (!s.length) nuevo(v); });
  res.addEventListener('click', e => { const b = e.target.closest('[data-pid]'); if (b){ pickById(b.dataset.pid); return; } if (e.target.closest('[data-nuevo]')) nuevo(inp.value.trim()); });
  $('#cpPor').addEventListener('input', () => { $('#cpCostoLbl').textContent = num($('#cpPor').value)>1?'Costo por caja':'Costo por pieza'; });
  const add = () => {
    if (!cpSel){ inp.focus(); toast('Elige el producto.'); return; }
    const cant = num($('#cpCant').value), costo = num($('#cpCosto').value);
    if (cant <= 0){ $('#cpCant').focus(); return; } if (costo <= 0){ $('#cpCosto').focus(); return; }
    const l = {p:cpSel.id, n:cpSel.nombre, cant, porCaja:Math.max(1,num($('#cpPor').value)), costo, reg:num($('#cpReg').value), desc:num($('#cpDesc').value), iva: d.sinIva ? num($('#cpIva').value) : 0, precioNuevo: num(cpSel.precio)};
    if (!l.precioNuevo) l.precioNuevo = sugerido(lineCalc(l, d.sinIva).cr, cpSel.categoria);
    d.lines.push(l); cpSel = null; saveDraft(); renderCompras(); $('#cpProd').focus();
  };
  $('#cpAdd').onclick = add;
  ['#cpCant','#cpCosto','#cpReg','#cpDesc','#cpPor'].forEach(s => $(s).addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); add(); } }));
  $$('[data-pn]').forEach(el => el.addEventListener('change', () => { d.lines[+el.dataset.pn].precioNuevo = r2(num(el.value)); saveDraft(); renderCompras(); }));
  $$('[data-usg]').forEach(b => b.onclick = () => { const l = d.lines[+b.dataset.usg]; const p = S.prods.get(l.p); l.precioNuevo = sugerido(lineCalc(l,d.sinIva).cr, p?.categoria||''); saveDraft(); renderCompras(); });
  $$('[data-ldel]').forEach(b => b.onclick = () => { d.lines.splice(+b.dataset.ldel,1); saveDraft(); renderCompras(); });
  const st = $('#cpSugTodo'); if (st) st.onclick = () => { for (const l of d.lines){ const p = S.prods.get(l.p); const cr = lineCalc(l,d.sinIva).cr; const mg = margenDe(num(l.precioNuevo), cr); if (mg === null || mg < margenObj(p?.categoria||'')) l.precioNuevo = sugerido(cr, p?.categoria||''); } saveDraft(); renderCompras(); };
  const g = $('#cpGuardar'); if (g) g.onclick = guardarCompra;
}
function guardarCompra(){
  const d = S.draft; d.prov = $('#cpProv').value.trim(); d.folio = $('#cpFolio').value.trim(); d.fecha = $('#cpFecha').value || S.hoy;
  if (!d.prov){ $('#cpProv').focus(); toast('Escribe el proveedor.'); return; }
  if (!d.lines.length) return;
  const tot = draftTotals(d);
  if (d.pago === 'caja' && !turnoAbierto()){ toast('Para pagar con efectivo de la caja, primero ábrela.'); return; }
  const now = new Date().toISOString();
  const items = d.lines.map(l => { const c = lineCalc(l, d.sinIva); const p = S.prods.get(l.p); return {p:l.p, n:l.n, cant:l.cant, porCaja:l.porCaja, costo:l.costo, reg:l.reg, desc:l.desc, iva:l.iva, pzas:c.pzas, imp:c.imp, cr:c.cr, precioAnt:num(p?.precio), precio:num(l.precioNuevo), costoAnt:p?P.costoRef(p):0}; });
  for (const it of items){
    const p = S.prods.get(it.p); if (!p) continue;
    const ex = Math.max(0, num(p.existencia));
    const prom = ex > 0 && num(p.costo) > 0 ? (ex*num(p.costo) + it.pzas*it.cr)/(ex + it.pzas) : it.cr;
    const costosProv = {...(p.costosProv||{}), [d.prov]: {c:it.cr, f:d.fecha}};
    const hist = [...(p.hist||[]), {f:d.fecha, prov:d.prov, c:it.cr}].slice(-8);
    P.save({...p, costo:Math.round(prom*10000)/10000, ultCosto:it.cr, precio: it.precio>0?it.precio:num(p.precio), porCaja:it.porCaja, proveedor:p.proveedor||d.prov, costosProv, hist});
    P.addStock(it.p, it.pzas);
  }
  saveDoc('compras', {id:d.id, emp:empId(d.emp), fecha:d.fecha, t:now, prov:d.prov, folio:d.folio, pago:d.pago, dias:d.pago==='credito'?num(d.dias):0, vence:d.pago==='credito'?addDays(d.fecha, num(d.dias)):'', pagada:d.pago==='credito'?0:1, sinIva:d.sinIva?1:0, items, sub:tot.sub, iva:tot.iva, total:tot.total});
  if (d.pago === 'caja') salidaCaja(tot.total, `Compra a ${d.prov}${d.folio?' folio '+d.folio:''}`, multi() ? empId(d.emp) : undefined, 'compra');
  if (!findProv(d.prov)) saveDoc('proveedores', {id:safeId(norm(d.prov)).slice(0,60)||('v'+uid()), nombre:d.prov, contacto:'', tel:'', visita:'', dias:d.pago==='credito'?num(d.dias):0, notas:''});
  const cambios = items.filter(i => i.precio !== i.precioAnt).length;
  bit('compra', `Registró compra a ${d.prov}${d.folio?' folio '+d.folio:''} por ${money(tot.total)}: ${items.length} productos al inventario${cambios?`, ${cambios} precios de venta cambiados`:''}${d.fecha < S.hoy ? ' · con fecha anterior ('+fechaCorta(d.fecha)+')' : ''}`,
    {imp: d.fecha < S.hoy || cambios > 0, k: cambios ? 'precio' : '', det: cambios ? items.filter(i => i.precio !== i.precioAnt).map(i => `${i.n}: ${money(i.precioAnt)} → ${money(i.precio)}`).join(' · ').slice(0, 600) : ''});
  S.draft = null; saveDraft(); toast(`Compra guardada: ${items.length} productos al inventario${cambios?`, ${cambios} precios actualizados`:''}`); renderCompras(); renderAll();
  setTimeout(() => sugerirSueltos(sueltosPorSubir().filter(b => items.some(i => i.p === b.id))), 300);
}
function compraModal(c){
  if (!c) return;
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Compra · ${fechaLarga(c.fecha)} ${empChip(c.emp)}</div><h2>${esc(c.prov)}${c.folio?` <span class="mono muted small">${esc(c.folio)}</span>`:''}</h2></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="tablewrap"><table><thead><tr><th>Producto</th><th class="r">Piezas</th><th class="r">Importe</th><th class="r">Costo/pza</th><th class="r">Precio</th><th class="r">Margen</th></tr></thead><tbody>
      ${c.items.map(i=>{ const mg = margenDe(i.precio, i.cr); const cat = S.prods.get(i.p)?.categoria||''; return `<tr><td>${esc(i.n)}${i.reg?` <span class="chip acc">+${i.reg} regalo</span>`:''}</td><td class="r num">${qtyFmt(i.pzas)}</td><td class="r num">${money(i.imp)}</td><td class="r num">${money(i.cr)}${i.costoAnt&&Math.abs(i.cr-i.costoAnt)>0.005?`<div class="small ${i.cr>i.costoAnt?'up':'down'}">antes ${money(i.costoAnt)}</div>`:''}</td><td class="r num">${money(i.precio)}${i.precio!==i.precioAnt?`<div class="small muted">antes ${money(i.precioAnt)}</div>`:''}</td><td class="r"><span class="mg ${mgClass(mg,cat)}">${pct(mg)}</span></td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="spread" style="margin-top:12px"><span class="muted small">${c.pago==='credito'?`Crédito ${c.dias} días · vence ${fechaCorta(c.vence)} · ${c.pagada?'pagada':'pendiente'}`:c.pago==='caja'?'Pagada con efectivo de la caja':'Pagada de contado'}</span>
      <div class="sum" style="min-width:220px"><span>Subtotal</span><span class="num">${money(c.sub)}</span>${c.iva?`<span>IVA</span><span class="num">${money(c.iva)}</span>`:''}<span class="tot">Total</span><span class="num tot">${money(c.total)}</span></div></div>
    <div class="modal-f" style="justify-content:space-between"><span id="cdBox"><button class="btn danger" id="cDel">Borrar registro</button></span><button class="btn primary" data-close>Listo</button></div>`, {wide:true});
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  $('#cDel', m).onclick = () => { $('#cdBox', m).innerHTML = `<span class="confirmrow"><span class="small">Se borra el registro y se restan las piezas del inventario.</span><button class="btn danger solid" id="cDelSi">Borrar</button><button class="btn" id="cDelNo">No</button></span>`;
    $('#cDelNo', m).onclick = () => { closeModal(); compraModal(c); };
    $('#cDelSi', m).onclick = async () => { const r = await pedirPin({titulo:'Borrar compra', texto:`Compra a ${esc(c.prov)} del ${fechaCorta(c.fecha)} por ${money(c.total)}. Se restan ${c.items.length} productos del inventario.`, motivo:true, pin:false, boton:'Borrar'}); if (!r) return;
      bit('compra', `Borró la compra a ${c.prov}${c.folio?' folio '+c.folio:''} del ${fechaCorta(c.fecha)} por ${money(c.total)}; se restaron sus piezas del inventario`, {imp:true, motivo:r.motivo});
      for (const i of c.items) P.addStock(i.p, -num(i.pzas)); delDoc('compras', c.id); toast('Compra borrada; inventario ajustado'); renderCompras(); renderAll(); }; };
}
function provsModal(){
  const list = [...S.provs.values()].sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Directorio</div><h2>Proveedores</h2></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div id="pvList">${list.length?`<div class="tablewrap"><table><thead><tr><th>Proveedor</th><th>Contacto</th><th>Pasa</th><th class="r">Crédito</th><th></th></tr></thead><tbody>${list.map(p=>`<tr><td><b>${esc(p.nombre)}</b>${p.notas?`<div class="muted small">${esc(p.notas)}</div>`:''}</td><td>${esc(p.contacto||'')}${p.tel?` <a class="mono small" href="tel:${esc(p.tel)}">${esc(p.tel)}</a>`:''}</td><td>${esc(p.visita||'—')}</td><td class="r">${num(p.dias)?num(p.dias)+' días':'contado'}</td><td class="r"><button class="btn ghost sm" data-pved="${esc(p.id)}">Editar</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Aún no hay proveedores. Se agregan solos al registrar compras, o aquí abajo.</p>'}</div>
    <form id="pvForm" class="card stack" style="margin-top:14px;background:var(--surface-2)">
      <div class="lbl" id="pvTitle">Agregar proveedor</div>
      <input type="hidden" id="pvId">
      <div class="fgrid"><label class="field"><span>Nombre</span><input type="text" id="pvNom"></label><label class="field"><span>Vendedor o contacto</span><input type="text" id="pvCon"></label><label class="field"><span>Teléfono</span><input type="text" id="pvTel" inputmode="tel"></label></div>
      <div class="fgrid"><label class="field"><span>Día que pasa</span><input type="text" id="pvVis" placeholder="Martes y viernes"></label><label class="field"><span>Días de crédito</span><input type="number" id="pvDias" min="0" step="1"></label><label class="field"><span>Notas</span><input type="text" id="pvNotas" placeholder="Pedido mínimo, promociones…"></label></div>
      <div class="row"><button class="btn primary" type="submit">Guardar proveedor</button></div>
    </form>
    <div class="modal-f"><button class="btn" data-close>Cerrar</button></div>`, {wide:true});
  $$('[data-close]', m).forEach(b => b.onclick = () => { closeModal(); if (S.view==='compras') renderCompras(); });
  $('#pvList', m).addEventListener('click', e => { const b = e.target.closest('[data-pved]'); if (!b) return; const p = S.provs.get(b.dataset.pved); if (!p) return;
    $('#pvTitle',m).textContent = 'Editar '+p.nombre; $('#pvId',m).value = p.id; $('#pvNom',m).value = p.nombre; $('#pvCon',m).value = p.contacto||''; $('#pvTel',m).value = p.tel||''; $('#pvVis',m).value = p.visita||''; $('#pvDias',m).value = num(p.dias)||''; $('#pvNotas',m).value = p.notas||''; $('#pvNom',m).focus(); });
  $('#pvForm', m).addEventListener('submit', e => { e.preventDefault(); const nombre = $('#pvNom',m).value.trim(); if (!nombre){ $('#pvNom',m).focus(); return; }
    const id = $('#pvId',m).value || (safeId(norm(nombre)).slice(0,60) || 'v'+uid());
    saveDoc('proveedores', {id, nombre, contacto:$('#pvCon',m).value.trim(), tel:$('#pvTel',m).value.trim(), visita:$('#pvVis',m).value.trim(), dias:num($('#pvDias',m).value), notas:$('#pvNotas',m).value.trim()});
    toast('Proveedor guardado'); closeModal(); provsModal(); });
}

/* ================= inventario ================= */
function renderInventario(){
  const all = P.all().filter(p => enEmp(p.emp)); const val = r2(all.reduce((a,p)=>a+Math.max(0,num(p.existencia))*num(p.costo),0)); const pot = r2(all.reduce((a,p)=>a+Math.max(0,num(p.existencia))*num(p.precio),0));
  const low = all.filter(P.low).sort((a,b)=>(a.proveedor||'').localeCompare(b.proveedor||'','es')||a.nombre.localeCompare(b.nombre,'es'));
  // días de inventario: existencia ÷ venta diaria de los últimos 30 días
  const desde = addDays(S.hoy, -29); const vend = new Map();
  for (const t of ticketsDe(desde, S.hoy)){ if (t.x || !enEmp(t.e)) continue; for (const i of t.items){ if (i.v) continue; for (const c of (i.rc || [{p:i.p, q:i.q}])) vend.set(c.p, (vend.get(c.p)||0) + num(c.q)); } }
  for (const dd of M('dias').values()){ if (dd.fecha < desde) continue; for (const cv of (dd.conv||[])) vend.set(cv.b, (vend.get(cv.b)||0) + num(cv.k)); }
  const costoVend30 = all.reduce((a,p)=>a+(vend.get(p.id)||0)*num(p.costo),0);
  const diasInv = costoVend30 > 0 ? Math.round(val / (costoVend30/30)) : null;
  const lentos = all.filter(p => num(p.existencia) > 0 && !(vend.get(p.id) > 0)).sort((a,b)=>num(b.existencia)*num(b.costo)-num(a.existencia)*num(a.costo));
  const lentosVal = r2(lentos.reduce((a,p)=>a+num(p.existencia)*num(p.costo),0));
  const d = S.dia || {};
  const rows = [
    ...[...S.compras.values()].filter(c => c.fecha === S.hoy && enEmp(c.emp)).map(c=>({t:c.t, e:c.emp, tipo:'Compra', det:`${c.items.length} productos de ${c.prov}`, imp:c.total})),
    ...(d.ajustes||[]).filter(a => enEmp(a.e || S.prods.get(a.p)?.emp)).map(a=>({t:a.t, e:a.e || S.prods.get(a.p)?.emp, tipo:'Ajuste', det:`${a.n}: ${r3(a.antes)} → ${r3(a.despues)} (${a.motivo})`, imp:r2(a.dif*a.costo)})),
    ...(d.conv||[]).filter(c => enEmp(c.e)).map(c=>({t:c.t, e:c.e, tipo:'Abrió caja', det:`${c.k} × ${c.bn} → ${r3(c.k*c.n)} de ${c.sn}${c.auto?' (al vender)':''}`, imp:r2(c.k*c.n*c.cu)}))].sort((a,b)=>b.t.localeCompare(a.t));
  $('#invBox').innerHTML = `
    <div class="kpis" style="margin-bottom:16px">
      <div class="kpi"><div class="lbl">Productos${empF()?' de '+esc(empCorto(empF())):''}</div><div class="v">${all.length}</div></div>
      <div class="kpi"><div class="lbl">Inventario a costo</div><div class="v">${money(val)}</div><div class="d">Lo que tienes invertido en mercancía</div></div>
      <div class="kpi"><div class="lbl">A precio de venta</div><div class="v">${money(pot)}</div><div class="d">Si vendes todo ganas ${money(pot-val)}</div></div>
      <div class="kpi ${diasInv!==null&&diasInv>60?'neg':''}"><div class="lbl">Días de inventario</div><div class="v">${diasInv===null?'—':diasInv}</div><div class="d">${diasInv===null?'Se calcula con 30 días de ventas':'Al ritmo de venta de los últimos 30 días'}</div></div>
      <div class="kpi ${low.length?'neg':''}"><div class="lbl">Por resurtir</div><div class="v">${low.length}</div><div class="d">En su mínimo o debajo</div></div>
    </div>
    <div class="cols">
      <div class="card stack">
        <div class="spread"><div><h3>Conteo sorpresa</h3><p class="muted small" style="margin-top:4px">Cuenta 10 productos al azar sin avisar. Si no cuadran, algo se está yendo sin cobrarse.</p></div>${S.conteo?'':'<button class="btn primary" id="btnConteo">Generar conteo</button>'}</div>
        <div id="conteoBox"></div>
      </div>
      <div class="stack">
        <div class="card stack">
          <div><h3>Ajuste por conteo o merma</h3><p class="muted small" style="margin-top:4px">Pon la existencia real de un producto.</p></div>
          <input type="search" id="ajProd" placeholder="Escanea o busca el producto" autocomplete="off" aria-label="Producto a ajustar">
          <div id="ajRes"></div>
          <div class="fgrid">
            <label class="field"><span>Existencia real</span><input type="number" id="ajQ" step="any" inputmode="decimal"></label>
            <label class="field"><span>Motivo</span><select id="ajMot"><option>Conteo físico</option><option>Merma o caducado</option><option>Dañado</option><option>Consumo propio</option></select></label>
          </div>
          <div class="row"><button class="btn primary" id="ajGuardar">Guardar ajuste</button></div>
        </div>
        ${(() => { const cajas = all.filter(b => b.abre && S.prods.get(b.abre.p)).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es')); if (!cajas.length) return '';
          const sube = sueltosPorSubir();
          const neg = [...new Set(cajas.map(b => b.abre.p))].map(id => S.prods.get(id)).filter(sp => sp && num(sp.existencia) < 0);
          const negTxt = neg.map(sp => `${esc(sp.nombre)} (${qtyFmt(num(sp.existencia), sp.unidad)})`).join(', ');
          return `<div class="card stack"><div><h3>Abrir cajas en piezas sueltas</h3>${neg.length?`<div class="banner bad" style="margin-top:8px"><p><b>Sueltos en negativo:</b> ${negTxt}. Pasa cuando se vendieron más piezas de las que había abiertas (por ejemplo, dos equipos vendiendo lo último a la vez). Ábrelas de las cajas en existencia para que cuadre; si no hay cajas en el sistema, registra la compra o ajusta el conteo.</p><button class="btn sm" id="btnCubrirNeg">Cubrir con cajas</button></div>`:''}${sube.length?`<div class="banner warn" style="margin-top:8px"><p>Subió el costo de ${sube.length} caja${sube.length>1?'s':''}. Revisa el precio de la pieza suelta.</p><button class="btn sm" id="btnSugSueltos">Revisar precios</button></div>`:''}<p class="muted small" style="margin-top:4px">Pasa cajetillas o cajas cerradas a piezas para venderlas sueltas. Al vender, si ya no hay sueltas, se abre una sola.</p></div>
          <div class="tablewrap"><table><thead><tr><th>Caja</th><th class="r">Hay</th><th>Se vuelve</th><th class="r">Sueltas</th><th></th></tr></thead><tbody>${cajas.map(b => { const sp = S.prods.get(b.abre.p); return `<tr><td>${esc(b.nombre)}</td><td class="r num">${qtyFmt(num(b.existencia), b.unidad)}</td><td class="small">${num(b.abre.n)} × ${esc(sp.nombre)} · ${money(sp.precio)}${num(b.abre.cRef)>0 && P.costoRef(b) > num(b.abre.cRef)+0.005 ? ` <span class="chip warn">sugerido ${money(precioSugSuelto(b))}</span>` : ''}</td><td class="r num">${qtyFmt(num(sp.existencia), sp.unidad)}</td>
            <td class="r" style="white-space:nowrap"><input type="number" min="1" step="1" value="1" data-abq="${esc(b.id)}" style="width:64px" aria-label="Cajas a abrir"> <button class="btn sm" data-abrir="${esc(b.id)}" ${num(b.existencia)>=1?'':'disabled'}>Abrir</button></td></tr>`; }).join('')}</tbody></table></div></div>`; })()}
        <div class="card stack">
          <div class="spread"><div><h3>Por resurtir</h3>${low.length?`<p class="muted small" style="margin-top:4px">Pedido sugerido: <b>${money(low.reduce((a,p)=>a+Math.max(0, Math.ceil(num(p.minimo)*2-num(p.existencia)))*P.costoRef(p),0))}</b> a último costo</p>`:''}</div><button class="btn sm" id="btnPedido">Descargar lista de pedido</button></div>
          ${!low.length ? `<p class="muted small">Nada por resurtir. Pon el "mínimo" a cada producto para que aparezca aquí cuando se esté acabando.</p>`
            : `<div class="tablewrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>Producto</th><th>Proveedor</th><th class="r">Hay</th><th class="r">Mínimo</th></tr></thead><tbody>${low.map(p=>`<tr><td>${esc(p.nombre)} ${empChip(p.emp)}</td><td>${esc(p.proveedor||'—')}</td><td class="r"><span class="chip ${num(p.existencia)<=0?'bad':'warn'}">${qtyFmt(num(p.existencia),p.unidad)}</span></td><td class="r num">${num(p.minimo)}</td></tr>`).join('')}</tbody></table></div>`}
        </div>
        ${lentos.length && ticketsDe(desde, S.hoy).length ? `<div class="card stack"><div><h3>Sin venta en 30 días</h3><p class="muted small" style="margin-top:4px">${lentos.length} productos con existencia que no se han vendido: ${money(lentosVal)} detenidos a costo. Considera promoción o no volver a pedirlos.</p></div>
          <div class="tablewrap" style="max-height:260px;overflow:auto"><table><thead><tr><th>Producto</th><th class="r">Hay</th><th class="r">A costo</th></tr></thead><tbody>${lentos.slice(0,40).map(p=>`<tr><td>${esc(p.nombre)}</td><td class="r num">${qtyFmt(num(p.existencia),p.unidad)}</td><td class="r num">${money(num(p.existencia)*num(p.costo))}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      </div>
    </div>
    <div class="stack" style="margin-top:20px"><div class="spread"><h2>Movimientos de hoy</h2><a class="btn sm" href="#compras">Registrar una compra</a></div>
      ${rows.length ? `<div class="tablewrap"><table><thead><tr><th>Hora</th><th>Tipo</th><th>Detalle</th><th class="r">Importe a costo</th></tr></thead><tbody>${rows.map(r=>`<tr><td class="mono">${hhmm(r.t)}</td><td>${r.tipo} ${empChip(r.e)}</td><td>${esc(r.det)}</td><td class="r num">${money(r.imp)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="card empty">Sin compras ni ajustes hoy.</div>`}</div>`;
  renderConteo();
  const bc = $('#btnConteo'); if (bc) bc.onclick = () => {
    const pool = P.all().filter(p => num(p.existencia) > 0 && enEmp(p.emp));
    const pick = pool.map(p => ({p, k: Math.random() * (1 + Math.log1p(p.vendidos||0))})).sort((a,b)=>b.k-a.k).slice(0,10).map(x=>x.p);
    if (!pick.length){ toast('No hay productos con existencia para contar.'); return; }
    S.conteo = {t:new Date().toISOString(), items:pick.map(p=>({p:p.id, n:p.nombre, u:p.unidad, c:''}))}; ls.set('pos_conteo', S.conteo); renderInventario();
  };
  bindPicker('#ajProd', '#ajRes', p => { S.selAj = p.id; $('#ajProd').value = p.nombre; $('#ajQ').value = num(p.existencia); $('#ajQ').focus(); $('#ajQ').select(); });
  const bss = $('#btnSugSueltos'); if (bss) bss.onclick = () => sugerirSueltos();
  const bcn = $('#btnCubrirNeg'); if (bcn) bcn.onclick = () => {
    const ids = [...new Set(P.all().filter(b => b.abre).map(b => b.abre.p))].filter(id => num(S.prods.get(id)?.existencia) < 0);
    let k = 0, quedan = []; for (const id of ids){ k += asegurar(id, 0, false); const sp = S.prods.get(id); if (num(sp.existencia) < 0) quedan.push(sp.nombre); }
    toast(k ? `Se abri${k>1?'eron':'ó'} ${k} caja${k>1?'s':''}${quedan.length ? '. Siguen en negativo: '+quedan.join(', ')+' (no hay cajas en el sistema)' : ''}` : 'No hay cajas en existencia para cubrirlos. Registra la compra o ajusta el conteo.');
    renderAll(); };
  $$('[data-abrir]').forEach(bt => bt.onclick = () => { const b = S.prods.get(bt.dataset.abrir); const inp = $(`[data-abq="${CSS.escape(bt.dataset.abrir)}"]`); const kq = Math.max(1, Math.floor(num(inp?.value)||1)); asegurar(b.id, kq, false); const k = desarmar(S.prods.get(b.id), kq);
    if (k) { const sp = S.prods.get(b.abre.p); toast(`Se abri${k>1?'eron':'ó'} ${k}: +${qtyFmt(k*num(b.abre.n), sp?.unidad)} de ${sp?.nombre}`); renderAll(); sugerirSueltos([S.prods.get(b.id)]); } else toast('No hay cajas cerradas en existencia.'); });
  $('#ajGuardar').onclick = () => {
    const p = S.prods.get(S.selAj); if (!p){ $('#ajProd').focus(); toast('Elige un producto.'); return; }
    if ($('#ajQ').value === ''){ $('#ajQ').focus(); return; }
    ajustar(p, r3(num($('#ajQ').value)), $('#ajMot').value); S.selAj = null; toast('Ajuste guardado'); renderInventario();
  };
  $('#btnPedido').onclick = () => pedidoExcel(low);
}
/* Lista de pedido: monto por artículo con la cantidad sugerida y resumen por proveedor.
   Con fórmulas: si cambias la cantidad o el costo en Excel, los totales se recalculan. */
function pedidoExcel(low){
  if (!window.XLSX){ toast('No cargó el módulo de Excel.'); return; }
  if (!low.length){ toast('No hay productos por resurtir.'); return; }
  const X = XLSX.utils, mu = multi();
  const rows = low.map(p => ({emp: mu ? empNom(empOf(p)) : null, prov: (p.proveedor||'').trim() || 'Sin proveedor', n:p.nombre, c:p.codigo||'', u:p.unidad==='kg'?'kg':'pza',
    hay:num(p.existencia), min:num(p.minimo), pedir:Math.max(0, Math.ceil(num(p.minimo)*2-num(p.existencia))), costo:r2(P.costoRef(p))}))
    .sort((a,b) => a.prov.localeCompare(b.prov,'es') || a.n.localeCompare(b.n,'es'));
  const head = [...(mu?['Empresa']:[]), 'Proveedor','Producto','Código','Unidad','Hay','Mínimo','Pedir (sugerido)','Último costo','Monto a invertir'];
  const off = mu ? 1 : 0, L = i => X.encode_col(i + off);   // columnas: Proveedor=B/A …
  const cP = L(0), cQ = L(6), cC = L(7), cM = L(8);
  const ws = X.aoa_to_sheet([head]);
  const money_ = '"$"#,##0.00';
  rows.forEach((r, i) => {
    const R = i + 2;
    X.sheet_add_aoa(ws, [[...(mu?[r.emp]:[]), r.prov, r.n, r.c, r.u, r.hay, r.min, r.pedir, r.costo]], {origin:`A${R}`});
    ws[`${cM}${R}`] = {t:'n', v:r2(r.pedir*r.costo), f:`${cQ}${R}*${cC}${R}`, z:money_};
    ws[`${cC}${R}`].z = money_;
  });
  const last = rows.length + 1, rng = `${cP}2:${cP}${last}`, rngM = `${cM}2:${cM}${last}`;
  let R = last + 2;
  const put = (col, row, cell) => { ws[`${col}${row}`] = cell; };
  put(cP, R, {t:'s', v:'RESUMEN POR PROVEEDOR'}); put(L(1), R, {t:'s', v:'Productos'}); put(cM, R, {t:'s', v:'Dinero necesario'}); R++;
  const provs = [...new Set(rows.map(r => r.prov))];
  const r0 = R;
  for (const pv of provs){
    const its = rows.filter(r => r.prov === pv);
    put(cP, R, {t:'s', v:pv});
    put(L(1), R, {t:'n', v:its.length, f:`COUNTIF(${rng},${cP}${R})`});
    put(cM, R, {t:'n', v:r2(its.reduce((a,r)=>a+r.pedir*r.costo,0)), f:`SUMIF(${rng},${cP}${R},${rngM})`, z:money_});
    R++;
  }
  put(cP, R, {t:'s', v:'TOTAL GENERAL'});
  put(L(1), R, {t:'n', v:rows.length, f:`SUM(${L(1)}${r0}:${L(1)}${R-1})`});
  put(cM, R, {t:'n', v:r2(rows.reduce((a,r)=>a+r.pedir*r.costo,0)), f:`SUM(${cM}${r0}:${cM}${R-1})`, z:money_});
  ws['!ref'] = `A1:${cM}${R}`;
  ws['!cols'] = [...(mu?[{wch:14}]:[]), {wch:24},{wch:36},{wch:16},{wch:8},{wch:8},{wch:9},{wch:16},{wch:13},{wch:17}];
  ws['!autofilter'] = {ref:`A1:${cM}${last}`};
  const wb = X.book_new(); X.book_append_sheet(wb, ws, 'Pedido');
  const buf = XLSX.write(wb, {bookType:'xlsx', type:'array'});
  download(`pedido-${S.hoy}.xlsx`, new Blob([buf], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
}
function ajustar(p, real, motivo){
  const antes = num(p.existencia);
  P.addStock(p.id, r3(real - antes));
  editDia(d => d.ajustes.push({id:uid(), t:new Date().toISOString(), p:p.id, e:empOf(p), n:p.nombre, antes, despues:real, dif:r3(real-antes), costo:num(p.costo), motivo}));
  const dif = r3(real - antes);
  bit('inv', `Ajustó el inventario de "${p.nombre}": ${qtyFmt(antes, p.unidad)} → ${qtyFmt(real, p.unidad)} (${dif>0?'+':''}${dif}, ${money(r2(dif*num(p.costo)))} a costo)`, {imp:true, motivo, k:'ajuste'});
}
function renderConteo(){
  const box = $('#conteoBox'); const c = S.conteo; if (!box) return;
  if (!c){ box.innerHTML = ''; return; }
  box.innerHTML = `<div class="tablewrap"><table><thead><tr><th>Producto</th><th class="r">Contado</th></tr></thead><tbody>${c.items.map((it,i)=>`<tr><td>${esc(it.n)}</td><td class="r"><input type="number" data-ct="${i}" value="${esc(it.c)}" step="any" min="0" inputmode="decimal" aria-label="Cantidad contada de ${esc(it.n)}"></td></tr>`).join('')}</tbody></table></div>
    <div class="row"><button class="btn primary" id="ctOk">Comparar con el sistema</button><button class="btn ghost" id="ctNo">Cancelar conteo</button></div><div id="ctRes"></div>`;
  $$('[data-ct]', box).forEach(el => el.addEventListener('input', () => { c.items[+el.dataset.ct].c = el.value; ls.set('pos_conteo', c); }));
  $('#ctNo').onclick = () => { S.conteo = null; ls.set('pos_conteo', null); renderInventario(); };
  $('#ctOk').onclick = () => {
    const done = c.items.filter(it => it.c !== '');
    if (!done.length){ toast('Escribe al menos un conteo.'); return; }
    const res = done.map(it => { const p = S.prods.get(it.p); const sis = num(p?.existencia); const dif = r3(num(it.c) - sis); return {...it, prod:p, sis, dif, val:r2(dif*num(p?.costo))}; });
    const falt = r2(res.filter(r=>r.dif<0).reduce((a,r)=>a+r.val,0));
    $('#ctRes').innerHTML = `<div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>Producto</th><th class="r">Sistema</th><th class="r">Contado</th><th class="r">Diferencia</th><th class="r">A costo</th></tr></thead><tbody>${res.map(r=>`<tr><td>${esc(r.n)}</td><td class="r num">${qtyFmt(r.sis,r.u)}</td><td class="r num">${qtyFmt(num(r.c),r.u)}</td><td class="r dif ${r.dif<0?'neg':r.dif>0?'pos':''}">${r.dif>0?'+':''}${r3(r.dif)}</td><td class="r num">${money(r.val)}</td></tr>`).join('')}</tbody></table></div>
      <div class="banner ${falt<0?'bad':''}" style="margin-top:10px"><p>${falt<0?`Faltan productos por <b>${money(-falt)}</b> a costo.`:'Todo cuadra o sobra.'}</p><button class="btn primary" id="ctAplicar">Corregir inventario con lo contado</button></div>`;
    $('#ctAplicar').onclick = () => { for (const r of res) if (r.prod && r.dif !== 0) ajustar(S.prods.get(r.prod.id), r3(num(r.c)), 'Conteo sorpresa'); S.conteo = null; ls.set('pos_conteo', null); toast('Inventario corregido'); renderInventario(); };
  };
}
function bindPicker(inputSel, resSel, onPick){
  const inp = $(inputSel), res = $(resSel);
  const show = list => { res.innerHTML = list.length ? `<div class="results">${list.map(p=>`<button data-pid="${esc(p.id)}"><span>${esc(p.nombre)} <span class="muted small">${esc(p.codigo||'')}</span></span><span class="mono small">${qtyFmt(num(p.existencia),p.unidad)}</span></button>`).join('')}</div>` : ''; };
  inp.addEventListener('input', () => { const v = inp.value.trim(); if (v.length < 2){ show([]); return; } const ex = P.byCode(v); show(ex ? [ex] : P.search(v, 6)); });
  inp.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); const v = inp.value.trim(); const p = P.byCode(v) || P.search(v,1)[0]; if (p){ onPick(p); res.innerHTML=''; } else if (v) res.innerHTML = `<div class="hint">No encontré "${esc(v)}".</div>`; });
  res.addEventListener('click', e => { const b = e.target.closest('[data-pid]'); if (b){ const p = S.prods.get(b.dataset.pid); if (p){ onPick(p); res.innerHTML=''; } } });
}

/* ================= productos ================= */
function renderProductos(){
  const cats = P.cats(); const sel = $('#pCat'); const cv = sel.value;
  sel.innerHTML = `<option value="">Todas las categorías</option>` + cats.map(c=>`<option ${c===cv?'selected':''}>${esc(c)}</option>`).join('');
  const nEj = P.all().filter(p=>p.ejemplo).length;
  $('#ejemplosBanner').innerHTML = nEj ? `<div class="banner"><p>Hay <b>${nEj} productos de ejemplo</b> para que pruebes. Bórralos cuando cargues los tuyos.</p><span id="ejBox"><button class="btn" id="btnBorrarEj">Borrar ejemplos</button></span></div>` : '';
  if (nEj) $('#btnBorrarEj').onclick = () => { $('#ejBox').innerHTML = `<span class="confirmrow"><span class="small">¿Borrar los ${nEj}?</span><button class="btn danger solid" id="ejSi">Sí, borrar</button><button class="btn" id="ejNo">No</button></span>`;
    $('#ejNo').onclick = renderProductos; $('#ejSi').onclick = () => { bit('prod', `Borró ${nEj} productos de ejemplo`); for (const p of P.all().filter(p=>p.ejemplo)) P.remove(p.id); toast('Ejemplos borrados'); renderAll(); }; };
  const q = norm($('#pBuscar').value), cat = $('#pCat').value, f = $('#pFiltro').value;
  let list = P.all().filter(p => enEmp(p.emp) && (!cat || p.categoria === cat) && (!q || norm(p.nombre+' '+(p.codigo||'')).includes(q)) && (f!=='bajo' || P.low(p)) && (f!=='sin' || !p.codigo) && (f!=='neg' || num(p.existencia) < 0)
    && (f!=='margen' || (P.costoRef(p) > 0 && (margenDe(num(p.precio), P.costoRef(p)) ?? 0) < margenObj(p.categoria))));
  list.sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
  const total = list.length; list = list.slice(0, 400);
  if (!S.prods.size){ $('#prodTabla').innerHTML = `<div class="card empty"><strong>Aún no tienes productos</strong>Descarga la plantilla, llénala en Excel y súbela con "Importar Excel". También se crean al registrar compras.<div style="margin-top:10px"><button class="btn" id="btnEjemplos2">Cargar productos de ejemplo</button></div></div>`; $('#btnEjemplos2').onclick = cargarEjemplos; return; }
  if (!total){ $('#prodTabla').innerHTML = `<div class="card empty">Ningún producto coincide con la búsqueda.</div>`; return; }
  $('#prodTabla').innerHTML = `<div class="tablewrap"><table><thead><tr><th>Producto</th>${multi()?'<th>Empresa</th>':''}<th>Código</th><th>Categoría</th><th class="r">Último costo</th><th class="r">Precio</th><th class="r">Margen</th><th class="r">Mayoreo</th><th class="r">Existencia</th><th></th></tr></thead><tbody>
    ${list.map(p => { const c = esPrep(p) ? costoPrep(p) : P.costoRef(p); const mg = c > 0 ? margenDe(num(p.precio), c) : null; const ex = num(p.existencia);
      return `<tr><td style="min-width:180px"><b>${esc(p.nombre)}</b>${p.fav?' <span class="chip acc">favorito</span>':''}${p.ejemplo?' <span class="chip">ejemplo</span>':''}</td>${multi()?`<td>${empChip(p.emp)}</td>`:''}<td class="mono small">${esc(p.codigo||'—')}</td><td>${esc(p.categoria||'—')}</td>
      <td class="r num">${money(c)}</td><td class="r num">${money(p.precio)}${p.unidad==='kg'?'<span class="muted">/kg</span>':''}</td><td class="r"><span class="mg ${mgClass(mg,p.categoria)}">${pct(mg)}</span></td>
      <td class="r num">${num(p.precioMay)>0?money(p.precioMay)+(num(p.minMay)>0?` <span class="muted small">≥${num(p.minMay)}</span>`:''):'—'}</td>
      <td class="r">${esPrep(p) ? `<span class="chip acc" title="Se arma con ${p.receta.length} ingredientes">preparado · ${dispPrep(p)}</span>` : `<span class="chip ${ex<0?'bad':P.low(p)?'warn':''}">${qtyFmt(ex,p.unidad)}</span>${p.abre && S.prods.get(p.abre.p) ? `<div class="muted small">abre en ${num(p.abre.n)} pzas</div>` : ''}`}</td><td class="r"><button class="btn ghost sm" data-edit="${esc(p.id)}">Editar</button></td></tr>`; }).join('')}
    </tbody></table></div>${total>400?`<p class="muted small">Se muestran 400 de ${total}. Usa la búsqueda para encontrar los demás.</p>`:''}`;
}
['#pBuscar','#pCat','#pFiltro'].forEach(s => $(s).addEventListener('input', renderProductos));
$('#prodTabla').addEventListener('click', e => { const b = e.target.closest('[data-edit]'); if (b){ const p = S.prods.get(b.dataset.edit); if (p) prodModal(p); } });
$('#btnNuevoProd').onclick = () => prodModal({});

/* ================= Excel y descargas ================= */
function download(filename, data){
  try {
    const blob = data instanceof Blob ? data : new Blob([data], {type:'application/octet-stream'});
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch { toast('No se pudo descargar el archivo.'); }
}
function xlsxDownload(filename, sheets){
  if (!window.XLSX){ toast('No cargó el módulo de Excel.'); return; }
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length?rows:[{}]), name.slice(0,31));
  const buf = XLSX.write(wb, {bookType:'xlsx', type:'array'});
  download(filename, new Blob([buf], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
}
const prodRow = p => ({...(multi()?{Empresa:empNom(empOf(p))}:{}), Codigo:p.codigo||'', Nombre:p.nombre, Categoria:p.categoria||'', Unidad:p.unidad==='kg'?'kg':'pieza', Costo:P.costoRef(p), Precio:num(p.precio), 'Precio mayoreo':num(p.precioMay)||'', 'Mayoreo desde':num(p.minMay)||'', Existencia:num(p.existencia), Minimo:num(p.minimo)||'', Proveedor:p.proveedor||'', Favorito:p.fav?'Sí':''});
$('#btnPlantilla').onclick = () => xlsxDownload('plantilla-productos.xlsx', [['Productos', [
  {...(multi()?{Empresa:empNom('e1')}:{}), Codigo:'7501055300075', Nombre:'Refresco cola 600 ml', Categoria:'Bebidas', Unidad:'pieza', Costo:13.5, Precio:18, 'Precio mayoreo':16.5, 'Mayoreo desde':12, Existencia:24, Minimo:12, Proveedor:'Embotelladora', Favorito:'Sí'},
  {...(multi()?{Empresa:empNom('e2')}:{}), Codigo:'', Nombre:'Frijol negro a granel', Categoria:'Abarrotes', Unidad:'kg', Costo:24, Precio:32, 'Precio mayoreo':'', 'Mayoreo desde':'', Existencia:25, Minimo:5, Proveedor:'Central de abasto', Favorito:''}]]]);
$('#btnExportCat').onclick = () => xlsxDownload(`catalogo-${S.hoy}.xlsx`, [['Productos', P.all().filter(p => enEmp(p.emp)).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es')).map(prodRow)]]);
$('#fileImport').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!window.XLSX){ toast('No cargó el módulo de Excel.'); return; }
  try { const wb = XLSX.read(await f.arrayBuffer(), {type:'array'}); importPreview(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {defval:''})); }
  catch { toast('No pude leer ese archivo. Guárdalo como .xlsx o .csv.'); }
});
function mapRow(r){
  const g = {}; for (const [k,v] of Object.entries(r)) g[norm(k).replace(/[^a-z ]/g,'').trim()] = v;
  const pick = (...ks) => { for (const k of ks) if (g[k] !== undefined && g[k] !== '') return g[k]; return ''; };
  const un = norm(pick('unidad','unidad de venta','se vende por'));
  return { codigo:String(pick('codigo','codigo de barras','clave','sku','barcode')).trim(), nombre:String(pick('nombre','descripcion','producto','descripcion del producto')).trim(),
    categoria:String(pick('categoria','departamento','departamentocategoria','linea')).trim(), unidad: /kg|kilo|granel/.test(un)?'kg':'pza',
    costo:num(pick('costo','precio compra','costo unitario','ultimo costo')), precio:num(pick('precio','precio venta','precio de venta','precio menudeo','precio publico')),
    precioMay:num(pick('precio mayoreo','mayoreo','precio de mayoreo')), minMay:num(pick('mayoreo desde','minimo mayoreo','a partir de')),
    existencia:pick('existencia','stock','inventario','cantidad'), minimo:num(pick('minimo','stock minimo','minimo para resurtir')), proveedor:String(pick('proveedor')).trim(),
    fav: /^(si|sí|x|1|true)$/i.test(String(pick('favorito','fav')).trim()), empTxt: String(pick('empresa','razon social','almacen')).trim() };
}
/* Empresa escrita en el Excel: "1", "2", "Empresa 2" o el nombre/abreviatura que tenga en Ajustes */
function empDeTexto(t){
  const v = norm(t); if (!v) return null;
  for (const id of EMP_IDS){ const e = empInfo(id); if ([norm(e.nombre), norm(e.corto||''), id].filter(Boolean).includes(v)) return id; }
  if (/(^|\D)2$/.test(v)) return 'e2'; if (/(^|\D)1$/.test(v)) return 'e1';
  return null;
}
function importPreview(rows){
  const items = rows.map(mapRow).filter(r => r.nombre);
  const nuevos = [], act = [], malos = [];
  for (const r of items){ if (r.precio <= 0){ malos.push(r); continue; } const ex = r.codigo ? P.byCode(r.codigo) : P.all().find(p => !p.codigo && norm(p.nombre) === norm(r.nombre)); (ex ? act : nuevos).push({r, ex}); }
  const m = openModal(`
    <div class="modal-h"><div><div class="lbl">Importar productos</div><h2>${items.length} productos en el archivo</h2></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="sum"><span>Nuevos</span><span class="num">${nuevos.length}</span><span>Ya existen y se actualizarán</span><span class="num">${act.length}</span><span>Sin precio (se omiten)</span><span class="num">${malos.length}</span></div>
    <label class="switch" style="margin-top:12px"><input type="checkbox" id="impExist" checked> Usar la existencia del archivo en los que ya existen</label>
    ${multi()?`<div class="field" style="margin-top:12px"><span>Empresa para los productos nuevos que no la indiquen en la columna "Empresa"</span>${empRadios('impEmp', empDefault())}${items.some(r=>r.empTxt && !empDeTexto(r.empTxt))?'<div class="small" style="color:var(--warn)">Hay valores en la columna Empresa que no reconozco; esos productos usarán la empresa de aquí arriba.</div>':''}</div>`:''}
    ${items.length?`<div class="tablewrap" style="margin-top:12px;max-height:280px;overflow:auto"><table><thead><tr><th>Nombre</th><th>Código</th><th class="r">Costo</th><th class="r">Precio</th><th class="r">Exist.</th></tr></thead><tbody>${items.slice(0,60).map(r=>`<tr><td>${esc(r.nombre)}</td><td class="mono small">${esc(r.codigo||'—')}</td><td class="r num">${money(r.costo)}</td><td class="r num">${money(r.precio)}</td><td class="r num">${esc(r.existencia===''?'—':r.existencia)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">No encontré columnas reconocibles. Usa la plantilla.</p>'}
    <div class="modal-f"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="impOk" ${nuevos.length+act.length?'':'disabled'}>Importar ${nuevos.length+act.length}</button></div>`, {wide:true});
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  $('#impOk', m).onclick = () => {
    const useEx = $('#impExist', m).checked; const now = new Date().toISOString(); const impEmp = multi() ? empId(radioVal(m,'impEmp')) : 'e1';
    let cPrecio = 0, cExis = 0; const cambiosDet = [];
    for (const {r, ex} of [...nuevos, ...act]){
      if (ex && num(ex.precio) !== num(r.precio)){ cPrecio++; cambiosDet.push(`${r.nombre}: ${money(ex.precio)} → ${money(r.precio)}`); }
      if (ex && useEx && r.existencia !== '' && r3(num(r.existencia)) !== r3(num(ex.existencia))) cExis++;
      const base = ex ? {...ex} : {id: r.codigo && !S.prods.has(safeId(r.codigo)) ? safeId(r.codigo) : 'p'+uid(), fav:false};
      const np = {...base, codigo:r.codigo||base.codigo||'', nombre:r.nombre, categoria:r.categoria||base.categoria||'', unidad:r.unidad, costo:r.costo||num(base.costo), ultCosto:r.costo||P.costoRef(base), precio:r.precio, precioMay:r.precioMay, minMay:r.minMay, minimo:r.minimo, proveedor:r.proveedor||base.proveedor||'', fav: r.fav || !!base.fav, actualizado:now, emp: (multi() && empDeTexto(r.empTxt)) || (ex ? empOf(ex) : impEmp)};
      delete np.ejemplo;
      const exAnt = ex ? num(ex.existencia) : 0;
      P.save(np);
      if ((!ex || useEx) && r.existencia !== '') P.addStock(np.id, r3(num(r.existencia) - exAnt));
    }
    bit('prod', `Importó Excel de productos: ${nuevos.length} nuevos, ${act.length} actualizados${cPrecio?`, ${cPrecio} cambios de precio`:''}${cExis?`, ${cExis} cambios de existencia`:''}`, {imp: !!(cPrecio || cExis), k: cPrecio ? 'precio' : '', det: cambiosDet.slice(0, 40).join(' · ')});
    closeModal(); toast(`${nuevos.length+act.length} productos importados.`); renderAll();
  };
}

/* ================= gastos ================= */
const CATS_GASTO = ['Renta','Luz','Agua','Gas','Sueldos','Internet y teléfono','Bolsas y desechables','Limpieza del local','Mantenimiento','Impuestos y trámites','Transporte y gasolina','Otros'];
function renderGastos(){
  const mes = S.hoy.slice(0,7); const all = [...S.gastos.values()].filter(g => !empF() || gastoDe(g, empF()) > 0).sort((a,b)=>((b.fecha||'')+(b.t||'')).localeCompare((a.fecha||'')+(a.t||'')));
  const delMes = all.filter(g => (g.fecha||'').startsWith(mes)); const totMes = r2(delMes.reduce((a,g)=>a+gastoDe(g, empF()),0));
  const porCat = new Map(); for (const g of delMes) porCat.set(g.cat, (porCat.get(g.cat)||0) + gastoDe(g, empF()));
  const cats = [...porCat].sort((a,b)=>b[1]-a[1]); const maxC = cats[0]?.[1] || 1;
  $('#gastosBox').innerHTML = `
    <h2 style="margin-bottom:12px">Gastos${empF()?' de '+esc(empNom(empF())):' de la tienda'}</h2>
    <div class="cols">
      <div class="card stack">
        <h3>Registrar gasto</h3>
        <div class="fgrid">
          <label class="field"><span>Fecha</span><input type="date" id="gFecha" value="${S.hoy}"></label>
          <label class="field"><span>Tipo</span><select id="gCat">${CATS_GASTO.map(c=>`<option>${c}</option>`).join('')}</select></label>
          <label class="field"><span>Monto</span><input type="number" id="gMonto" min="0" step="any" inputmode="decimal"></label>
        </div>
        <label class="field"><span>Concepto</span><input type="text" id="gConc" placeholder="Recibo de luz del bimestre"></label>
        ${multi()?`<div class="field"><span>¿De qué empresa es el gasto?</span>${empRadios('gEmp', empF() || 'ambas', {ambas:true})}</div>`:''}
        <label class="switch"><input type="checkbox" id="gCaja"> Lo pagué con efectivo de la caja</label>
        <div class="row"><button class="btn primary" id="gOk">Guardar gasto</button></div>
      </div>
      <div class="card stack">
        <div class="spread"><h3>Este mes</h3><span class="mono" style="font-weight:600">${money(totMes)}</span></div>
        ${cats.length?`<div class="bars-h">${cats.map(([c,v])=>`<div class="barrow"><span>${esc(c)}</span><span class="mono" style="text-align:right">${money(v)}</span><span class="track"><i style="width:${(v/maxC*100).toFixed(1)}%"></i></span></div>`).join('')}</div>`:'<p class="muted small">Sin gastos este mes. Registra renta, luz, sueldos… así el reporte te da tu ganancia real.</p>'}
      </div>
    </div>
    <div class="stack" style="margin-top:20px"><h3>Últimos gastos</h3>
      ${all.length?`<div class="tablewrap"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Concepto</th><th class="r">Monto</th><th></th></tr></thead><tbody>${all.slice(0,60).map(g=>`<tr><td>${fechaCorta(g.fecha)}</td><td>${esc(g.cat)}</td><td>${esc(g.concepto||'')}${g.caja?' <span class="chip">de caja</span>':''} ${multi()?(g.emp==='ambas'?'<span class="chip">las dos</span>':empChip(g.emp)):''}</td><td class="r num">${money(g.monto)}${empF()&&g.emp==='ambas'?`<div class="muted small">le toca ${money(gastoDe(g, empF()))}</div>`:''}</td><td class="r"><span data-gbox="${g.id}"><button class="btn ghost sm" data-gdel="${g.id}">Borrar</button></span></td></tr>`).join('')}</tbody></table></div>`:'<div class="card empty">Aún no hay gastos registrados.</div>'}
    </div>`;
  $('#gOk').onclick = () => {
    const monto = r2(num($('#gMonto').value)); if (monto <= 0){ $('#gMonto').focus(); return; }
    const caja = $('#gCaja').checked; const cat = $('#gCat').value; const concepto = $('#gConc').value.trim();
    const emp = multi() ? (radioVal(document, 'gEmp') === 'ambas' ? 'ambas' : empId(radioVal(document, 'gEmp'))) : 'e1';
    if (caja && !salidaCaja(monto, `${cat}${concepto?': '+concepto:''}`, multi() ? emp : undefined, 'gasto')){ toast('Para pagar con efectivo de la caja, primero ábrela.'); return; }
    const gf = $('#gFecha').value || S.hoy;
    saveDoc('gastos', {id:uid(), fecha:gf, t:new Date().toISOString(), cat, concepto, monto, caja:caja?1:0, emp});
    bit('gasto', `Registró gasto de ${cat}${concepto?': '+concepto:''} por ${money(monto)}${caja?' (de la caja)':''}${gf < S.hoy ? ' · con fecha anterior ('+fechaCorta(gf)+')' : ''}`, {imp: gf < S.hoy});
    toast('Gasto guardado'); renderGastos();
  };
}
$('#gastosBox').addEventListener('click', e => {
  const b = e.target.closest('[data-gdel]'); if (b){ const id = b.dataset.gdel; $(`[data-gbox="${id}"]`).innerHTML = `<span class="confirmrow"><button class="btn danger solid sm" data-gsi="${id}">Borrar</button><button class="btn sm" data-gno>No</button></span>`; return; }
  if (e.target.closest('[data-gno]')){ renderGastos(); return; }
  const s = e.target.closest('[data-gsi]'); if (s){ const g = S.gastos.get(s.dataset.gsi); if (!g) return;
    const borra = motivo => { bit('gasto', `Borró el gasto de ${g.cat}${g.concepto?': '+g.concepto:''} del ${fechaCorta(g.fecha)} por ${money(g.monto)}`, {imp:true, motivo}); delDoc('gastos', g.id); toast('Gasto borrado'); renderGastos(); };
    if (g.fecha < S.hoy) pedirPin({titulo:'Borrar gasto de un día anterior', texto:`${esc(g.cat)} del ${fechaCorta(g.fecha)} por ${money(g.monto)}.`, motivo:true, pin:false, boton:'Borrar'}).then(r => { if (r) borra(r.motivo); else renderGastos(); });
    else borra(''); }
});

/* ================= reportes ================= */
function rangoFechas(r){
  const d = new Date(); const t = ymd(d);
  if (r==='hoy') return [t,t];
  if (r==='ayer'){ const s = addDays(t,-1); return [s,s]; }
  if (r==='7') return [addDays(t,-6), t];
  if (r==='mes') return [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), t];
  if (r==='mesant') return [ymd(new Date(d.getFullYear(), d.getMonth()-1, 1)), ymd(new Date(d.getFullYear(), d.getMonth(), 0))];
  const a = $('#rDesde').value || t, b = $('#rHasta').value || t; return a <= b ? [a,b] : [b,a];
}
$('#rangoSeg').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (!b) return; S.rango = b.dataset.r; $('#customRange').hidden = S.rango !== 'custom'; if (S.rango==='custom' && !$('#rDesde').value){ $('#rDesde').value = S.hoy; $('#rHasta').value = S.hoy; } loadReporte(); });
$('#rAplicar').onclick = loadReporte;
function loadReporte(){
  $$('#rangoSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.r === S.rango));
  const [a,b] = rangoFechas(S.rango);
  const inR = f => f >= a && f <= b;
  const allT = ticketsDe(a,b), allG = [...S.gastos.values()].filter(g => inR(g.fecha)), allC = [...S.compras.values()].filter(c => inR(c.fecha));
  const dias = [...M('dias').values()].filter(d => inR(d.fecha));
  S.repCache = {a, b, e:empF(), allT, allG, allC, dias, tickets:allT.filter(t => enEmp(t.e)), compras:allC.filter(c => enEmp(c.emp)), gastos:allG.filter(g => gastoDe(g, empF()) > 0)};
  renderReporte();
}
function chartBars(data, {h=200, label=d=>d.k}={}){
  if (!data.length) return '';
  const W_ = Math.max(320, data.length*36), padL = 56, padB = 26, padT = 10, iw = W_-padL-8, ih = h-padB-padT;
  const max = Math.max(...data.map(d=>d.v), 1); const step = Math.pow(10, Math.floor(Math.log10(max))); const nice = Math.ceil(max/step)*step;
  const y = v => padT + ih - (v/nice)*ih; const bw = iw/data.length; const every = Math.ceil(data.length/14);
  return `<div style="overflow-x:auto"><svg class="chart" viewBox="0 0 ${W_} ${h}" style="min-width:${Math.min(W_,600)}px" role="img" aria-label="Gráfica de ventas">
    ${[0, nice/2, nice].map(t=>`<line class="grid" x1="${padL}" x2="${W_-8}" y1="${y(t)}" y2="${y(t)}"/><text x="${padL-6}" y="${y(t)+4}" text-anchor="end">${t>=1000?'$'+(t/1000).toLocaleString('es-MX',{maximumFractionDigits:1})+'k':'$'+Math.round(t)}</text>`).join('')}
    ${data.map((d,i)=>`<rect class="bar" x="${padL+i*bw+bw*0.15}" y="${y(d.v)}" width="${bw*0.7}" height="${Math.max(0, padT+ih-y(d.v))}" rx="3"><title>${esc(label(d))}: ${money(d.v)}</title></rect>${i%every===0?`<text x="${padL+i*bw+bw/2}" y="${h-8}" text-anchor="middle">${esc(label(d))}</text>`:''}`).join('')}
  </svg></div>`;
}
const ajusteEmp = x => x.e || S.prods.get(x.p)?.emp;
function mermasDe(dias, e){ return r2(dias.flatMap(d=>d.ajustes||[]).filter(x => x.dif < 0 && (!e || empId(ajusteEmp(x)) === e)).reduce((s,x)=>s+(-x.dif*x.costo),0)); }
/* Resumen de una empresa (o de las dos si e = '') para la tabla comparativa */
function resumenEmp(c, e){
  const ok = c.allT.filter(t => !t.x && (!e || empId(t.e) === e));
  const total = r2(ok.reduce((s,t)=>s+t.total,0)), util = r2(ok.reduce((s,t)=>s+t.total-t.costo,0));
  const gastos = r2(c.allG.reduce((s,g)=>s+gastoDe(g, e),0)), mermas = mermasDe(c.dias, e);
  const compras = r2(c.allC.filter(k => !e || empId(k.emp) === e).reduce((s,k)=>s+num(k.total),0));
  return {tickets: ok.length, total, util, gastos, mermas, neta: r2(util-gastos-mermas), compras};
}
function renderReporte(){
  const c = S.repCache; if (!c) return;
  const {a, b} = c; const ok = c.tickets.filter(t=>!t.x);
  const can = !c.e ? new Set(c.tickets.filter(t=>t.x).map(t => t.g || t.id)).size : c.tickets.length - ok.length;
  const total = r2(ok.reduce((s,t)=>s+t.total,0)), costo = r2(ok.reduce((s,t)=>s+t.costo,0)), util = r2(total-costo);
  const by = m => r2(ok.filter(t=>t.pago===m).reduce((s,t)=>s+t.total,0));
  const gastos = r2(c.gastos.reduce((s,g)=>s+gastoDe(g, c.e),0));
  const mermas = mermasDe(c.dias, c.e);
  const neta = r2(util - gastos - mermas);
  const comprado = r2(c.compras.reduce((s,k)=>s+num(k.total),0));
  const varios = r2(ok.flatMap(t=>t.items).filter(i=>i.v).reduce((s,i)=>s+i.imp,0));
  const titulo = (a===b ? fechaLarga(a) : `${fechaCorta(a)} – ${fechaCorta(b)}`) + (multi() ? ' · ' + (c.e ? empNom(c.e) : 'las dos empresas') : '');
  // comparativo contra el periodo anterior de la misma duración
  const nd = Math.round((parseYmd(b)-parseYmd(a))/864e5)+1; const pa = addDays(a,-nd), pb = addDays(a,-1);
  const prevTot = r2(ticketsDe(pa,pb).filter(t=>!t.x && enEmp(t.e)).reduce((s,t)=>s+t.total,0));
  const vsPrev = prevTot > 0 ? (total-prevTot)/prevTot : null;
  let chart;
  if (a === b){
    const hrs = new Map(); for (const t of ok){ const h = new Date(t.t).getHours(); hrs.set(h, (hrs.get(h)||0)+t.total); }
    const hs = [...hrs.keys()]; const lo = hs.length?Math.min(...hs):8, hi = hs.length?Math.max(...hs):20;
    const data = []; for (let h=lo; h<=hi; h++) data.push({k:h, v:r2(hrs.get(h)||0)});
    chart = ok.length ? `<h3 style="margin-bottom:8px">Ventas por hora</h3>${chartBars(data,{label:d=>pad(d.k)+'h'})}` : '';
  } else {
    const days = new Map(); for (let s = a; s <= b; s = addDays(s,1)) days.set(s, 0);
    for (const t of ok) days.set(t.fecha, (days.get(t.fecha)||0)+t.total);
    chart = `<h3 style="margin-bottom:8px">Ventas por día</h3>${chartBars([...days].map(([k,v])=>({k, v:r2(v)})), {label:d=>fechaCorta(d.k)})}`;
  }
  const prod = new Map();
  for (const t of ok) for (const i of t.items){ const key = i.p+(i.v?i.n:''); const e = prod.get(key) || {n:i.n, u:i.u, q:0, v:0, g:0}; e.q += i.q; e.v += i.imp; e.g += i.imp - i.q*i.co; prod.set(key, e); }
  const top = [...prod.values()].sort((x,y)=>y.v-x.v).slice(0,15); const topMax = top[0]?.v || 1;
  const cortes = c.dias.flatMap(d => (d.cortes||[]).map(k => ({...k, fecha:d.fecha}))).sort((x,y)=>(x.fecha+x.inicio).localeCompare(y.fecha+y.inicio));
  const provT = new Map(); for (const k of c.compras) provT.set(k.prov, (provT.get(k.prov)||0)+num(k.total));
  const gCat = new Map(); for (const g of c.gastos) gCat.set(g.cat, (gCat.get(g.cat)||0)+gastoDe(g, c.e));
  const nVentas = multi() && !c.e ? new Set(ok.map(t => t.g || t.id)).size : ok.length;
  const compEmp = multi() && !c.e ? (() => { const R = Object.fromEntries(EMP_IDS.map(id => [id, resumenEmp(c, id)])); const T = resumenEmp(c, '');
    const row = (lbl, k, cls='') => `<tr><td>${lbl}</td>${EMP_IDS.map(id => `<td class="r num ${cls && R[id][k]<0?'dif neg':''}">${k==='tickets'?R[id][k]:money(R[id][k])}</td>`).join('')}<td class="r num"><b>${k==='tickets'?T[k]:money(T[k])}</b></td></tr>`;
    return `<div class="card stack" style="margin-top:16px"><h3>Por empresa</h3><div class="tablewrap"><table><thead><tr><th></th>${EMP_IDS.map(id=>`<th class="r">${empChip(id)}</th>`).join('')}<th class="r">Las dos</th></tr></thead><tbody>
      ${row('Tickets','tickets')}${row('Ventas','total')}${row('Ganancia bruta','util')}${row('Gastos','gastos')}${row('Mermas','mermas')}${row('<b>Ganancia neta</b>','neta','dif')}${row('Compras a proveedores','compras')}
      </tbody></table></div><p class="muted small">Los gastos marcados "las dos" se reparten mitad y mitad. Una venta con productos de las dos empresas cuenta un ticket en cada una.</p></div>`; })() : '';
  $('#rep').innerHTML = `
    <h2 style="margin-bottom:12px;text-transform:capitalize">${esc(titulo)}</h2>
    <div class="kpis">
      <div class="kpi hl"><div class="lbl">Ventas</div><div class="v">${money(total)}</div><div class="d">${nVentas} ventas${can?` · ${can} canceladas`:''}${vsPrev!==null?` · ${vsPrev>=0?'▲':'▼'} ${Math.abs(Math.round(vsPrev*100))}% vs periodo anterior`:''}</div></div>
      <div class="kpi"><div class="lbl">Ganancia bruta</div><div class="v">${money(util)}</div><div class="d">${total?Math.round(util/total*100):0}% de lo vendido</div></div>
      <div class="kpi"><div class="lbl">Gastos y mermas</div><div class="v">${money(gastos+mermas)}</div><div class="d">gastos ${money(gastos)} · mermas ${money(mermas)}</div></div>
      <div class="kpi ${neta<0?'neg':''}"><div class="lbl">Ganancia neta</div><div class="v">${money(neta)}</div><div class="d">lo que te queda de verdad</div></div>
      <div class="kpi"><div class="lbl">Venta promedio</div><div class="v">${money(nVentas?total/nVentas:0)}</div><div class="d">por cliente</div></div>
      <div class="kpi"><div class="lbl">Compras a proveedores</div><div class="v">${money(comprado)}</div><div class="d">${c.compras.length} compras</div></div>
    </div>
    ${compEmp}
    ${!c.tickets.length ? `<div class="card empty" style="margin-top:16px"><strong>Sin ventas en este periodo</strong>Cuando se cobre, aquí verás ventas, ganancia y lo más vendido.</div>` : `
    <div class="card" style="margin-top:16px">${chart}</div>
    <div class="cols" style="margin-top:16px">
      <div class="card stack"><h3>Lo más vendido</h3><div class="bars-h">${top.map(p=>`<div class="barrow"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.n)} <span class="muted small">· ${qtyFmt(p.q,p.u)}</span></span><span class="mono" style="text-align:right">${money(p.v)}</span><span class="track"><i style="width:${(p.v/topMax*100).toFixed(1)}%"></i></span></div>`).join('')}</div></div>
      <div class="card stack"><h3>Lo que más te deja</h3><div class="tablewrap"><table><thead><tr><th>Producto</th><th class="r">Ganancia</th><th class="r">Margen</th></tr></thead><tbody>${[...prod.values()].sort((x,y)=>y.g-x.g).slice(0,10).map(p=>`<tr><td>${esc(p.n)}</td><td class="r num">${money(p.g)}</td><td class="r num">${p.v?Math.round(p.g/p.v*100):0}%</td></tr>`).join('')}</tbody></table></div>
        <div class="sum small"><span>Efectivo</span><span class="num">${money(by('efectivo'))}</span><span>Tarjeta</span><span class="num">${money(by('tarjeta'))}</span><span>Transferencia</span><span class="num">${money(by('transferencia'))}</span>${varios?`<span>Vendido como "Varios" (sin registrar)</span><span class="num" style="color:var(--warn)">${money(varios)}</span>`:''}</div></div>
    </div>`}
    <div class="cols" style="margin-top:16px">
      <div class="card stack"><h3>Compras por proveedor</h3>${provT.size?`<div class="sum">${[...provT].sort((x,y)=>y[1]-x[1]).map(([k,v])=>`<span>${esc(k)}</span><span class="num">${money(v)}</span>`).join('')}</div>`:'<p class="muted small">Sin compras en este periodo.</p>'}</div>
      <div class="card stack"><h3>Gastos por tipo</h3>${gCat.size?`<div class="sum">${[...gCat].sort((x,y)=>y[1]-x[1]).map(([k,v])=>`<span>${esc(k)}</span><span class="num">${money(v)}</span>`).join('')}</div>`:'<p class="muted small">Sin gastos en este periodo.</p>'}</div>
    </div>
    <div class="stack" style="margin-top:16px"><h3>Cortes de caja</h3>${c.e ? '<p class="muted small">El cajón es uno solo para las dos empresas: los cortes se ven en "Las dos". En cada corte viene cuánto le toca a cada empresa.</p>' : cortes.length?`<div class="tablewrap"><table><thead><tr><th>Fecha</th><th>Turno</th><th>Horario</th><th class="r">Vendido</th><th class="r">Debía haber</th><th class="r">Contado</th><th class="r">Diferencia</th><th>Nota</th></tr></thead><tbody>${cortes.map(k=>`<tr><td>${fechaCorta(k.fecha)}</td><td>${k.tu}${k.ciego?' <span class="chip">ciego</span>':''}</td><td class="mono">${hhmm(k.inicio)}–${hhmm(k.fin)}</td><td class="r num">${money(k.total)}</td><td class="r num">${money(k.esperado)}</td><td class="r num">${money(k.contado)}</td><td class="r dif ${k.dif<0?'neg':k.dif>0?'pos':''}">${k.dif>0?'+':''}${money(k.dif)}</td><td class="small">${esc(k.nota||'')}${multi()&&k.pe?`<div class="muted">${EMP_IDS.map(id=>`${esc(empCorto(id))}: ${money(k.pe[id]?.total||0)}`).join(' · ')}</div>`:''}</td></tr>`).join('')}</tbody></table></div>`:`<div class="card empty">Sin cortes en este periodo.</div>`}</div>`;
}
function renderVivo(){
  const ok = todayTickets().filter(t=>!t.x && enEmp(t.e)); const tu = turnoAbierto(); const total = r2(ok.reduce((s,t)=>s+t.total,0)); const util = r2(ok.reduce((s,t)=>s+t.total-t.costo,0));
  const last = ok[ok.length-1]; const r = tu ? resumenTurno(tu) : null; const low = P.all().filter(p => enEmp(p.emp)).filter(P.low).length;
  const nv = new Set(ok.map(t => t.g || t.id)).size;
  const split = multi() && !empF() ? EMP_IDS.map(id => `${esc(empCorto(id))} ${money(ok.filter(t=>empId(t.e)===id).reduce((s,t)=>s+t.total,0))}`).join(' · ') : '';
  $('#vivoLbl').textContent = last ? `Última venta a las ${hhmm(last.t)}` : 'Sin ventas todavía';
  $('#vivo').innerHTML = `
    <div class="kpi hl"><div class="lbl">Vendido ${fechaCaja()!==S.hoy?'en el turno desde el '+fechaCorta(fechaCaja()):'hoy'}${empF()?' · '+esc(empCorto(empF())):''}</div><div class="v">${money(total)}</div><div class="d">${nv} ventas${split?'<br>'+split:''}</div></div>
    <div class="kpi"><div class="lbl">Ganancia hoy</div><div class="v">${money(util)}</div></div>
    <div class="kpi"><div class="lbl">Efectivo en caja${multi()?' (las dos)':''}</div><div class="v">${r?money(r.esperado):'—'}</div><div class="d">${r?`Turno ${tu.num} abierto desde ${fechaCaja()!==S.hoy?fechaCorta(fechaCaja())+' ':''}${hhmm(tu.inicio)}`:'Caja cerrada'}</div></div>
    <div class="kpi"><div class="lbl">Por resurtir</div><div class="v">${low}</div><div class="d">productos en su mínimo</div></div>`;
}
$('#btnExportVentas').onclick = () => {
  const c = S.repCache; if (!c){ toast('Primero carga un periodo.'); return; }
  const det = [], vts = [];
  for (const t of c.tickets.slice().sort((x,y)=>x.t.localeCompare(y.t))){
    const E = multi() ? {Empresa:empNom(empId(t.e))} : {};
    vts.push({...E, Fecha:t.fecha, Hora:hhmm(t.t), Folio:t.f, ...(multi()?{'Venta (grupo)':t.g||t.id}:{}), Turno:t.tu, Pago:t.pago, Total:t.total, Costo:t.costo, Ganancia:r2(t.total-t.costo), Estado:t.x?'Cancelada':'OK'});
    for (const i of t.items) det.push({...E, Fecha:t.fecha, Hora:hhmm(t.t), Folio:t.f, Producto:i.n, Codigo:i.c, Cantidad:i.q, Unidad:i.u, Precio:i.pr, Importe:i.imp, Costo:r2(i.q*i.co), Mayoreo:i.m?'Sí':'', Estado:t.x?'Cancelada':'OK'});
  }
  const cortes = c.dias.flatMap(d => (d.cortes||[]).map(k => ({Fecha:d.fecha, Turno:k.tu, Inicio:hhmm(k.inicio), Fin:hhmm(k.fin), Fondo:k.fondo, Efectivo:k.ef, Tarjeta:k.ta, Transferencia:k.tr, Entradas:k.ent, Salidas:k.sal, 'Debía haber':k.esperado, Contado:k.contado, Diferencia:k.dif, Nota:k.nota||''})));
  const compras = c.compras.flatMap(k => k.items.map(i => ({...(multi()?{Empresa:empNom(empId(k.emp))}:{}), Fecha:k.fecha, Proveedor:k.prov, Folio:k.folio||'', Producto:i.n, Piezas:i.pzas, Importe:i.imp, 'Costo por pieza':i.cr, 'Precio de venta':i.precio, Margen:i.precio?Math.round((i.precio-i.cr)/i.precio*100)+'%':'', Pago:k.pago})));
  const gastos = c.gastos.map(g => ({...(multi()?{Empresa: g.emp==='ambas'?'Las dos':empNom(empId(g.emp))}:{}), Fecha:g.fecha, Tipo:g.cat, Concepto:g.concepto||'', Monto:num(g.monto), ...(multi()&&c.e?{'Le toca':gastoDe(g, c.e)}:{})}));
  const hojas = [['Ventas', vts], ['Detalle de ventas', det], ['Compras', compras], ['Gastos', gastos]];
  if (multi() && !c.e) hojas.unshift(['Por empresa', [...EMP_IDS.map(id => [empNom(id), resumenEmp(c, id)]), ['Las dos', resumenEmp(c, '')]].map(([n, r]) => ({Empresa:n, Tickets:r.tickets, Ventas:r.total, 'Ganancia bruta':r.util, Gastos:r.gastos, Mermas:r.mermas, 'Ganancia neta':r.neta, Compras:r.compras}))]);
  if (!c.e) hojas.push(['Cortes', cortes]);
  xlsxDownload(`reporte-${c.a}_a_${c.b}${c.e?'-'+safeId(empCorto(c.e)):''}.xlsx`, hojas);
};

/* ================= ajustes ================= */
function syncCard(){
  const st = Sync.state, c = Sync.cfg();
  if (st === 'off') return `
    <div class="card stack">
      <h3>Ver la tienda desde otros equipos</h3>
      <p class="muted small">Ahora todo se guarda solo en <b>este equipo</b>. Para ver ventas e inventario desde tu Mac o tu celular, conecta una cuenta gratuita de Supabase (una sola vez). La guía paso a paso está en el archivo <b>GUIA.md</b>.</p>
      <label class="field"><span>Project URL</span><input type="text" id="sbUrl" placeholder="https://xxxxx.supabase.co" autocomplete="off" spellcheck="false"></label>
      <label class="field"><span>Publishable key (o anon key)</span><input type="text" id="sbKey" placeholder="sb_publishable_… o eyJ…" autocomplete="off" spellcheck="false"></label>
      <div class="row"><button class="btn primary" id="sbConectar">Conectar</button></div>
    </div>`;
  if (st === 'login') return `
    <div class="card stack">
      <h3>Entrar a la cuenta de la tienda</h3>
      ${Sync.err?`<div class="banner warn"><p>${esc(Sync.err)}</p></div>`:''}
      <p class="muted small">Usa el mismo correo y contraseña en todos los equipos de la tienda. La primera vez, elige "Crear cuenta de la tienda".</p>
      <label class="field"><span>Correo</span><input type="email" id="sbMail" autocomplete="username"></label>
      <label class="field"><span>Contraseña</span><input type="password" id="sbPass" autocomplete="current-password"></label>
      <div class="small" id="sbErr" style="color:var(--bad)"></div>
      <div class="row"><button class="btn primary" id="sbEntrar">Entrar</button><button class="btn" id="sbCrear">Crear cuenta de la tienda</button><button class="btn ghost sm" id="sbQuitar">Usar otra conexión</button></div>
    </div>`;
  return `
    <div class="card stack">
      <h3>Sincronización entre equipos</h3>
      ${st==='error'?`<div class="banner bad"><p>${esc(Sync.err)}</p></div>`:''}
      ${st==='offline'?`<div class="banner warn"><p>Sin internet. Todo se sigue guardando en este equipo y se subirá al volver.</p></div>`:''}
      <div class="sum small"><span>Cuenta</span><span>${esc(Sync.session?.user?.email||'')}</span><span>Última sincronización</span><span>${Sync.lastOk?Sync.lastOk.toLocaleTimeString('es-MX'):'—'}</span><span>Cambios por subir</span><span class="num">${Sync.pending()}</span></div>
      <div class="stack" style="gap:6px"><div class="lbl">Enlace para conectar otro equipo</div><p class="muted small">Ábrelo en tu Mac o celular (mándatelo por WhatsApp) y entra con el mismo correo y contraseña.</p><div class="codebox" id="sbLink">${esc(Sync.linkFor())}</div></div>
      <div class="row"><button class="btn" id="sbCopiar">Copiar enlace</button><button class="btn" id="sbAhora">Sincronizar ahora</button><span id="sbOutBox"><button class="btn ghost" id="sbSalir">Cerrar sesión</button></span></div>
    </div>`;
}
function bindSync(){
  const con = $('#sbConectar'); if (con) con.onclick = async () => {
    const url = $('#sbUrl').value.trim().replace(/\/+$/,''), key = $('#sbKey').value.trim();
    if (!/^https:\/\/[^\s]+$/.test(url)){ toast('Pega la Project URL completa (empieza con https://).'); return; }
    if (key.length < 20){ toast('Pega la llave completa.'); return; }
    Sync.setCfg({url, key}); await Sync.init(); renderAjustes();
  };
  const en = $('#sbEntrar'), cr = $('#sbCrear');
  const go = async fn => { const mail = $('#sbMail').value.trim(), pass = $('#sbPass').value; if (!mail || pass.length < 6){ $('#sbErr').textContent = 'Escribe tu correo y una contraseña de al menos 6 caracteres.'; return; }
    $('#sbErr').textContent = 'Conectando…';
    try { const r = await fn(mail, pass); if (r === 'confirmar'){ $('#sbErr').textContent = 'Te llegó un correo para confirmar la cuenta. Ábrelo y después regresa a "Entrar".'; return; } toast('Conectado. Sincronizando…'); renderAjustes(); }
    catch (e){ const m = String(e && e.message || e); $('#sbErr').textContent = /Invalid login/i.test(m) ? 'Correo o contraseña incorrectos.' : /already registered/i.test(m) ? 'Ese correo ya tiene cuenta: usa "Entrar".' : /confirm/i.test(m) ? 'Falta confirmar el correo: revisa tu bandeja.' : /fetch/i.test(m) ? 'No hay conexión con Supabase. Revisa internet y la URL.' : m; } };
  if (en) en.onclick = () => go((a,b) => Sync.signIn(a,b).then(r => { bit('seg', `Conectó este equipo a la cuenta de la tienda (${a})`); return r; }));
  if (cr) cr.onclick = () => go((a,b) => Sync.signUp(a,b));
  const q = $('#sbQuitar'); if (q) q.onclick = () => { Sync.disconnect(); renderAjustes(); };
  const cp = $('#sbCopiar'); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(Sync.linkFor()); toast('Enlace copiado'); } catch { toast('Selecciona el enlace y cópialo.'); } };
  const ah = $('#sbAhora'); if (ah) ah.onclick = async () => { await Sync.cycle(); renderAjustes(); };
  const sl = $('#sbSalir'); if (sl) sl.onclick = () => {
    $('#sbOutBox').innerHTML = `<span class="confirmrow"><button class="btn sm" id="sbSalir1">Cerrar sesión</button><button class="btn danger sm" id="sbSalir2">Cerrar y borrar datos de este equipo</button><button class="btn ghost sm" id="sbSalirNo">No</button></span>`;
    $('#sbSalirNo').onclick = renderAjustes;
    $('#sbSalir1').onclick = async () => { await Sync.signOut(); renderAjustes(); };
    $('#sbSalir2').onclick = async () => { bit('seg', 'Cerró sesión y borró los datos de este equipo', {imp:true}); await Sync.cycle(); if (Sync.pending()){ toast(`Aún hay ${Sync.pending()} cambios sin subir. Espera a que se suban.`); return; } await Sync.signOut(); await Store.wipe(); location.reload(); };
  };
}
function renderAjustes(){
  const cats = P.cats();
  $('#ajustesBox').innerHTML = `
    <div class="cols">
      ${syncCard()}
      <div class="card stack">
        <h3>Datos de la tienda</h3>
        <label class="field"><span>Nombre de la tienda</span><input type="text" id="cfgNombre" value="${esc(S.cfg.nombre||'')}"></label>
        <label class="field"><span>Dirección (sale en el ticket)</span><input type="text" id="cfgDir" value="${esc(S.cfg.direccion||'')}"></label>
        <label class="field"><span>Teléfono (sale en el ticket)</span><input type="text" id="cfgTel" value="${esc(S.cfg.telefono||'')}" inputmode="tel"></label>
        <label class="field"><span>Mensaje al final del ticket</span><input type="text" id="cfgMsg" value="${esc(S.cfg.mensaje||'')}"></label>
        <div class="fgrid">
          <label class="field"><span>Fondo de caja normal</span><input type="number" id="cfgFondo" min="0" step="any" value="${num(S.cfg.fondo)}"></label>
          <label class="field"><span>Impresora de tickets</span><select id="cfgAncho"><option value="32" ${num(S.cfg.ancho)<40?'selected':''}>58 mm</option><option value="42" ${num(S.cfg.ancho)>=40?'selected':''}>80 mm</option></select></label>
          <label class="field"><span>Letra del ticket</span><select id="cfgLetra">${[['8.5','Muy chica'],['9.5','Chica'],['11','Mediana'],['12','Grande (anterior)']].map(([v,t])=>`<option value="${v}" ${String(num(S.cfg.tkLetra)||9.5)===v?'selected':''}>${t}</option>`).join('')}</select></label>
        </div>
        <label class="switch"><input type="checkbox" id="cfgAuto" ${ls.get('auto_print')?'checked':''}> Imprimir el ticket al cobrar (en este equipo)</label>
        <div class="row"><button class="btn primary" id="cfgGuardar">Guardar</button></div>
      </div>
      <div class="card stack">
        <h3>Dos empresas en un mismo punto de venta</h3>
        <p class="muted small">Cada producto se asigna a una empresa y su inventario es independiente. Si en una venta hay productos de las dos, el cliente paga una sola suma y sale <b>un solo ticket</b> con el nombre de la empresa 1. Por dentro, cada empresa lleva sus ventas e inventario por separado. Compras, gastos y reportes se pueden ver por empresa o juntos.</p>
        <label class="switch"><input type="checkbox" id="empMulti" ${multi()?'checked':''}> Manejar dos empresas</label>
        <div id="empCfg" class="stack" ${multi()?'':'hidden'}>
          ${EMP_IDS.map(id => { const e = empInfo(id); return `<div class="stack" style="gap:8px;border-top:1px solid var(--line);padding-top:10px"><div>${empChip(id) || `<span class="chip ${id}">${esc(e.nombre)}</span>`}</div>
            <div class="fgrid"><label class="field"><span>Nombre o razón social (sale en su ticket)</span><input type="text" data-emp="${id}" data-k="nombre" value="${esc(e.nombre)}"></label>
            <label class="field"><span>Nombre corto (para las etiquetas)</span><input type="text" data-emp="${id}" data-k="corto" value="${esc(e.corto||'')}" maxlength="14" placeholder="Ej. ${id==='e1'?'Abarrotes':'Cremería'}"></label>
            <label class="field"><span>RFC (opcional)</span><input type="text" data-emp="${id}" data-k="rfc" value="${esc(e.rfc||'')}" maxlength="13" style="text-transform:uppercase"></label>
            <label class="field"><span>Dirección (si es distinta a la de la tienda)</span><input type="text" data-emp="${id}" data-k="direccion" value="${esc(e.direccion||'')}"></label>
            <label class="field"><span>Teléfono (si es distinto)</span><input type="text" data-emp="${id}" data-k="telefono" value="${esc(e.telefono||'')}" inputmode="tel"></label></div></div>`; }).join('')}
          <p class="muted small">Todo lo que ya estaba registrado queda en <b>${esc(empNom('e1'))}</b>. Para pasar productos a la otra empresa, edítalos en Productos o importa un Excel con la columna "Empresa".</p>
        </div>
        <div class="row"><button class="btn primary" id="empGuardar">Guardar</button></div>
      </div>
      <div class="card stack">
        <h3>Margen que quieres ganar</h3>
        <p class="muted small">Se usa para el precio sugerido en compras y para marcar productos con margen bajo. Margen = lo que ganas ÷ precio de venta.</p>
        <label class="field" style="max-width:200px"><span>General (%)</span><input type="number" id="mgGen" min="0" max="90" step="1" value="${num(S.cfg.margen||25)}"></label>
        ${cats.length?`<div class="tablewrap"><table><thead><tr><th>Categoría</th><th class="r">Margen %</th></tr></thead><tbody>${cats.map(c=>`<tr><td>${esc(c)}</td><td class="r"><input type="number" data-mgcat="${esc(c)}" min="0" max="90" step="1" value="${S.cfg.margenes&&S.cfg.margenes[c]!==undefined?num(S.cfg.margenes[c]):''}" placeholder="${num(S.cfg.margen||25)}" aria-label="Margen de ${esc(c)}"></td></tr>`).join('')}</tbody></table></div>`:''}
        <div class="row"><button class="btn primary" id="mgGuardar">Guardar márgenes</button></div>
      </div>
      <div class="card stack">
        <h3>Candados y modo caja</h3>
        ${hayPin() ? '' : '<div class="banner bad"><p><b>Aún no hay PIN.</b> Sin PIN cualquiera puede entrar a administración. Ponlo para activar los candados.</p></div>'}
        <p class="muted small">En <b>modo caja</b> solo se ve <b>Vender</b> y <b>Corte de caja</b> (corte a ciegas). La cajera no ve costos, compras, gastos, inventario ni reportes, y para cancelar una venta necesita tu PIN.</p>
        <ul class="muted small" style="margin:0 0 0 18px;display:grid;gap:4px">
          <li>Con PIN puesto, cualquier equipo <b>abre en modo caja</b>, salvo el que marques como tuyo.</li>
          <li>Si entras con el PIN en la caja, se <b>bloquea sola a los ${BLOQ_MIN} minutos</b> sin uso.</li>
          <li>Ventas de turnos cerrados y días anteriores, cortes ya hechos: <b>no se pueden cambiar</b>.</li>
          <li>Borrar compras o gastos de días anteriores pide <b>motivo</b>. Todo queda en <b>Historial</b>.</li>
          <li>${PIN_MAX} PIN incorrectos seguidos bloquean el PIN ${PIN_ESPERA_MIN} minutos.</li>
        </ul>
        <label class="field" style="max-width:240px"><span>PIN del administrador</span><input type="password" id="pinNew" inputmode="numeric" placeholder="${hayPin()?'Ya hay uno; escribe otro para cambiarlo':'De 4 a 8 números'}" autocomplete="new-password"></label>
        <div class="row"><button class="btn" id="pinGuardar">Guardar PIN</button></div>
        <div class="stack" style="gap:8px;border-top:1px solid var(--line);padding-top:10px">
          <label class="field" style="max-width:320px"><span>Nombre de este equipo (sale en el historial)</span><input type="text" id="eqNom" value="${esc(String(ls.get('pos_equipo_nom')||''))}" maxlength="30" placeholder="Ej. Caja 1 o Mac de Cristobal"></label>
          <label class="switch"><input type="checkbox" id="eqAdminChk" ${eqAdmin()?'checked':''}> Este es el equipo del administrador: abre en administración sin pedir PIN</label>
          <p class="muted small">No lo marques en la computadora de la caja.</p>
          <div class="row"><button class="btn primary" id="modoCajaOn">Poner este equipo en modo caja</button></div>
        </div>
      </div>
      <div class="card stack">
        <h3>Respaldo</h3>
        <p class="muted small">Descarga un respaldo cada semana y guárdalo en tu correo o USB. El respaldo completo (.json) se puede volver a cargar si cambias de computadora; el de Excel es para revisar.</p>
        <div class="row"><button class="btn primary" id="btnRespaldoJson">Respaldo completo (.json)</button><label class="btn" for="fileRestore" style="cursor:pointer">Restaurar respaldo</label><input type="file" id="fileRestore" accept=".json,application/json" hidden><button class="btn" id="btnRespaldo">Respaldo en Excel</button></div>
        <p class="muted small">Versión ${APP_VERSION} · equipo ${DEV}</p>
      </div>
    </div>`;
  bindSync();
  $('#cfgGuardar').onclick = () => { S.cfg = {...S.cfg, nombre:$('#cfgNombre').value.trim()||'Mi tienda', direccion:$('#cfgDir').value.trim(), telefono:$('#cfgTel').value.trim(), mensaje:$('#cfgMsg').value.trim(), fondo:r2(num($('#cfgFondo').value)), ancho:num($('#cfgAncho').value), tkLetra:num($('#cfgLetra').value)}; bit('cfg', 'Cambió los datos de la tienda o del ticket'); ls.set('auto_print', $('#cfgAuto').checked || null); saveCfg(); renderHeader(); toast('Datos guardados'); };
  $('#empMulti').onchange = e => { $('#empCfg').hidden = !e.target.checked; };
  $('#empGuardar').onclick = () => {
    const on = $('#empMulti').checked;
    const empresas = EMP_IDS.map(id => { const o = {...empInfo(id), id}; $$(`[data-emp="${id}"]`).forEach(el => { o[el.dataset.k] = el.dataset.k === 'rfc' ? el.value.trim().toUpperCase() : el.value.trim(); }); if (!o.nombre) o.nombre = id==='e2'?'Empresa 2':'Empresa 1'; return o; });
    const e2 = P.all().filter(p => empOf(p) === 'e2').length;
    if (!on && multi() && e2) toast(`Listo. Mientras esté apagado, todo se vende en un solo ticket. Los ${e2} productos de ${empNom('e2')} conservan su empresa para cuando lo vuelvas a activar.`);
    bit('cfg', on !== multi() ? (on ? 'Activó dos empresas en un mismo punto de venta' : 'Desactivó dos empresas') : 'Cambió los datos de las empresas', {imp: on !== multi()});
    S.cfg = {...S.cfg, multi:on, empresas}; saveCfg(); if (!on){ S.empF = ''; ls.set('pos_empf', null); }
    if (on || !e2) toast(on ? 'Dos empresas activadas' : 'Guardado');
    renderAll(); renderAjustes();
  };
  $('#mgGuardar').onclick = () => { const margenes = {}; $$('[data-mgcat]').forEach(el => { if (el.value !== '') margenes[el.dataset.mgcat] = num(el.value); }); S.cfg = {...S.cfg, margen:num($('#mgGen').value)||25, margenes}; saveCfg(); bit('cfg', `Cambió los márgenes objetivo (general ${S.cfg.margen}%)`); toast('Márgenes guardados'); };
  $('#pinGuardar').onclick = async () => { const v = $('#pinNew').value.trim(); if (!/^\d{4,8}$/.test(v)){ toast('El PIN debe ser de 4 a 8 números.'); return; }
    if (hayPin()){ const r = await pedirPin({titulo:'Cambiar PIN', texto:'Escribe el PIN actual para cambiarlo.', accion:'cambiar el PIN'}); if (!r) return; }
    const habia = hayPin(); desbloqueado = true; Store.put('config', 'pin', {h: await sha256('mitienda:'+v)});
    bit('seg', habia ? 'Cambió el PIN del administrador' : 'Puso el PIN del administrador (candados activados)', {imp:true});
    renderTabs(); toast(habia ? 'PIN cambiado' : (eqAdmin() ? 'PIN guardado' : 'PIN guardado. Si este es tu equipo, marca "Este es el equipo del administrador".')); renderAjustes(); };
  $('#eqNom').onchange = e => { const antes = eqNom(); ls.set('pos_equipo_nom', e.target.value.trim() || null); if (eqNom() !== antes) bit('cfg', `Cambió el nombre del equipo: ${antes} → ${eqNom()}`); toast('Nombre del equipo guardado'); };
  $('#eqAdminChk').onchange = e => { ls.set('pos_eq_admin', e.target.checked ? 1 : null); bit('seg', e.target.checked ? 'Marcó este equipo como del administrador (abre sin PIN)' : 'Quitó la marca de equipo del administrador', {imp:true}); toast(e.target.checked ? 'Este equipo abrirá sin pedir PIN' : 'Este equipo pedirá PIN para entrar a administración'); };
  $('#modoCajaOn').onclick = () => { bit('seg', 'Puso el equipo en modo caja', {rol:'admin'}); desbloqueado = false; ls.set('pos_modo','caja'); setModo('caja'); toast(Store.get('config','pin') ? 'Este equipo quedó en modo caja' : 'Modo caja activado. Pon un PIN en Ajustes para que no se pueda salir sin él.'); };
  $('#btnRespaldoJson').onclick = () => { const data = {app:'mitienda', version:APP_VERSION, fecha:new Date().toISOString(), datos:Store.exportAll()}; download(`respaldo-${S.hoy}.json`, new Blob([JSON.stringify(data)], {type:'application/json'})); };
  $('#fileRestore').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let data; try { data = JSON.parse(await f.text()); } catch { toast('Ese archivo no es un respaldo válido.'); return; }
    if (!data || data.app !== 'mitienda' || !data.datos){ toast('Ese archivo no es un respaldo de esta app.'); return; }
    const n = Object.values(data.datos).reduce((a,l)=>a+(Array.isArray(l)?l.length:0),0);
    const m = openModal(`<div class="modal-h"><h2>Restaurar respaldo</h2><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
      <p>Respaldo del <b>${esc(new Date(data.fecha).toLocaleString('es-MX'))}</b> con ${n} registros.</p><p class="muted small" style="margin-top:8px">Se agregan a lo que ya hay en este equipo; los registros iguales se reemplazan por los del respaldo.</p>
      <div class="modal-f"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="rsOk">Restaurar</button></div>`);
    $$('[data-close]', m).forEach(b => b.onclick = closeModal);
    $('#rsOk', m).onclick = async () => { closeModal(); const r = await pedirPin({titulo:'Restaurar respaldo', texto:`Respaldo del ${esc(new Date(data.fecha).toLocaleString('es-MX'))} con ${n} registros. Reemplaza los registros iguales.`, motivo:true, accion:'restaurar un respaldo', boton:'Restaurar'}); if (!r) return;
      bit('seg', `Restauró un respaldo del ${new Date(data.fecha).toLocaleString('es-MX')} (${n} registros)`, {imp:true, motivo:r.motivo});
      Store.importAll(data.datos); prodsDirty = true; loadCfg(); toast('Respaldo restaurado'); renderAll(); };
  };
  $('#btnRespaldo').onclick = () => {
    const det = [];
    for (const t of ticketsDe('0000-00-00','9999-99-99')) for (const i of t.items) det.push({...(multi()?{Empresa:empNom(empId(t.e))}:{}), Fecha:t.fecha, Hora:hhmm(t.t), Folio:t.f, Producto:i.n, Codigo:i.c, Cantidad:i.q, Precio:i.pr, Importe:i.imp, Pago:t.pago, Estado:t.x?'Cancelada':'OK'});
    const compras = [...S.compras.values()].flatMap(k => k.items.map(i => ({Fecha:k.fecha, Proveedor:k.prov, Folio:k.folio||'', Producto:i.n, Piezas:i.pzas, 'Costo por pieza':i.cr, Importe:i.imp, Pago:k.pago, Pagada:k.pagada?'Sí':'No'})));
    const gastos = [...S.gastos.values()].map(g => ({Fecha:g.fecha, Tipo:g.cat, Concepto:g.concepto||'', Monto:num(g.monto)}));
    const provs = [...S.provs.values()].map(p => ({Proveedor:p.nombre, Contacto:p.contacto||'', Telefono:p.tel||'', Pasa:p.visita||'', 'Dias de credito':num(p.dias), Notas:p.notas||''}));
    xlsxDownload(`respaldo-${S.hoy}.xlsx`, [['Productos', P.all().map(prodRow)], ['Ventas', det], ['Compras', compras], ['Gastos', gastos], ['Proveedores', provs]]);
  };
}
async function salirModoCaja(){
  const r = await pedirPin({titulo:'Entrar a administración', accion:'entrar a administración', boton:'Entrar'}); if (!r) return;
  desbloqueado = true; ultUso = Date.now(); ls.set('pos_modo', null);
  setModo('admin');
  bit('seg', hayPin() ? 'Entró a administración con PIN' : 'Entró a administración (no hay PIN puesto)', {imp: !hayPin()});
  if (hayPin() && !eqAdmin()) toast(`Se bloqueará sola después de ${BLOQ_MIN} minutos sin uso.`);
}

/* ================= historial (bitácora) ================= */
const HK = [['cancel','Ventas canceladas'],['quita','Productos quitados de una venta'],['precio','Cambios de precio o costo'],['ajuste','Ajustes de inventario'],['cortedif','Cortes con diferencia'],['pinmal','PIN incorrecto']];
function histFiltrados(){
  const h = S.hist || (S.hist = {r:'7', a:'', e:'', k:'', imp:false});
  const desde = h.r === 'hoy' ? S.hoy : h.r === 'todo' ? '' : addDays(S.hoy, -(num(h.r) - 1));
  const enRango = Store.all('bitacora').filter(x => (x.f || '') >= desde).sort((a,b) => (b.t||'').localeCompare(a.t||''));
  return {h, enRango, list: enRango.filter(x => (!h.a || x.area === h.a) && (!h.e || x.eq === h.e) && (!h.k || x.k === h.k) && (!h.imp || x.imp))};
}
const rolTxt = x => x.rol === 'admin' ? 'Administrador' : 'Caja' + (x.aut ? ' (autorizó administrador)' : '');
function renderHistorial(){
  const {h, enRango, list} = histFiltrados();
  const eqs = [...new Map(Store.all('bitacora').map(x => [x.eq, x.eqn || x.eq])).entries()];
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(l)}</option>`;
  const MAX = 400;
  $('#histBox').innerHTML = `
    <div class="spread" style="margin-bottom:12px"><div><h2>Historial de cambios</h2><p class="muted small">Todo lo sensible que pasa en cualquier equipo de la tienda. Estos registros no se pueden editar ni borrar.</p></div>
      <button class="btn" id="histXls">Descargar Excel</button></div>
    ${hayPin() ? '' : '<div class="banner bad"><p><b>Aún no hay PIN del administrador.</b> Ponlo en Ajustes → Candados y modo caja.</p></div>'}
    <div class="kpis" style="margin-bottom:14px">${HK.map(([k, l]) => { const n = enRango.filter(x => x.k === k).length; return `<button class="kpi ${h.k===k?'hl':''}" data-hk="${k}" style="text-align:left;cursor:pointer"><div class="lbl">${l}</div><div class="v ${n && k!=='precio' ? 'neg' : ''}">${n}</div></button>`; }).join('')}</div>
    <div class="row" style="margin-bottom:12px;align-items:flex-end">
      <label class="field"><span>Periodo</span><select id="hR">${opt('hoy','Hoy',h.r)}${opt('7','Últimos 7 días',h.r)}${opt('30','Últimos 30 días',h.r)}${opt('90','Últimos 90 días',h.r)}${opt('todo','Todo',h.r)}</select></label>
      <label class="field"><span>Área</span><select id="hA">${opt('','Todas',h.a)}${Object.entries(AREAS).map(([k,l]) => opt(k, l, h.a)).join('')}</select></label>
      <label class="field"><span>Equipo</span><select id="hE">${opt('','Todos',h.e)}${eqs.map(([k,l]) => opt(k, l, h.e)).join('')}</select></label>
      <label class="switch"><input type="checkbox" id="hImp" ${h.imp?'checked':''}> Solo lo importante</label>
      ${h.k ? `<button class="btn ghost sm" id="hKno">Quitar filtro: ${esc(HK.find(x=>x[0]===h.k)[1])} ✕</button>` : ''}
    </div>
    ${list.length ? `<div class="tablewrap"><table class="hist"><thead><tr><th>Fecha y hora</th><th>Qué pasó</th><th>Motivo</th></tr></thead><tbody>
      ${list.slice(0, MAX).map(x => `<tr class="${x.imp?'imp':''}"><td class="mono small" style="white-space:nowrap">${fechaCorta(x.f)}<br>${hhmm(x.t)}</td>
        <td style="min-width:220px">${esc(x.txt)}${x.det ? `<div class="muted small">${esc(x.det)}</div>` : ''}<div class="muted small" style="margin-top:3px">${esc(AREAS[x.area] || x.area)} · ${esc(x.eqn || x.eq)} · ${esc(rolTxt(x))}</div></td><td class="small" style="min-width:110px">${esc(x.motivo || '')}</td></tr>`).join('')}
      </tbody></table></div>${list.length > MAX ? `<p class="muted small" style="margin-top:8px">Se muestran los ${MAX} más recientes de ${list.length}. Descarga el Excel para verlos todos.</p>` : ''}`
      : `<div class="card empty"><strong>Sin registros</strong>No hay movimientos con estos filtros.</div>`}
    <p class="muted small" style="margin-top:12px">Las filas marcadas en rojo son las importantes: cancelaciones, cambios de precio o existencia, borrados, diferencias en cortes, PIN incorrectos y cambios de seguridad.</p>`;
  const set = (k, v) => { S.hist[k] = v; renderHistorial(); };
  $('#hR').onchange = e => set('r', e.target.value); $('#hA').onchange = e => set('a', e.target.value); $('#hE').onchange = e => set('e', e.target.value);
  $('#hImp').onchange = e => set('imp', e.target.checked);
  const kn = $('#hKno'); if (kn) kn.onclick = () => set('k', '');
  $$('[data-hk]').forEach(b => b.onclick = () => set('k', h.k === b.dataset.hk ? '' : b.dataset.hk));
  $('#histXls').onclick = () => xlsxDownload(`historial-${S.hoy}.xlsx`, [['Historial', list.map(x => ({Fecha:x.f, Hora:hhmm(x.t), Equipo:x.eqn || x.eq, Quien:rolTxt(x), Area:AREAS[x.area] || x.area, 'Que paso':x.txt, Detalle:x.det || '', Motivo:x.motivo || '', Importante:x.imp ? 'Sí' : ''}))]]);
}

/* ================= vistas y modo ================= */
const TABS_ADMIN = [['vender','Vender'],['caja','Caja y corte'],['compras','Compras'],['inventario','Inventario'],['productos','Productos'],['gastos','Gastos'],['reportes','Reportes'],['historial','Historial'],['ajustes','Ajustes']];
const TABS_CAJA = [['vender','Vender'],['caja','Corte de caja']];
function tabs(){ return admin() ? TABS_ADMIN : TABS_CAJA; }
function renderTabs(){
  $('#tabs').innerHTML = tabs().map(([v,l]) => `<a href="#${v}" data-v="${v}" ${v===S.view?'aria-current="page"':''}>${l}</a>`).join('');
  $('#modeChip').textContent = admin() ? 'Administración' : 'Caja'; $('#modeChip').className = 'modechip' + (admin()?' adm':'');
  $('#modeBtnBox').innerHTML = !admin() ? '<button class="btn sm" id="btnSalirCaja">Administrador</button>' : hayPin() ? '<button class="btn sm" id="btnBloquear" title="Regresar a modo caja">🔒 Bloquear</button>' : '';
  const sb = $('#btnSalirCaja'); if (sb) sb.onclick = salirModoCaja;
  const bb = $('#btnBloquear'); if (bb) bb.onclick = () => bloquear(false);
}
function setModo(m){
  S.modo = m === 'caja' ? 'caja' : 'admin';
  renderTabs(); showView(admin() ? (location.hash.slice(1) || 'reportes') : 'vender');
}
function showView(v){
  if (!tabs().some(t => t[0] === v)) v = 'vender';
  S.view = v; if (admin()) ls.set('pos_vista', v);
  if (location.hash.slice(1) !== v) history.replaceState(null, '', '#'+v);
  for (const sec of $$('main > section.view')) sec.hidden = sec.id !== 'v-'+v;
  $$('#tabs a').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
  renderView(true);
  if (v === 'reportes') loadReporte();
  if (v === 'vender') setTimeout(focusScan, 0);
  window.scrollTo(0,0);
}
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && v !== S.view && !v.startsWith('conectar')) showView(v); });
function renderHeader(){ $('#storeName').textContent = S.cfg.nombre || 'Mi tienda'; document.title = (S.cfg.nombre || 'Mi tienda') + ' · Punto de venta'; $('#todayLbl').textContent = new Date().toLocaleDateString('es-MX',{weekday:'long', day:'numeric', month:'long'}); }
/* Redibuja una sección sin perder lo que el usuario ya escribió en ella (y sin quitarle el cursor).
   Así los cambios que llegan de otros equipos no borran la apertura, el corte ni otros datos a medio capturar. */
function conservar(sel, fn){
  const box = $(sel); const vals = [];
  if (box) for (const el of box.querySelectorAll('input[id],select[id],textarea[id]')){
    if (el.type === 'checkbox' || el.type === 'radio'){ if (el.checked !== el.defaultChecked) vals.push([el.id, 'c', el.checked]); }
    else if (el.tagName === 'SELECT'){ const d = [...el.options].findIndex(o => o.defaultSelected); if (el.selectedIndex !== Math.max(0, d)) vals.push([el.id, 'v', el.value]); }
    else if (el.type !== 'file' && el.value !== el.defaultValue) vals.push([el.id, 'v', el.value]);
  }
  const a = document.activeElement, foco = a && box && box.contains(a) && a.id ? a.id : null;
  let ss = null; try { if (foco) ss = [a.selectionStart, a.selectionEnd]; } catch {}
  fn();
  for (const [id, k, v] of vals){ const el = document.getElementById(id); if (!el) continue;
    if (k === 'c') el.checked = v; else el.value = v;
    if (el.type === 'number') el.dispatchEvent(new Event('input', {bubbles:true})); }
  if (foco){ const el = document.getElementById(foco); if (el && document.activeElement !== el){ el.focus(); try { if (ss && ss[0] != null) el.setSelectionRange(ss[0], ss[1]); } catch {} } }
}
function typingIn(sel){ const a = document.activeElement; return !!(a && a.closest && a.closest(sel) && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA')); }
/* Barra para ver una empresa o las dos (pantallas de administración) */
const EMP_VIEWS = ['compras','inventario','productos','gastos','reportes'];
function renderEmpBar(){
  const box = $('#empBar'); const show = multi() && admin() && EMP_VIEWS.includes(S.view);
  if (!show){ box.innerHTML = ''; return; }
  const cur = empF();
  box.innerHTML = `<div class="empbar"><span class="lbl">Ver</span><div class="seg" role="group" aria-label="Empresa">${[['','Las dos'], ...EMP_IDS.map(id => [id, empCorto(id)])].map(([v,l]) => `<button data-empf="${v}" class="${v}" aria-pressed="${v===cur}">${esc(l)}</button>`).join('')}</div></div>`;
}
$('#empBar').addEventListener('click', e => { const b = e.target.closest('[data-empf]'); if (!b) return; S.empF = b.dataset.empf; ls.set('pos_empf', S.empF || null); renderView(true); });
function renderView(force){
  const v = S.view;
  renderEmpBar();
  if (v === 'vender'){ if (force || !typingIn('#cajaCerrada')) conservar('#cajaCerrada', renderCajaCerrada); renderChips(); renderGrid(); renderCart(); }
  else if (v === 'caja'){ if (force || !typingIn('#cajaCols')) conservar('#v-caja', renderCaja); else renderVentasHoy(); }
  else if (v === 'compras'){ if (force || !typingIn('#comprasBox')) conservar('#comprasBox', renderCompras); }
  else if (v === 'inventario'){ if (force || !typingIn('#invBox')) conservar('#invBox', renderInventario); }
  else if (v === 'productos') conservar('#v-productos', renderProductos);
  else if (v === 'gastos'){ if (force || !typingIn('#gastosBox')) conservar('#gastosBox', renderGastos); }
  else if (v === 'reportes'){ renderVivo(); if (force || !typingIn('#v-reportes')) conservar('#v-reportes', loadReporte); }
  else if (v === 'historial'){ if (force || !typingIn('#histBox')) conservar('#histBox', renderHistorial); }
  else if (v === 'ajustes'){ if (force || !typingIn('#ajustesBox')) conservar('#ajustesBox', renderAjustes); }
}
let rq = 0;
function renderAll(){ cancelAnimationFrame(rq); rq = requestAnimationFrame(() => { renderHeader(); renderView(false); syncUI(); }); }

/* ================= estado de sincronización (chip) ================= */
function syncUI(){
  const el = $('#sync'); const n = Sync.pending();
  let cls = 'ok', txt = 'Guardado';
  if (!Store.ok){ cls='bad'; txt='Sin almacenamiento'; }
  else if (Sync.state === 'off'){ cls='ok'; txt='Guardado en este equipo'; }
  else if (Sync.state === 'login'){ cls='busy'; txt='Inicia sesión para sincronizar'; }
  else if (Sync.state === 'error'){ cls='bad'; txt='Error al sincronizar'; }
  else if (Sync.state === 'offline'){ cls='bad'; txt= n ? `Sin internet · ${n} por subir` : 'Sin internet'; }
  else if (Sync.busy || n){ cls='busy'; txt='Sincronizando…'; }
  else { cls='ok'; txt='Sincronizado'; }
  el.className = 'sync ' + cls; el.lastElementChild.textContent = txt;
}
$('#sync').addEventListener('click', () => { if (admin()) showView('ajustes'); else Sync.kick(); });
Sync.onChange = () => { syncUI(); if (S.view === 'ajustes' && !typingIn('#ajustesBox')) renderAjustes(); };

/* ================= instalar y actualizar ================= */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#btnInstalar').hidden = false; });
window.addEventListener('appinstalled', () => { $('#btnInstalar').hidden = true; toast('App instalada'); });
$('#btnInstalar').onclick = async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch {} installEvt = null; $('#btnInstalar').hidden = true; };
if ('serviceWorker' in navigator && location.protocol !== 'file:'){
  navigator.serviceWorker.register('sw.js').then(reg => {
    const ask = w => { $('#updateRoot').innerHTML = `<div class="update-bar" role="status"><span>Hay una versión nueva de la app.</span><button class="btn sm" id="btnUpd">Actualizar</button></div>`; $('#btnUpd').onclick = () => w.postMessage('skipWaiting'); };
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; if (!w) return; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ask(w); }); });
    setInterval(() => reg.update().catch(()=>{}), 60*60*1000);
  }).catch(()=>{});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded) return; reloaded = true; location.reload(); });
}

/* ================= arranque ================= */
function loadCfg(){ const c = Store.get('config','tienda'); S.cfg = {...CFG_DEFAULT, ...(c||{})}; }
setInterval(() => { const t = ymd(new Date()); if (t !== S.hoy){ S.hoy = t; renderAll(); } }, 30000);
async function start(){
  const linked = Sync.readLink();
  await Store.open();
  if (!Store.ok) $('#globalBanner').innerHTML = `<div class="banner bad"><p><b>Este navegador no permite guardar datos</b> (¿ventana privada?). Abre la app en una ventana normal.</p></div>`;
  loadCfg();
  const saved = ls.get('pos_carrito');
  if (saved && Array.isArray(saved.cart)){ S.cart = saved.cart; S.mayTicket = !!saved.may; }
  S.draft = ls.get('pos_compra_borrador'); S.conteo = ls.get('pos_conteo');
  Store.on(coll => { if (coll === 'productos' || coll === 'stock' || coll === '*') prodsDirty = true; if (coll === 'config' || coll === '*'){ loadCfg();
      // si llega un PIN (por ejemplo desde otro equipo al sincronizar), este equipo se bloquea
      if (admin() && debeBloquear()){ setModo('caja'); toast('Hay PIN del administrador: este equipo quedó en modo caja.'); } }
    renderAll(); });
  S.modo = (ls.get('pos_modo') === 'caja' || debeBloquear()) ? 'caja' : 'admin';
  revisarReloj();
  renderTabs();
  const initial = linked ? 'ajustes' : (location.hash.slice(1) || (admin() ? (ls.get('pos_vista') || 'vender') : 'vender'));
  showView(initial);
  renderHeader(); syncUI();
  await Sync.init();
  syncUI();
  if (linked && admin()){ showView('ajustes'); toast('Conexión configurada. Ahora entra con el correo y contraseña de la tienda.'); }
  else if (linked) toast('Conexión configurada. Sal del modo caja para iniciar sesión.');
}
start();
})();
