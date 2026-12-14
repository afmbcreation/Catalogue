'use strict';
var OWNER = 'afmbcreation', REPO = 'catalogue';
var ADMIN = Native.isAdmin();
var DEFAULT_CATS = ['Porte-clés', 'Mugs', 'Déco', 'Noël', 'Bijoux', 'Jouets', 'Autres'];
var db, tab = ADMIN ? 'stock' : 'cat', query = '', catFilter = '', remote = null, loading = false, busy = false;

function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
function num(v) { var n = parseFloat(String(v).replace(',', '.').replace(/\s/g, '')); return isFinite(n) && n > 0 ? n : 0; }
function euro(n) { return Number(n || 0).toFixed(2).replace('.', ',') + ' €'; }
function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function toast(t) { var e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(e.t); e.t = setTimeout(function () { e.style.display = 'none'; }, 3500); }

var waiting = {}, seq = 0;
function call(fn) {
  var id = 'c' + (++seq);
  return new Promise(function (ok, ko) { waiting[id] = [ok, ko]; fn(id); });
}
window.nativeReply = function (id, ok, value) {
  var w = waiting[id]; if (!w) return; delete waiting[id];
  w[ok ? 0 : 1](value);
};

function loadDb() {
  var d = null, raw = Native.load();
  if (raw) { try { d = JSON.parse(raw); } catch (e) { alert('Les données sont illisibles : restaure une sauvegarde dans Réglages.'); } }
  d = d || {};
  d.items = d.items || []; d.sales = d.sales || []; d.cats = d.cats || DEFAULT_CATS.slice(); d.next = d.next || 1; d.clients = d.clients || []; d.codes = d.codes || []; d.orders = d.orders || []; d.waiting = d.waiting || []; d.dismissed = d.dismissed || []; d.gifts = d.gifts || [];
  migrate(d);
  d.settings = Object.assign({prefix: 'AF', kg: 12, hour: 1, holder: '', iban: '', bic: '', phone: '', token: '', relay: '', relayOk: '', key: ''}, d.settings || {});
  if (ADMIN && !d.settings.key) d.settings.key = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (n) { return ('0' + n.toString(16)).slice(-2); }).join('');
  return d;
}
function persist() { autoPublish(); syncSoon(); if (!Native.save(JSON.stringify(db))) toast('⚠️ Enregistrement impossible (téléphone plein ?)'); }
function save() { persist(); }
var autoTimer;
function autoPublish() { if (!ADMIN || window.PC) return; clearTimeout(autoTimer); autoTimer = setTimeout(function () { publish(true); }, 4000); }
/* ce qui est visible en ligne : sert à savoir s'il y a du nouveau */
function signature() {
  var s = db.settings;
  return JSON.stringify([db.cats, db.items.filter(function (i) { return i.show; }).map(function (i) { return [i.ref, i.name, i.cat, i.price, i.qty, i.photo || '']; }), [s.holder, s.iban, s.bic, s.phone, relayUrl()], db.codes, onlineGifts(), window.WEB ? WEB.v : '']);
}

function newRef() { return db.settings.prefix + '-' + String(db.next).padStart(4, '0'); }
function item(id) { return db.items.filter(function (i) { return i.id === id; })[0]; }
function matches(i) {
  return (!catFilter || i.cat === catFilter) && (!query || norm(i.ref + ' ' + i.name).indexOf(norm(query)) >= 0);
}
function img(src) { return src ? '<img class="ph" src="' + esc(src) + '" loading="lazy">' : '<div class="ph">📦</div>'; }
function localPhoto(i) { return i.photo ? Native.photoUrl(i.photo) : ''; }

/* ---------- navigation ---------- */
var TABS = ADMIN ? [['stock', '📦', 'Stock'], ['cash', '💶', 'Caisse'], ['gifts', '🎁', 'Cadeaux'], ['print', '🖨️', '3D'], ['clients', '⭐', 'Clients'], ['cat', '🛍️', 'Catalogue'], ['sold', '✅', 'Vendus']] :
  [['cat', '🛍️', 'Catalogue'], ['month', '🎁', 'Cadeau du mois']];
function go(t) { tab = t; query = ''; catFilter = ''; render(); window.scrollTo(0, 0); if (!ADMIN) refresh(); }
function render() {
  $('nav').innerHTML = TABS.map(function (t) { return '<button class="' + (tab === t[0] ? 'on' : '') + '" onclick="go(\'' + t[0] + '\')"><span>' + t[1] + '</span>' + t[2] + '</button>'; }).join('');
  $('title').textContent = !ADMIN ? 'AFMB Creation' : tab === 'set' ? 'Réglages' : tab === 'print' ? 'Impression 3D' : TABS.filter(function (t) { return t[0] === tab; })[0][2];
  headButtons();
  var m = $('main');
  if (tab === 'set') { m.innerHTML = settingsHtml(); return; }
  if (tab === 'clients') { m.innerHTML = clientsHtml(); return; }
  if (tab === 'sold') { m.innerHTML = soldHtml(); return; }
  if (tab === 'cash') { m.innerHTML = cashHtml(); return; }
  if (tab === 'gifts') { m.innerHTML = giftsHtml(); return; }
  if (tab === 'month') { m.innerHTML = monthGiftHtml(); return; }
  var cats = ADMIN ? db.cats : (remote ? remote.categories : []);
  var top = '';
  if (tab === 'stock') top = '<button class="big" style="margin:0 0 10px" onclick="edit(0,false)">＋ Ajouter un article</button>';
  if (tab === 'print') top = '<button class="big" style="margin:0 0 10px" onclick="edit(0,true)">＋ Ajouter une impression 3D</button>';
  if (tab === 'cat' && ADMIN && !window.PC) top = '<button class="big" style="margin:0 0 10px" onclick="publish()">📤 Publier maintenant</button>';
  m.innerHTML = top + '<div class="row"><input id="q" placeholder="Référence ou nom…" value="' + esc(query) + '" oninput="query=this.value;showList()">' +
    '<select onchange="catFilter=this.value;showList()"><option value="">Toutes les catégories</option>' +
    cats.map(function (c) { return '<option' + (c === catFilter ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div><div id="list"></div>';
  showList();
}
function headButtons() {
  $('headbtn').innerHTML = ADMIN ? '<button class="sec" onclick="go(\'set\')">⚙️ Réglages</button>' :
    '<button class="sec" onclick="showCart()">🛒 ' + cartCount() + '</button> <button class="sec" onclick="refresh(true)">↻</button>';
}
function showList() {
  var el = $('list'); if (!el) return;
  if (tab === 'cat') { el.innerHTML = catalogueHtml(); return; }
  var items = db.items.filter(matches).filter(function (i) { return tab !== 'print' || i.is3d; }).slice().reverse();
  el.innerHTML = items.length ? items.map(function (i) {
    var more = '';
    if (tab === 'print') more = '<div class="mut">' + esc(i.grams) + ' g · ' + esc(i.hours) + ' h</div>';
    return '<div class="card"><div class="item">' + img(localPhoto(i)) + '<div class="info"><b>' + esc(i.name) + '</b><div class="mut">' + esc(i.ref) + ' · ' + esc(i.cat) + '</div>' + more +
      '<div><span class="price">' + euro(i.price) + '</span> <span class="mut">· stock : ' + i.qty + '</span></div></div></div>' +
      '<div class="acts"><button class="sec" onclick="edit(' + i.id + ')">Modifier</button>' + (window.PC ? '' : '<button class="sec" onclick="label(' + i.id + ')">🏷️ Étiquette</button>') +
      '<button onclick="sell(' + i.id + ')">Vendu</button></div>' +
      (tab === 'print' && i.maker ? '<div class="acts"><button class="sec" onclick="openLink(' + i.id + ')">Ouvrir le fichier MakerWorld</button></div>' : '') + '</div>';
  }).join('') : '<div class="empty">Aucun article pour le moment.</div>';
}
function openLink(id) { Native.open(item(id).maker); }

/* ---------- fiche article ---------- */
var draft;
function sheet(html) { $('box').innerHTML = html; $('sheet').classList.add('open'); $('box').scrollTop = 0; }
function closeSheet() { $('sheet').classList.remove('open'); draft = null; forgetDraft(); }
function forgetDraft() { localStorage.removeItem('draft'); }
window.onBack = function () { if ($('sheet').classList.contains('open')) { closeSheet(); return true; } return false; };
function field(id, label, value, extra) { return '<label>' + label + '</label><input id="' + id + '" value="' + esc(value) + '" ' + (extra || '') + '>'; }
function computed(g, h) { return Math.round((num(g) * num(db.settings.kg) / 1000 + num(h) * num(db.settings.hour)) * 100) / 100; }

function edit(id, is3d) {
  var i = id ? item(id) : null;
  draft = i ? Object.assign({}, i) : {id: 0, ref: newRef(), name: '', cat: db.cats[0] || 'Autres', price: '', qty: 1, photo: '', show: true, is3d: !!is3d, maker: '', link: '', grams: '', hours: '', manual: false};
  form();
}
function form() {
  var d = draft, i = d.id ? item(d.id) : null;
  sheet('<h3>' + (i ? 'Modifier' : 'Nouvel article') + '</h3><div class="mut">Référence : <b>' + esc(d.ref) + '</b></div>' +
    '<div class="card" style="text-align:center"><div id="photo"></div><div class="acts"><button class="sec" onclick="photo(true)">📷 Prendre une photo</button><button class="sec" onclick="photo(false)">Galerie</button></div></div>' +
    field('name', 'Nom de l\'article', d.name) +
    '<label>Catégorie</label><select id="cat">' + db.cats.concat(db.cats.indexOf(d.cat) < 0 ? [d.cat] : []).map(function (c) { return '<option' + (c === d.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
    (d.is3d ? field('maker', 'Lien MakerWorld (le fichier)', d.maker, 'inputmode="url"') +
      field('link', 'Lien de la photo', d.link, 'inputmode="url"') +
      '<button class="sec big" style="margin-top:6px" onclick="fromLink()">Récupérer la photo du lien</button>' +
      '<div class="row"><div>' + field('grams', 'Grammes', d.grams, 'inputmode="decimal" oninput="recompute()"') + '</div><div>' + field('hours', 'Heures (1,5 = 1h30)', d.hours, 'inputmode="decimal" oninput="recompute()"') + '</div></div>' : '') +
    '<div class="row"><div>' + field('price', 'Prix (€)', d.price, 'inputmode="decimal" oninput="draft.manual=true;hint()"') + '</div><div>' + field('qty', 'Stock', d.qty, 'inputmode="numeric"') + '</div></div>' +
    (d.is3d ? '<div class="mut" id="hint"></div>' : '') +
    '<label><input type="checkbox" id="show" style="width:auto"' + (d.show ? ' checked' : '') + '> Visible dans le catalogue</label>' +
    '<button class="big" onclick="saveItem()">Enregistrer</button>' +
    '<div class="row"><button class="sec big" onclick="closeSheet()">Fermer</button>' + (i ? '<button class="danger big" onclick="removeItem(' + i.id + ')">Supprimer</button>' : '') + '</div>');
  showPhoto(); hint();
}
function showPhoto() { $('photo').innerHTML = draft.photo ? '<img src="' + esc(Native.photoUrl(draft.photo)) + '" style="max-width:100%;max-height:200px;border-radius:10px">' : '<div class="mut" style="padding:20px">Pas encore de photo</div>'; }
function photo(camera) {
  var d = draft;
  keepDraft();
  call(function (id) { Native.pickPhoto(id, camera); }).then(function (n) { forgetDraft(); if (draft === d) { d.photo = n; showPhoto(); } }, function (e) { forgetDraft(); if (e) toast(e); });
}
function fromLink() {
  var d = draft, url = $('link').value.trim(); if (!url) { toast('Colle d\'abord le lien de la photo.'); return; }
  toast('Téléchargement…');
  call(function (id) { Native.photoFromLink(id, url); }).then(function (n) { if (draft === d) { d.photo = n; showPhoto(); toast('Photo ajoutée.'); } }, toast);
}
function hint() {
  if (!draft || !draft.is3d || !$('hint')) return;
  var c = computed($('grams').value, $('hours').value);
  $('hint').innerHTML = 'Prix calculé : <b>' + euro(c) + '</b> (' + esc(db.settings.kg) + ' €/kg + ' + esc(db.settings.hour) + ' € par heure)' +
    (draft.manual ? ' <button class="sec" style="padding:4px 8px" onclick="draft.manual=false;recompute()">Utiliser ce prix</button>' : '');
}
function recompute() { if (!draft.manual) $('price').value = String(computed($('grams').value, $('hours').value)).replace('.', ','); hint(); }
function saveItem() {
  var d = draft, name = $('name').value.trim();
  if (!name) { toast('Il manque le nom de l\'article.'); return; }
  d.name = name; d.cat = $('cat').value; d.price = num($('price').value); d.qty = Math.floor(num($('qty').value)); d.show = $('show').checked;
  if (d.is3d) { d.maker = $('maker').value.trim(); d.link = $('link').value.trim(); d.grams = $('grams').value.trim(); d.hours = $('hours').value.trim(); }
  if (!d.id) { d.id = Date.now(); d.ref = newRef(); db.next++; db.items.push(d); }
  else db.items[db.items.indexOf(item(d.id))] = d;
  save(); closeSheet(); render(); toast('Enregistré : ' + d.ref);
}
function removeItem(id) {
  if (!confirm('Supprimer cet article ? (les ventes restent dans l\'historique)')) return;
  db.items = db.items.filter(function (i) { return i.id !== id; }); save(); closeSheet(); render();
}

/* reprise de la fiche si le téléphone a relancé l'appli pendant la photo */
function keepDraft() {
  var d = Object.assign({}, draft);
  ['name', 'cat', 'price', 'qty', 'maker', 'link', 'grams', 'hours'].forEach(function (k) { if ($(k)) d[k] = $(k).value; });
  d.show = $('show').checked;
  localStorage.setItem('draft', JSON.stringify(d));
}
function resumeDraft() {
  var d; try { d = JSON.parse(localStorage.getItem('draft')); } catch (e) { d = null; }
  if (!d) return;
  forgetDraft(); draft = d; tab = d.is3d ? 'print' : 'stock'; render(); form();
  var tries = 0;
  (function wait() {
    if (draft !== d) return;
    var n = Native.lastPhoto();
    if (n && n !== '-') { d.photo = n; showPhoto(); }
    else if (!n && ++tries < 40) setTimeout(wait, 250);
  })();
}

/* ---------- ventes ---------- */
function sell(id) {
  var i = item(id);
  if (i.qty < 1) { toast('Stock à 0 : augmente le stock avant de vendre.'); return; }
  sheet('<h3>Article vendu</h3><div>' + esc(i.ref) + ' · ' + esc(i.name) + '</div><div class="row"><div>' + field('sq', 'Quantité', 1, 'inputmode="numeric"') + '</div><div>' + field('sp', 'Prix à l\'unité (€)', String(i.price).replace('.', ','), 'inputmode="decimal"') + '</div></div>' +
    '<button class="big" onclick="confirmSale(' + id + ')">Confirmer la vente</button><button class="sec big" onclick="closeSheet()">Annuler</button>');
}
function confirmSale(id) {
  var i = item(id), q = Math.floor(num($('sq').value));
  if (q < 1 || q > i.qty) { toast('Quantité entre 1 et ' + i.qty + '.'); return; }
  i.qty -= q;
  db.sales.push({id: Date.now(), itemId: id, ref: i.ref, name: i.name, qty: q, price: num($('sp').value), date: new Date().toISOString()});
  save(); closeSheet(); render(); toast('Vendu ✅');
}
function soldHtml() {
  var total = db.sales.reduce(function (t, s) { return t + (s.total != null ? s.total : s.price * s.qty); }, 0);
  var count = db.sales.reduce(function (t, s) { return t + s.qty; }, 0);
  return '<div class="card"><b>' + count + ' article(s) vendu(s)</b><div class="price">Total : ' + euro(total) + '</div></div>' +
    (db.sales.length ? db.sales.slice().reverse().map(function (s) {
      return '<div class="card"><b>' + esc(s.name) + '</b>' + (s.clientId && client(s.clientId) ? '<div>👤 ' + esc(fullName(client(s.clientId))) + '</div>' : '') + '<div class="mut">' + esc(s.ref) + ' · ' + new Date(s.date).toLocaleDateString('fr-FR') + ' · ' + s.qty + ' × ' + euro(s.price) + (s.pay ? ' · ' + s.pay : '') + '</div><div class="acts"><button class="sec" onclick="cancelSale(' + s.id + ')">Annuler cette vente</button></div></div>';
    }).join('') : '<div class="empty">Aucune vente pour le moment.</div>');
}
function cancelSale(id) {
  if (!confirm('Annuler la vente et remettre en stock ?')) return;
  var s = db.sales.filter(function (x) { return x.id === id; })[0], i = item(s.itemId);
  if (i) i.qty += s.qty;
  var c = s.clientId && client(s.clientId);
  db.sales.splice(db.sales.indexOf(s), 1);
  if (c && (s.pts || s.used)) history(c, 'Vente annulée : ' + s.name, (s.used || 0) - (s.pts || 0), true);
  /* toute la vente annulée : le cadeau revient aussi */
  if (c && s.gifts && !db.sales.some(function (x) { return x.ticket === s.ticket; })) s.gifts.forEach(function (x) {
    var g = gift(x.id); if (g) g.qty++;
    if (x.birthday) c.bday = 0;
    history(c, 'Cadeau repris', x.cost, true);
  });
  save(); render();
}

/* ---------- étiquette 14 x 30 mm (240 x 96 points) ---------- */
function fit(ctx, text, size, max) {
  do { ctx.font = 'bold ' + size + 'px sans-serif'; size--; } while (ctx.measureText(text).width > max && size > 13);
  while (ctx.measureText(text).width > max && text.length > 1) text = text.slice(0, -2) + '…';
  return text;
}
function drawLabel(c, i) {
  var x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 240, 96); x.fillStyle = '#000'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(fit(x, i.name, 22, 228), 120, 18);
  x.fillText(fit(x, i.ref, 24, 228), 120, 45);
  x.fillText(fit(x, euro(i.price), 34, 228), 120, 76);
}
function raster(c) {
  var px = c.getContext('2d').getImageData(0, 0, 240, 96).data, out = new Uint8Array(12 * 240);
  for (var y = 0; y < 240; y++) for (var x = 0; x < 96; x++) {
    var p = (x * 240 + (239 - y)) * 4;
    if (px[p] * 0.3 + px[p + 1] * 0.59 + px[p + 2] * 0.11 < 150) out[y * 12 + (x >> 3)] |= 0x80 >> (x & 7);
  }
  var s = ''; for (var k = 0; k < out.length; k++) s += String.fromCharCode(out[k]);
  return btoa(s);
}
function label(id) {
  var i = item(id);
  sheet('<h3>Étiquette</h3><canvas id="preview" width="240" height="96"></canvas>' + field('copies', 'Nombre d\'étiquettes', 1, 'inputmode="numeric"') +
    '<button class="big" id="pb" onclick="doPrint()">🖨️ Imprimer</button><button class="sec big" onclick="closeSheet()">Fermer</button><p class="mut">Allume la Fichero et ferme l\'appli Fichero avant d\'imprimer.</p>');
  drawLabel($('preview'), i);
}
function doPrint() {
  if (busy) return; busy = true; toast('Impression en cours…');
  var data = raster($('preview')), n = Math.floor(num($('copies').value)) || 1;
  call(function (id) { Native.print(id, data, n); }).then(function () { busy = false; toast('Étiquette imprimée ✅'); }, function (e) { busy = false; toast(e || 'Impression impossible.'); });
}

/* ---------- catalogue ---------- */
function catItems() {
  if (ADMIN) return db.items.filter(function (i) { return i.show; }).map(function (i) { return {ref: i.ref, name: i.name, cat: i.cat, price: i.price, qty: i.qty, src: localPhoto(i)}; });
  if (!remote) return [];
  return remote.items.map(function (i) {
    return {ref: i.ref, name: i.name, cat: i.cat, price: i.price, qty: i.qty, src: /^p[0-9]+\.jpg$/.test(i.photo || '') ? 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/main/photos/' + i.photo : ''};
  });
}
function catalogueHtml() {
  var items = catItems().filter(matches).reverse();
  if (!items.length) return '<div class="empty">' + (loading ? 'Chargement du catalogue…' : ADMIN || remote ? 'Aucun article.' : 'Catalogue pas encore disponible. Vérifie ta connexion et touche « Actualiser ».') + '</div>';
  return '<div class="grid">' + items.map(function (i) {
    return '<div class="card">' + img(i.src) + '<b>' + esc(i.name) + '</b><div class="mut">' + esc(i.ref) + '</div><div class="price">' + euro(i.price) + '</div>' +
      (ADMIN ? '' : '<button style="margin-top:auto" ' + (i.qty > 0 ? '' : 'disabled') + ' data-ref="' + esc(i.ref) + '" onclick="addCart(this.dataset.ref)">' + (i.qty > 0 ? 'Ajouter au panier' : 'Épuisé') + '</button>') + '</div>';
  }).join('') + '</div>';
}
function refresh(manual) {
  if (ADMIN || loading) return;
  loading = true; showList();
  call(function (id) { Native.http(id, 'GET', 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/main/catalogue.json?t=' + Date.now(), '', ''); }).then(function (r) {
    loading = false; r = JSON.parse(r);
    if (r.status === 200) {
      try { var c = JSON.parse(r.body); if (!c.items || !c.categories) throw 0; remote = c; localStorage.setItem('catalogue', r.body); if (manual) toast('Catalogue à jour'); } catch (e) { toast('Catalogue illisible.'); }
    } else if (manual) toast('Catalogue pas encore disponible.');
    render();
  }, function (e) { loading = false; toast(e); render(); });
}

/* ---------- publication sur GitHub ---------- */
function gh(method, path, body) {
  return call(function (id) { Native.http(id, method, 'https://api.github.com/repos/' + OWNER + '/' + REPO + '/contents/' + path, db.settings.token, body ? JSON.stringify(body) : ''); }).then(function (r) {
    r = JSON.parse(r);
    if (r.status === 401) throw 'Le code GitHub est refusé (expiré ou mal collé).';
    if (r.status === 403) throw 'Le code GitHub n\'a pas le droit d\'écrire dans « catalogue ».';
    if (r.status === 404 && method === 'GET') return null;
    if (r.status >= 300) throw 'GitHub a répondu une erreur (' + r.status + '). Réessaie.';
    return JSON.parse(r.body);
  });
}
function b64(text) { return btoa(unescape(encodeURIComponent(text))); }
var publishing = false;
async function publish(auto) {
  if (!db.settings.token) { if (!auto) toast('Ajoute d\'abord ton code GitHub dans Réglages.'); return; }
  if (publishing) { autoPublish(); return; }
  var sig = signature();
  if (auto && sig === db.published) return;
  publishing = true;
  try {
    var s = db.settings, shown = db.items.filter(function (i) { return i.show; });
    toast('Publication en cours…');
    var online = {}; (await gh('GET', 'photos') || []).forEach(function (f) { online[f.name] = f.sha; });
    var used = {};
    var pics = shown.concat(onlineGifts());
    for (var k = 0; k < pics.length; k++) {
      var p = pics[k].photo; if (!p) continue; used[p] = true;
      if (online[p]) continue;
      var data = Native.photoBase64(p); if (!data) continue;
      toast('Envoi de la photo ' + (k + 1) + ' / ' + pics.length);
      await gh('PUT', 'photos/' + p, {message: 'photo', content: data});
    }
    var out = {updated: new Date().toISOString(), categories: db.cats,
      items: shown.map(function (i) { return {ref: i.ref, name: i.name, cat: i.cat, price: i.price, qty: i.qty, photo: i.photo || ''}; }),
      gifts: onlineGifts(),
      pay: Native.encrypt(JSON.stringify({holder: s.holder, iban: s.iban, bic: s.bic, phone: s.phone, relay: relayUrl(), codes: db.codes.filter(function (c) { return c.on; })}))};
    var old = await gh('GET', 'catalogue.json');
    var body = {message: 'catalogue', content: b64(JSON.stringify(out))}; if (old) body.sha = old.sha;
    await gh('PUT', 'catalogue.json', body);
    var extra = Object.keys(online).filter(function (n) { return !used[n] && /^p[0-9]+\.jpg$/.test(n); });
    for (var j = 0; j < extra.length; j++) await gh('DELETE', 'photos/' + extra[j], {message: 'retrait', sha: online[extra[j]]});
    if (window.WEB && db.webv !== WEB.v) {
      toast('Mise en ligne de la version iPhone…');
      for (var name in WEB.files) {
        var cur = await gh('GET', name), put = {message: 'version iPhone', content: WEB.files[name]};
        if (cur) put.sha = cur.sha;
        await gh('PUT', name, put);
      }
      db.webv = WEB.v;
    }
    db.published = sig; persist();
    toast('Catalogue en ligne ✅ (visible dans 5 minutes environ)');
    if (signature() !== sig) autoPublish();
  } catch (e) { toast(typeof e === 'string' ? e : 'Publication impossible.'); }
  publishing = false;
}
window.addEventListener('online', autoPublish);

/* ---------- réglages ---------- */
function settingsHtml() {
  var s = db.settings;
  if (window.PC) return pcSettingsHtml();
  return '<div class="card"><h3>Paiement (RIB)</h3>' + field('s_holder', 'Titulaire du compte', s.holder) + field('s_iban', 'IBAN', s.iban, 'autocapitalize="characters"') + field('s_bic', 'BIC', s.bic, 'autocapitalize="characters"') + field('s_phone', 'Ton numéro pour les SMS de commande', s.phone, 'inputmode="tel"') + '</div>' +
    '<div class="card"><h3>Prix impression 3D</h3><div class="row"><div>' + field('s_kg', 'Filament (€/kg)', s.kg, 'inputmode="decimal"') + '</div><div>' + field('s_hour', 'Une heure (€)', s.hour, 'inputmode="decimal"') + '</div></div></div>' +
    '<div class="card"><h3>Références</h3>' + field('s_prefix', 'Début des références', s.prefix) + '<div class="mut">Prochaine : ' + esc(newRef()) + '</div></div>' +
    '<div class="card"><h3>Catalogue en ligne</h3>' + field('s_token', 'Code GitHub', s.token, 'type="password" autocomplete="off"') + '</div>' +
    '<div class="card"><h3>Commandes automatiques</h3>' + field('s_relay', 'Lien Google', s.relay, 'autocomplete="off"') + '<div class="mut">' + (relayUrl() ? 'Branché ✅' : 'Pas encore branché') + '</div></div>' +
    '<div class="card"><h3>💻 Version PC</h3>' + (relayUrl() ? '<button class="sec big" onclick="copyPcCode()">Copier le code pour le PC</button><div class="mut" id="syncstate">' + esc(syncState) + '</div>' : '<div class="mut">Colle d\'abord le lien Google, puis Enregistrer.</div>') + '</div>' +
    '<button class="big" onclick="saveSettings()">Enregistrer</button>' + codesHtml() + catsHtml() +
    '<div class="card"><h3>Sauvegarde</h3><div class="mut">À faire de temps en temps.</div><div class="acts"><button class="sec" onclick="backup()">Sauvegarder</button><button class="sec" onclick="restore()">Restaurer</button></div></div>';
}
function catsHtml() {
  return '<div class="card"><h3>Catégories</h3>' + db.cats.map(function (c, n) { return '<div class="row" style="margin-top:6px;align-items:center"><span>' + esc(c) + '</span><button class="sec" style="flex:none" onclick="renameCat(' + n + ')">Renommer</button><button class="danger" style="flex:none" onclick="removeCat(' + n + ')">✕</button></div>'; }).join('') +
    '<div class="row" style="margin-top:10px"><input id="newcat" placeholder="Nouvelle catégorie"><button style="flex:none" onclick="addCat()">Ajouter</button></div></div>';
}
function pcSettingsHtml() {
  var s = db.settings;
  return '<div class="card"><h3>📱 Connexion au téléphone</h3><div class="mut" id="syncstate">' + esc(relayUrl() ? syncState : 'Pas encore connecté') + '</div>' +
    '<label>Code copié depuis le téléphone</label><input id="pccode" type="password" autocomplete="off"><button class="big" onclick="connectPc()">Connecter</button></div>' +
    '<div class="card"><h3>Prix impression 3D</h3><div class="row"><div>' + field('s_kg', 'Filament (€/kg)', s.kg, 'inputmode="decimal"') + '</div><div>' + field('s_hour', 'Une heure (€)', s.hour, 'inputmode="decimal"') + '</div></div></div>' +
    '<button class="big" onclick="saveSettings()">Enregistrer</button>' + codesHtml() + catsHtml();
}
function keepSettings() {
  var s = db.settings;
  ['holder', 'iban', 'bic', 'phone', 'token', 'prefix', 'relay'].forEach(function (k) { if ($('s_' + k)) s[k] = $('s_' + k).value.trim(); });
  s.prefix = s.prefix.toUpperCase() || 'AF'; s.kg = num($('s_kg').value); s.hour = num($('s_hour').value);
  save();
}
function saveSettings() { keepSettings(); render(); toast('Réglages enregistrés'); if (!window.PC) fetchOrders(true); }
function addCat() { var v = $('newcat').value.trim(); if (!v || db.cats.indexOf(v) >= 0) return; keepSettings(); db.cats.push(v); save(); render(); }
function renameCat(n) {
  var old = db.cats[n], v = (prompt('Nouveau nom', old) || '').trim(); if (!v || v === old || db.cats.indexOf(v) >= 0) return;
  keepSettings(); db.cats[n] = v; db.items.forEach(function (i) { if (i.cat === old) i.cat = v; }); save(); render();
}
function removeCat(n) {
  var old = db.cats[n]; if (db.cats.length < 2 || !confirm('Supprimer « ' + old + ' » ? Ses articles changent de catégorie.')) return;
  keepSettings(); db.cats.splice(n, 1); db.items.forEach(function (i) { if (i.cat === old) i.cat = db.cats[db.cats.length - 1]; }); save(); render();
}
function backup() { keepSettings(); call(function (id) { Native.exportBackup(id); }).then(function () { toast('Sauvegarde enregistrée ✅'); }, function (e) { if (e) toast(e); }); }
function restore() {
  if (!confirm('Restaurer remplace tout ce qui est dans l\'appli. Continuer ?')) return;
  call(function (id) { Native.importBackup(id); }).then(function (d) {
    var token = db.settings.token; Native.save(d); db = loadDb(); db.settings.token = token; save(); render(); toast('Sauvegarde restaurée ✅');
  }, function (e) { if (e) toast('Ce fichier n\'est pas une sauvegarde.'); });
}

db = loadDb();
if (!ADMIN) { try { remote = JSON.parse(localStorage.getItem('catalogue')); } catch (e) { remote = null; } cart = store('cart') || []; }
else if (!window.PC) expire();
render();
if (ADMIN) startSync();
if (ADMIN && !window.PC) startOrders();
if (window.PC && !relayUrl()) go('set');
if (!ADMIN) refresh(); else if (!window.PC) { resumeDraft(); resumeGift(); autoPublish(); }
