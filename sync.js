'use strict';
/* mêmes données sur le téléphone et le PC, rangées sur le Google Drive de la vendeuse */
var SHARED = ['prefix', 'kg', 'hour', 'holder', 'iban', 'bic', 'phone'];
var syncing = false, syncTimer = null, syncState = '';

function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
}
function same(a, b) { return stable(a) === stable(b); }
function copy(v) { return JSON.parse(JSON.stringify(v)); }
function shared(d) {
  var s = {};
  SHARED.forEach(function (k) { s[k] = d.settings[k]; });
  return copy({items: d.items, sales: d.sales, cats: d.cats, next: d.next, clients: d.clients, codes: d.codes,
    orders: d.orders, dismissed: d.dismissed, waiting: d.waiting, gifts: d.gifts, settings: s});
}
/* b = dernière version commune, l = ici, r = en ligne */
function pick(b, l, r) { return same(l, b) ? r : l; }
function delta(b, l, r) { return Math.max(0, (l || 0) + (r || 0) - (b || 0)); }
function mergeRecord(b, l, r) {
  if (same(l, r) || same(r, b)) return l;
  if (same(l, b)) return r;
  var out = {}, base = b || {};
  Object.keys(Object.assign({}, r, l)).forEach(function (k) { out[k] = pick(base[k], l[k], r[k]); });
  if (b && 'qty' in b && 'name' in b) out.qty = delta(b.qty, l.qty, r.qty);
  if (b && 'history' in b) {
    out.points = delta(b.points, l.points, r.points);
    var seen = {};
    out.history = r.history.concat(l.history).filter(function (h) { var k = stable(h); if (seen[k]) return false; seen[k] = 1; return true; })
      .sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; });
  }
  return out;
}
function mergeList(b, l, r, key) {
  function index(list) { var m = new Map(); (list || []).forEach(function (x) { m.set(x[key], x); }); return m; }
  var bm = index(b), lm = index(l), rm = index(r), out = [], keys = [];
  rm.forEach(function (x, k) { keys.push(k); });
  lm.forEach(function (x, k) { if (!rm.has(k)) keys.push(k); });
  keys.forEach(function (k) {
    var x = bm.get(k), mine = lm.get(k), theirs = rm.get(k);
    if (mine && theirs) out.push(mergeRecord(x, mine, theirs));
    else if (mine) { if (!x || !same(mine, x)) out.push(mine); }
    else if (!x || !same(theirs, x)) out.push(theirs);
  });
  return out;
}
function mergeSet(b, l, r) {
  var all = r.concat(l.filter(function (x) { return r.indexOf(x) < 0; }));
  return all.filter(function (x) { var was = (b || []).indexOf(x) >= 0; return was ? l.indexOf(x) >= 0 && r.indexOf(x) >= 0 : true; });
}
function merge(base, l, r) {
  var b = base || {settings: {}}, m = {settings: {}};
  m.items = mergeList(b.items, l.items, r.items, 'id');
  m.sales = mergeList(b.sales, l.sales, r.sales, 'id');
  m.clients = mergeList(b.clients, l.clients, r.clients, 'id');
  m.gifts = mergeList(b.gifts, l.gifts, r.gifts, 'id');
  m.codes = mergeList(b.codes, l.codes, r.codes, 'c');
  m.waiting = mergeList(b.waiting, l.waiting, r.waiting, 'num');
  ['cats', 'orders', 'dismissed'].forEach(function (k) { m[k] = mergeSet(b[k], l[k], r[k]); });
  m.next = Math.max(l.next, r.next);
  SHARED.forEach(function (k) { m.settings[k] = base ? pick(b.settings[k], l.settings[k], r.settings[k]) : r.settings[k] || l.settings[k]; });
  /* deux articles créés en même temps : pas deux fois la même référence */
  var refs = {}, online = {};
  r.items.forEach(function (i) { online[i.id] = 1; });
  m.items.slice().sort(function (x, y) { return (online[y.id] || 0) - (online[x.id] || 0); }).forEach(function (i) {
    while (refs[i.ref]) i.ref = m.settings.prefix + '-' + String(m.next++).padStart(4, '0');
    refs[i.ref] = 1;
  });
  return m;
}
function applyShared(m) {
  Object.keys(m).forEach(function (k) { if (k !== 'settings') db[k] = copy(m[k]); });
  SHARED.forEach(function (k) { db.settings[k] = m.settings[k]; });
}
function empty(d) { return !d.items.length && !d.clients.length && !d.sales.length; }

function server(action, data) {
  var body = JSON.stringify(Object.assign({key: db.settings.key, action: action}, data || {}));
  return call(function (id) { Native.http(id, 'POST', relayUrl(), '', body); }).then(function (r) {
    r = JSON.parse(r);
    var out; try { out = JSON.parse(r.body); } catch (e) { out = null; }
    if (!out) throw 'ancien';
    if (out.error) throw out.error;
    return out;
  });
}
function device() {
  var d = store('device');
  if (!d) { d = 'd' + Date.now() + Math.floor(Math.random() * 1e6); store('device', d); }
  return d;
}
function syncMessage(t) { syncState = t; var e = $('syncstate'); if (e) e.textContent = t; }
function syncSoon() { if (!ADMIN) return; clearTimeout(syncTimer); syncTimer = setTimeout(sync, 2500); }
function busyScreen() { return $('sheet').classList.contains('open'); }

async function sync() {
  if (!ADMIN || !relayUrl() || syncing || busyScreen()) return;
  syncing = true;
  try {
    var state = store('sync') || {rev: 0, base: null};
    if (state.url !== relayUrl()) state = {rev: 0, base: null, url: relayUrl()};
    var got = await server('lire', {since: state.base ? state.rev : -1, device: device()});
    if (busyScreen()) return;
    /* notre dernier envoi est arrivé même si la réponse s'est perdue */
    if (state.pending && got.last === state.pending.token) { state.base = state.pending.db; state.rev = got.pendingRev; }
    state.pending = null;
    var local = shared(db), online = got.db || (got.rev && got.rev === state.rev ? state.base : null), merged;
    if (!got.rev) {
      if (window.PC) { syncMessage('Ouvre d\'abord AFMB Stock sur ton téléphone.'); return; }
      merged = local;
    } else {
      if (!online) { state.base = null; store('sync', state); syncSoon(); return; }
      /* appareil neuf ou vidé : on prend ce qui est en ligne, on n'efface rien */
      if (empty(local) && (!state.base || !empty(state.base))) merged = copy(online);
      else merged = merge(state.base, local, online);
      if (!same(merged, local)) {
        applyShared(merged); Native.save(JSON.stringify(db)); autoPublish();
        var typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName);
        if (!typing) render();
      }
      state.base = online; state.rev = got.rev; store('sync', state);
    }
    if (!got.rev || !same(merged, online)) {
      var token = device() + '-' + Date.now();
      state.pending = {token: token, db: merged}; store('sync', state);
      var put = await server('ecrire', {rev: got.rev, db: merged, device: device(), token: token});
      state.pending = null;
      if (put.conflict) { store('sync', state); syncSoon(); return; }
      state.base = merged; state.rev = put.rev;
    }
    store('sync', state);
    await syncPhotos();
    syncMessage('Synchronisé à ' + new Date().toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}) + ' ✅');
  } catch (e) {
    syncMessage(e === 'ancien' ? 'Le code Google doit être mis à jour.' : e === 'cle' ? 'Code de connexion refusé.' : 'Pas synchronisé (internet ?)');
  } finally {
    syncing = false;
  }
}
async function syncPhotos() {
  var need = db.items.concat(db.gifts).map(function (i) { return i.photo; }).filter(function (p) { return /^p[0-9]+\.jpg$/.test(p || ''); });
  if (!need.length) return;
  var have = JSON.parse(Native.listPhotos()), online = (await server('photos')).names, got = 0;
  for (var n = 0; n < need.length; n++) {
    var p = need[n], here = have.indexOf(p) >= 0, there = online.indexOf(p) >= 0;
    if (here && !there) { syncMessage('Envoi des photos…'); await server('photo_ecrire', {name: p, data: Native.photoBase64(p)}); online.push(p); }
    else if (!here && there) { syncMessage('Réception des photos…'); Native.savePhoto(p, (await server('photo_lire', {name: p})).data); have.push(p); got++; }
  }
  if (got && !busyScreen()) render();
}
function startSync() {
  setTimeout(sync, 1500);
  setInterval(function () { if (!document.hidden) sync(); }, 30000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
  window.addEventListener('online', sync);
}

/* ---------- connexion téléphone / PC ---------- */
function pcCode() { return 'AFMB1.' + btoa(relayUrl() + ' ' + db.settings.key); }
function copyPcCode() { Native.copy(pcCode()); toast('Code copié. Envoie-le seulement à toi.'); }
function connectPc() {
  var t = $('pccode').value.replace(/\s/g, ''), parts = [];
  try { if (t.indexOf('AFMB1.') === 0) parts = atob(t.slice(6)).split(' '); } catch (e) { parts = []; }
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(parts[0] || '') || !parts[1]) { toast('Ce code n\'est pas bon. Copie-le en entier.'); return; }
  db.settings.relay = db.settings.relayOk = parts[0]; db.settings.key = parts[1];
  Native.save(JSON.stringify(db)); render(); sync();
}
