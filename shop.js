'use strict';
/* panier, codes de réduction, commandes et carte de fidélité */
var SHIP = 5, REWARD = 1000, RATE = 0.15, BIRTHDAY = 100, WELCOME = 50;

function cents(n) { return Math.round(n * 100) / 100; }
function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
function codes() { return ADMIN ? db.codes.filter(function (c) { return c.on; }) : (payInfo().codes || []); }
function findCode(text) { var t = norm(text).trim(); return t ? codes().filter(function (c) { return norm(c.c) === t; })[0] : null; }

/* lines : [{price, qty}] */
function totals(lines, code, reward, ship) {
  var sub = cents(lines.reduce(function (t, l) { return t + l.price * l.qty; }, 0));
  var off = code ? cents(code.t === '%' ? sub * Math.min(code.v, 100) / 100 : Math.min(code.v, sub)) : 0;
  var fid = reward ? cents((sub - off) * RATE) : 0;
  var goods = cents(sub - off - fid);
  return {sub: sub, off: off, fid: fid, goods: goods, ship: ship, total: cents(goods + ship)};
}
function totalsHtml(t) {
  function row(a, b) { return '<div class="row"><span>' + a + '</span><span style="text-align:right">' + b + '</span></div>'; }
  return '<div class="card">' + row('Articles', euro(t.sub)) + (t.off ? row('Code de réduction', '- ' + euro(t.off)) : '') +
    (t.fid ? row('Fidélité -15 %', '- ' + euro(t.fid)) : '') + (t.ship ? row('Frais de port', euro(t.ship)) : '') +
    '<div class="price" style="font-size:20px;margin-top:6px">' + row('Total', euro(t.total)) + '</div></div>';
}

/* ================= CLIENT ================= */
var cart = [], useCode = '', useFid = '';
function findFid(text) { var t = String(text || '').trim().toUpperCase(); return t && (payInfo().rewards || []).indexOf(t) >= 0 ? t : ''; }
function payInfo() {
  if (ADMIN) return db.settings;
  try { return JSON.parse(Native.decrypt(remote.pay)); } catch (e) { return {}; }
}
function cartCount() { return cart.reduce(function (t, l) { return t + l.qty; }, 0); }
function cartLines() {
  var all = catItems();
  return cart.map(function (l) {
    var i = all.filter(function (x) { return x.ref === l.ref; })[0];
    return i && i.qty > 0 ? {ref: i.ref, name: i.name, price: i.price, qty: Math.min(l.qty, i.qty), max: i.qty} : null;
  }).filter(Boolean);
}
function saveCart() { store('cart', cart); headButtons(); }
function addCart(ref) {
  var i = catItems().filter(function (x) { return x.ref === ref; })[0];
  var l = cart.filter(function (x) { return x.ref === ref; })[0];
  if (!l) cart.push({ref: ref, qty: 1});
  else if (l.qty < i.qty) l.qty++;
  else { toast('Il n\'y en a pas plus en stock.'); return; }
  saveCart(); toast('Ajouté au panier 🛒');
}
function changeQty(ref, d) {
  var lines = cartLines();
  lines.forEach(function (l) { if (l.ref === ref) l.qty = Math.min(l.max, l.qty + d); });
  cart = lines.filter(function (l) { return l.qty > 0; }).map(function (l) { return {ref: l.ref, qty: l.qty}; });
  saveCart(); showCart();
}
function showCart() {
  var lines = cartLines();
  if (!lines.length) { sheet('<h3>Mon panier</h3><div class="empty">Ton panier est vide.</div><button class="sec big" onclick="closeSheet()">Fermer</button>'); return; }
  var code = findCode(useCode);
  sheet('<h3>Mon panier</h3>' + lines.map(function (l) {
    return '<div class="card"><b>' + esc(l.name) + '</b><div class="mut">' + esc(l.ref) + ' · ' + euro(l.price) + '</div><div class="acts"><button class="sec" data-r="' + esc(l.ref) + '" onclick="changeQty(this.dataset.r,-1)">−</button><b style="flex:1;text-align:center">' + l.qty + '</b><button class="sec" data-r="' + esc(l.ref) + '" onclick="changeQty(this.dataset.r,1)">+</button></div></div>';
  }).join('') +
    (useFid ? '<div class="card">⭐ Code fidélité <b>' + esc(useFid) + '</b> : -15 %</div>' : '') +
    '<label>Code de réduction ou fidélité</label><div class="row"><input id="code" value="' + esc(useCode) + '" autocapitalize="characters"><button style="flex:none" onclick="applyCode()">OK</button></div>' +
    totalsHtml(totals(lines, code, !!useFid, SHIP)) +
    '<button class="big" onclick="showForm()">Commander</button><button class="sec big" onclick="closeSheet()">Continuer mes achats</button>');
}
function applyCode() {
  var v = $('code').value.trim();
  if (findFid(v)) useFid = findFid(v);
  else if (!v || findCode(v)) useCode = v;
  else toast('Ce code n\'existe pas.');
  showCart();
}

var FIELDS = [['first', 'Prénom'], ['last', 'Nom'], ['address', 'Adresse'], ['zip', 'Code postal', 'inputmode="numeric"'], ['city', 'Ville'],
  ['birth', 'Date de naissance (JJ/MM/AAAA)', 'inputmode="numeric" placeholder="12/03/1990" oninput="slashes(this)"'], ['email', 'E-mail', 'inputmode="email"'], ['phone', 'Téléphone', 'inputmode="tel"']];
function slashes(el) { var d = el.value.replace(/\D/g, '').slice(0, 8); el.value = d.slice(0, 2) + (d.length > 2 ? '/' + d.slice(2, 4) : '') + (d.length > 4 ? '/' + d.slice(4) : ''); }
function parseBirth(s) {
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim()); if (!m) return null;
  var d = new Date(+m[3], +m[2] - 1, +m[1]);
  return d.getDate() === +m[1] && d.getMonth() === +m[2] - 1 && d < new Date() && +m[3] > 1900 ? {d: +m[1], m: +m[2]} : null;
}
function readFields() {
  var o = {};
  FIELDS.forEach(function (f) { o[f[0]] = $('f_' + f[0]).value.replace(/\s+/g, ' ').trim(); });
  return o;
}
function fieldsHtml(o) { return FIELDS.map(function (f) { return field('f_' + f[0], f[1], o[f[0]] || '', f[2]); }).join(''); }
function showForm() {
  var me = store('me') || {};
  sheet('<h3>Mes informations</h3>' + fieldsHtml(me) +
    '<label>Point relais Shop2Shop</label><button class="sec big" style="margin:0 0 6px" onclick="findRelay()">📍 Trouver près de chez moi</button><input id="f_relay" placeholder="Nom et adresse du point relais" value="' + esc(me.relay || '') + '">' +
    '<label><input type="checkbox" id="f_card" style="width:auto"' + (me.card === false ? '' : ' checked') + '> Je veux la carte de fidélité</label>' +
    '<p class="mut">1 € = 1 point. 1000 points = 15 % de réduction. +50 points à la création, +100 à ton anniversaire.<br>Tes informations servent seulement à ta commande et à ta carte.</p>' +
    '<button class="big" onclick="checkout()">Voir le paiement</button><button class="sec big" onclick="showCart()">Retour au panier</button>');
}
function findRelay() {
  var where = ($('f_zip').value + ' ' + $('f_city').value).trim();
  if (!where) { toast('Remplis d\'abord ton code postal.'); return; }
  Native.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('relais Pickup ' + where));
}
function checkout() {
  var me = readFields(); me.relay = $('f_relay').value.replace(/\s+/g, ' ').trim(); me.card = $('f_card').checked;
  var missing = ['first', 'last', 'address', 'zip', 'city', 'email'].filter(function (k) { return !me[k]; });
  if (missing.length) { toast('Il manque : ' + FIELDS.filter(function (f) { return f[0] === missing[0]; })[0][1]); return; }
  if (!/^\S+@\S+\.\S+$/.test(me.email)) { toast('Vérifie ton e-mail.'); return; }
  if (me.card && !parseBirth(me.birth)) { toast('Date de naissance : JJ/MM/AAAA'); return; }
  if (!me.relay) { toast('Indique ton point relais.'); return; }
  store('me', me);
  var lines = cartLines(); if (!lines.length) { showCart(); return; }
  useFid = findFid(useFid);
  var code = findCode(useCode), t = totals(lines, code, !!useFid, SHIP);
  var last = store('last') || {};
  var body = JSON.stringify([lines.map(function (l) { return [l.ref, l.qty]; }), code ? code.c : '', useFid, me]);
  var num = last.body === body ? last.num : 'C-' + String(Date.now()).slice(-7);
  store('last', {body: body, num: num});
  var text = ['COMMANDE ' + num].concat(lines.map(function (l) { return l.ref + ' x' + l.qty + ' ' + l.name; }), [
    'Code: ' + (code ? code.c : ''), 'Code fidélité: ' + useFid, 'Total: ' + euro(t.total) + ' (port inclus)',
    'Prénom: ' + me.first, 'Nom: ' + me.last, 'Adresse: ' + me.address, 'CP: ' + me.zip, 'Ville: ' + me.city, 'Naissance: ' + me.birth,
    'Email: ' + me.email, 'Tél: ' + me.phone, 'Relais: ' + me.relay, 'Carte: ' + (me.card ? 'oui' : 'non')]).join('\n');
  var p = payInfo();
  sheet('<h3>Commande ' + num + '</h3>' + totalsHtml(t) +
    '<div class="card"><b>1. Envoie ta commande</b>' + (p.relay ? '<button class="big" id="send">✅ Envoyer ma commande</button><div id="smsbox" hidden>' : '<div>') + (p.phone ? '<button class="big" id="os">✉️ Envoyer par SMS</button>' : '<button class="big" id="oc">Copier ma commande</button>') + '</div></div>' +
    '<div class="card"><b>2. Fais le virement</b>' + (p.iban ? '<div class="mut">' + esc(p.holder) + '</div><div class="iban">' + esc(p.iban) + '</div>' + (p.bic ? '<div class="mut">BIC</div><div class="iban">' + esc(p.bic) + '</div>' : '') +
      '<div class="acts"><button class="sec" id="ci">Copier l\'IBAN</button></div><p>Motif : <b>' + num + '</b></p>' : '<p>Le RIB n\'est pas encore renseigné.</p>') + '</div>' +
    '<button class="sec big" onclick="done()">J\'ai terminé (vider le panier)</button><button class="sec big" onclick="showForm()">Retour</button>');
  if ($('send')) $('send').onclick = function () { sendOrder(p.relay, text); };
  if ($('os')) $('os').onclick = function () { Native.sms(p.phone, text); };
  if ($('oc')) $('oc').onclick = function () { Native.copy(text); toast('Commande copiée'); };
  if ($('ci')) $('ci').onclick = function () { Native.copy(p.iban.replace(/\s/g, '')); toast('IBAN copié'); };
}
function sendOrder(url, text) {
  var b = $('send'); b.disabled = true; b.textContent = 'Envoi…';
  var fail = function () {
    b.disabled = false; b.textContent = '↻ Réessayer';
    $('smsbox').hidden = false; toast('Envoi impossible. Réessaie, ou envoie par SMS.');
  };
  call(function (id) { Native.http(id, 'POST', url, '', text); }).then(function (r) {
    r = JSON.parse(r);
    if (r.status === 302 || (r.status === 200 && r.body.trim() === 'ok')) b.textContent = 'Commande envoyée ✅';
    else fail();
  }, fail);
}
function done() { store('last', {}); cart = []; useCode = ''; useFid = ''; saveCart(); closeSheet(); toast('Merci pour ta commande 💜'); }

/* ================= VENDEUSE : clients ================= */
var cq = '', basket = [], bCode = '', bReward = false, bq = '';
function client(id) { return db.clients.filter(function (c) { return c.id === id; })[0]; }
function fullName(c) { return (c.first + ' ' + c.last).trim(); }
function history(c, text, pts) { c.history.push({date: new Date().toISOString(), text: text, pts: pts}); c.points = Math.max(0, c.points + pts); }
function syncRewards() {
  db.clients.forEach(function (c) {
    if (!c.card || c.points < REWARD) c.reward = '';
    else if (!c.reward) {
      var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint8Array(6); crypto.getRandomValues(r);
      c.reward = 'FID-' + Array.prototype.map.call(r, function (n) { return abc[n % abc.length]; }).join('');
    }
  });
}
function openCard(c) { if (c.card && !c.cardDate) { c.cardDate = new Date().toISOString(); history(c, 'Création de la carte', WELCOME); } }
/* +100 à chaque anniversaire, même si l'appli n'était pas ouverte ce jour-là */
function birthdays() {
  var now = new Date(), n = 0;
  db.clients.forEach(function (c) {
    var b = parseBirth(c.birth); if (!c.card || !c.cardDate || !b) return;
    var start = new Date(c.cardDate); start.setHours(0, 0, 0, 0);
    [now.getFullYear() - 1, now.getFullYear()].forEach(function (y) {
      var day = new Date(y, b.m - 1, b.d);
      if (day <= now && day >= start && c.years.indexOf(y) < 0) { c.years.push(y); history(c, '🎂 Anniversaire ' + y, BIRTHDAY); n++; }
    });
  });
  if (n) persist();
}
function clientsHtml() {
  return '<button class="big" style="margin:0 0 8px" onclick="editClient(0)">＋ Nouveau client</button>' +
    '<button class="sec big" style="margin:0 0 10px" onclick="pasteOrder()">📩 Coller une commande reçue</button>' +
    waitingHtml() +
    '<input placeholder="Chercher : nom, téléphone, e-mail…" value="' + esc(cq) + '" oninput="cq=this.value;showClients()"><div id="clients">' + clientRows() + '</div>';
}
function waitingHtml() {
  if (!db.waiting.length) return '';
  return '<h3>⏳ En attente de paiement (' + db.waiting.length + ')</h3>' + db.waiting.map(function (w, n) {
    return '<div class="card" style="border:2px solid #e0a100"><b>' + esc(w.num) + ' · ' + esc(w.name) + '</b><div class="price">' + euro(w.total) + '</div><div class="mut">reçue le ' + new Date(w.date).toLocaleDateString('fr-FR') + '</div>' +
      '<div class="acts"><button onclick="openWaiting(' + n + ')">Vérifier / valider</button><button class="danger" onclick="dropWaiting(' + n + ')">Annuler</button></div></div>';
  }).join('') + '<div style="height:12px"></div>';
}
function openWaiting(n) { sheet('<textarea id="sms" hidden></textarea>'); $('sms').value = db.waiting[n].text; readOrder(); }
function dropWaiting(n) {
  var num = db.waiting[n].num;
  if (!confirm('Annuler la commande ' + num + ' ? Les articles reviennent en stock.')) return;
  forgetWaiting(num); db.dismissed.push(num); persist(); render();
}
/* articles mis de côté tant que la commande n'est pas payée */
function release(w) { (w.held || []).forEach(function (h) { var i = item(h.id); if (i) i.qty += h.qty; }); w.held = []; }
function reserve(lines) {
  return lines.map(function (l) {
    var i = item(l.id), q = i ? Math.min(l.qty, i.qty) : 0;
    if (q > 0) i.qty -= q;
    return {id: l.id, qty: Math.max(0, q)};
  }).filter(function (h) { return h.qty; });
}
function findWaiting(num) { return db.waiting.filter(function (w) { return w.num === num; })[0]; }
function forgetWaiting(num) {
  var w = findWaiting(num); if (w) release(w);
  db.waiting = db.waiting.filter(function (x) { return x.num !== num; });
}
function waitingEntry(o, text, total, lines) {
  var f = o.f;
  return {num: o.num, text: text, name: ((f.prenom || '') + ' ' + (f.nom || '')).trim(), total: total, date: new Date().toISOString(), held: reserve(lines)};
}

/* ---------- commandes reçues toutes seules ---------- */
function relayUrl() { var s = db.settings; return s.relay && s.relayOk === s.relay ? s.relay : ''; }
var fetching = false;
function fetchOrders(manual) {
  var s = db.settings, url = s.relay;
  if (!ADMIN || fetching || !url) return;
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) { if (manual) toast('Le lien Google doit finir par /exec'); return; }
  fetching = true;
  call(function (id) { Native.http(id, 'GET', url + '?key=' + s.key + '&t=' + Date.now(), '', ''); }).then(function (r) {
    fetching = false; r = JSON.parse(r);
    var data; try { data = JSON.parse(r.body); } catch (e) { data = null; }
    if (!data || !data.orders) { if (manual) toast(data && data.error === 'cle' ? 'Ce lien est déjà relié à une autre appli.' : 'Le lien Google ne répond pas comme prévu.'); return; }
    var first = s.relayOk !== url;
    if (first) { s.relayOk = url; }
    var n = takeOrders(data.orders);
    if (first || n) { persist(); if (tab !== 'set' || manual) render(); }
    if (n) toast('🛒 ' + n + (n > 1 ? ' nouvelles commandes' : ' nouvelle commande'));
    else if (manual) toast('Commandes automatiques branchées ✅');
  }, function () { fetching = false; if (manual) toast('Pas de connexion internet.'); });
}
function takeOrders(list) {
  if ($('sheet').classList.contains('open')) return 0;
  var n = 0;
  list.forEach(function (row) {
    var o = parseOrder(row.text);
    if (!o || db.orders.indexOf(o.num) >= 0 || db.dismissed.indexOf(o.num) >= 0 || findWaiting(o.num)) return;
    var lines = [];
    o.lines.forEach(function (l) {
      var i = db.items.filter(function (x) { return norm(x.ref) === norm(l.ref); })[0];
      if (i && l.qty > 0) lines.push({id: i.id, qty: l.qty, price: i.price});
    });
    var c = sameClient(o.f), reward = !!(c && c.reward && c.reward === String(o.f['code fidelite'] || '').toUpperCase());
    var w = waitingEntry(o, row.text, totals(lines, findCode(o.f.code || ''), reward, SHIP).total, lines);
    if (row.date) w.date = row.date;
    db.waiting.push(w); n++;
  });
  return n;
}
function startOrders() {
  fetchOrders();
  setInterval(function () { if (!document.hidden) fetchOrders(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) fetchOrders(); });
  window.addEventListener('online', function () { fetchOrders(); });
}
function holdOrder() {
  if (!pending) return;
  var p = pending;
  forgetWaiting(p.o.num);
  db.waiting.push(waitingEntry(p.o, p.text, p.total, p.lines));
  pending = null; persist(); closeSheet(); render(); toast('En attente de paiement ⏳');
}
function showClients() { $('clients').innerHTML = clientRows(); }
function clientRows() {
  var l = db.clients.filter(function (c) { return !cq || norm(fullName(c) + ' ' + c.phone + ' ' + c.email + ' ' + c.city).indexOf(norm(cq)) >= 0; });
  l.sort(function (a, b) { return norm(a.last).localeCompare(norm(b.last)); });
  return l.length ? l.map(function (c) {
    return '<div class="card" onclick="openClient(' + c.id + ')"><b>' + esc(fullName(c)) + '</b><div class="mut">' + esc(c.phone || c.email) + '</div><div class="price">' + (c.card ? '⭐ ' + c.points + ' points' : 'Sans carte') + '</div></div>';
  }).join('') : '<div class="empty">Aucun client trouvé.</div>';
}
function blankClient() { return {id: 0, first: '', last: '', address: '', zip: '', city: '', birth: '', email: '', phone: '', relay: '', card: true, cardDate: '', points: 0, years: [], history: []}; }
function editClient(id) {
  var c = id ? client(id) : blankClient();
  sheet('<h3>' + (id ? 'Modifier' : 'Nouveau client') + '</h3>' + fieldsHtml(c) + field('f_relay', 'Point relais', c.relay) +
    '<label><input type="checkbox" id="f_card" style="width:auto"' + (c.card ? ' checked' : '') + '> Carte de fidélité</label>' +
    '<button class="big" onclick="saveClient(' + c.id + ')">Enregistrer</button><button class="sec big" onclick="closeSheet()">Fermer</button>' +
    (id ? '<button class="danger big" onclick="removeClient(' + id + ')">Supprimer ce client</button>' : ''));
}
function saveClient(id) {
  var o = readFields();
  if (!o.first && !o.last) { toast('Il manque le nom.'); return; }
  if (o.birth && !parseBirth(o.birth)) { toast('Date de naissance : JJ/MM/AAAA'); return; }
  o.relay = $('f_relay').value.trim(); o.card = $('f_card').checked;
  var c = id ? client(id) : blankClient();
  Object.assign(c, o);
  if (!id) { c.id = Date.now(); db.clients.push(c); }
  openCard(c); persist(); birthdays(); render(); openClient(c.id);
}
function removeClient(id) {
  if (!confirm('Supprimer ce client et ses points ?')) return;
  db.clients = db.clients.filter(function (c) { return c.id !== id; }); persist(); closeSheet(); render();
}
function openClient(id) {
  var c = client(id);
  sheet('<h3>' + esc(fullName(c)) + '</h3><div class="mut">' + esc([c.address, c.zip + ' ' + c.city, c.email, c.phone, c.birth].filter(function (x) { return x.trim(); }).join(' · ')) + '</div>' +
    '<div class="card"><div class="price" style="font-size:22px">' + (c.card ? '⭐ ' + c.points + ' points' : 'Sans carte') + '</div>' + (c.reward ? '<b>15 % de réduction disponible 🎉</b><div class="mut">Son code (une seule fois) :</div><div class="iban">' + esc(c.reward) + '</div>' : '') + '</div>' +
    '<button class="big" onclick="startBasket(' + id + ')">🛍️ Ajouter des achats</button>' +
    (c.phone && c.card ? '<button class="sec big" onclick="sendPoints(' + id + ')">✉️ Envoyer son solde par SMS</button>' : '') +
    '<button class="sec big" onclick="editClient(' + id + ')">Modifier la fiche</button><button class="sec big" onclick="closeSheet();render()">Fermer</button>' +
    c.history.slice().reverse().map(function (h) { return '<div class="card"><div class="mut">' + new Date(h.date).toLocaleDateString('fr-FR') + '</div>' + esc(h.text) + ' <b>' + (h.pts > 0 ? '+' : '') + h.pts + ' pts</b></div>'; }).join(''));
}
function sendPoints(id) { var c = client(id); Native.sms(c.phone, 'Bonjour ' + c.first + ', tu as ' + c.points + ' points sur ta carte AFMB Creation.' + (c.reward ? ' Ton code -15 % (une seule fois) : ' + c.reward : '')); }

/* enregistre une vente à un client : stock, ventes, points */
function commit(c, lines, code, reward, label) {
  var t = totals(lines, code, reward, 0), factor = t.sub ? t.goods / t.sub : 0, cum = 0, paid = 0, pts = 0;
  lines.forEach(function (l, n) {
    var i = item(l.id); cum += l.price * l.qty;
    var amount = cents(cum * factor - paid), p = c.card ? Math.floor(cents(paid + amount)) - Math.floor(paid) : 0;
    paid = cents(paid + amount); pts += p; i.qty -= l.qty;
    db.sales.push({id: Date.now() + n, itemId: i.id, ref: i.ref, name: i.name, qty: l.qty, price: cents(amount / l.qty), total: amount, clientId: c.id, pts: p, used: reward && n === 0 ? REWARD : 0, date: new Date().toISOString()});
  });
  if (reward) history(c, '15 % de réduction utilisée', -REWARD);
  history(c, label + ' : ' + lines.map(function (l) { return l.qty + ' × ' + item(l.id).name; }).join(', ') + ' (' + euro(t.goods) + ')', pts);
  save();
  return pts;
}

/* vente sur place */
function startBasket(id) { basket = []; bCode = ''; bReward = false; bq = ''; showBasket(id); }
function basketLines() { return basket.map(function (b) { return {id: b.id, qty: b.qty, price: item(b.id).price}; }); }
function showBasket(id) {
  var c = client(id), lines = basketLines(), code = findCode(bCode);
  if (!(c.card && c.points >= REWARD)) bReward = false;
  sheet('<h3>Achats de ' + esc(fullName(c)) + '</h3><input placeholder="Chercher : référence ou nom" value="' + esc(bq) + '" oninput="bq=this.value;showFound(' + id + ')"><div id="found">' + foundRows(id) + '</div>' +
    basket.map(function (b, n) { var i = item(b.id); return '<div class="card"><b>' + b.qty + ' × ' + esc(i.name) + '</b><div class="mut">' + esc(i.ref) + ' · ' + euro(i.price) + '</div><div class="acts"><button class="sec" onclick="basket.splice(' + n + ',1);showBasket(' + id + ')">Retirer</button></div></div>'; }).join('') +
    (codes().length ? '<label>Code de réduction</label><select onchange="bCode=this.value;showBasket(' + id + ')"><option value="">Aucun</option>' + codes().map(function (x) { return '<option' + (x.c === bCode ? ' selected' : '') + '>' + esc(x.c) + '</option>'; }).join('') + '</select>' : '') +
    (c.card && c.points >= REWARD ? '<label><input type="checkbox" style="width:auto"' + (bReward ? ' checked' : '') + ' onchange="bReward=this.checked;showBasket(' + id + ')"> Utiliser 1000 points (-15 %)</label>' : '') +
    (basket.length ? totalsHtml(totals(lines, code, bReward, 0)) + '<button class="big" onclick="sellBasket(' + id + ')">Valider la vente</button>' : '') +
    '<button class="sec big" onclick="openClient(' + id + ')">Retour</button>');
}
function showFound(id) { $('found').innerHTML = foundRows(id); }
function foundRows(id) {
  if (!bq.trim()) return '';
  return db.items.filter(function (i) { return i.qty > 0 && norm(i.ref + ' ' + i.name).indexOf(norm(bq.trim())) >= 0; }).slice(0, 5).map(function (i) {
    return '<button class="sec big" style="margin-top:6px;text-align:left" onclick="addBasket(' + id + ',' + i.id + ')">＋ ' + esc(i.ref) + ' ' + esc(i.name) + ' · ' + euro(i.price) + '</button>';
  }).join('');
}
function addBasket(cid, itemId) {
  var b = basket.filter(function (x) { return x.id === itemId; })[0];
  if (!b) basket.push({id: itemId, qty: 1});
  else if (b.qty < item(itemId).qty) b.qty++;
  else toast('Stock insuffisant.');
  bq = ''; showBasket(cid);
}
function sellBasket(id) {
  if (!basket.length) return;
  var pts = commit(client(id), basketLines(), findCode(bCode), bReward, 'Achat sur place');
  basket = []; render(); openClient(id); toast('Vente enregistrée ✅ +' + pts + ' points');
}

/* commande reçue par SMS */
function parseOrder(text) {
  var o = {lines: [], f: {}};
  String(text).split(/\n/).forEach(function (line) {
    line = line.trim(); var m;
    if ((m = /COMMANDE\s+(C-\d+)/.exec(line))) o.num = m[1];
    else if ((m = /^([A-Z0-9]+-\d{3,})\s+x(\d+)\b/i.exec(line))) o.lines.push({ref: m[1], qty: +m[2]});
    else if ((m = /^([^:]+?)\s*:\s*(.*)$/.exec(line))) o.f[norm(m[1])] = m[2].trim();
  });
  return o.num && o.lines.length ? o : null;
}
var pending;
function pasteOrder() {
  sheet('<h3>Commande reçue</h3><p class="mut">Copie le SMS du client, puis colle-le ici.</p><textarea id="sms" rows="8"></textarea><button class="big" onclick="readOrder()">Lire la commande</button><button class="sec big" onclick="closeSheet()">Fermer</button>');
}
function sameClient(f) {
  var mail = norm(f.email), tel = String(f.tel || '').replace(/\D/g, '');
  return db.clients.filter(function (c) {
    var same = norm(c.first + '|' + c.last) === norm((f.prenom || '') + '|' + (f.nom || ''));
    return (mail && norm(c.email) === mail) || (tel && c.phone.replace(/\D/g, '') === tel) || (same && c.birth === (f.naissance || ''));
  })[0];
}
function heldQty(held, id) { return held.reduce(function (t, h) { return t + (h.id === id ? h.qty : 0); }, 0); }
function readOrder() {
  var text = $('sms').value, o = parseOrder(text);
  if (!o) { toast('Je ne reconnais pas une commande. Copie tout le SMS.'); return; }
  if (db.orders.indexOf(o.num) >= 0) { toast('Cette commande est déjà enregistrée.'); return; }
  var problems = [], lines = [];
  var w = findWaiting(o.num), mine = w && w.held || [];
  o.lines.forEach(function (l) {
    var i = db.items.filter(function (x) { return norm(x.ref) === norm(l.ref); })[0];
    if (!i) problems.push('Référence inconnue : ' + l.ref);
    else if (l.qty > i.qty + heldQty(mine, i.id) || l.qty < 1) problems.push('Stock insuffisant : ' + i.name + ' (' + (i.qty + heldQty(mine, i.id)) + ' en stock)');
    else lines.push({id: i.id, qty: l.qty, price: i.price, name: i.name});
  });
  var f = o.f, c = sameClient(f), code = findCode(f.code || ''), warn = [];
  var fid = String(f['code fidelite'] || '').toUpperCase(), reward = !!fid;
  if (f.code && !code) warn.push('Code inconnu ou désactivé : ' + f.code);
  if (reward && !(c && c.reward === fid)) { warn.push('Code fidélité refusé (déjà utilisé ou pas le sien) : pas de -15 %.'); reward = false; }
  var t = totals(lines, code, reward, SHIP);
  if (!problems.length && f.total && f.total.indexOf(euro(t.total)) < 0) warn.push('Le SMS indique ' + f.total + '. Vérifie le montant.');
  pending = {o: o, lines: lines, code: code, reward: reward, client: c, text: text, total: t.total};
  sheet('<h3>Commande ' + esc(o.num) + '</h3><div><b>' + esc((f.prenom || '') + ' ' + (f.nom || '')) + '</b> ' + (c ? '(client connu, ' + c.points + ' points)' : '(nouveau client)') + '</div>' +
    '<div class="mut">' + esc((f.adresse || '') + ' · ' + (f.cp || '') + ' ' + (f.ville || '')) + '<br>Relais : ' + esc(f.relais || '') + '</div>' +
    lines.map(function (l) { return '<div class="card">' + l.qty + ' × ' + esc(l.name) + '</div>'; }).join('') +
    problems.concat(warn).map(function (w) { return '<div class="card" style="color:#a32020">⚠️ ' + esc(w) + '</div>'; }).join('') +
    (problems.length ? '' : totalsHtml(t) + '<p class="mut">Vérifie ta banque avant de valider.</p><button class="big" onclick="acceptOrder()">✅ Paiement reçu : valider</button><button class="sec big" onclick="holdOrder()">⏳ Pas encore payé : mettre en attente</button>') +
    '<button class="sec big" onclick="closeSheet()">Fermer</button>');
}
function acceptOrder() {
  if (!pending || db.orders.indexOf(pending.o.num) >= 0) return;
  var f = pending.o.f, c = pending.client;
  if (!c) { c = blankClient(); c.id = Date.now(); c.card = false; db.clients.push(c); }
  [['first', 'prenom'], ['last', 'nom'], ['address', 'adresse'], ['zip', 'cp'], ['city', 'ville'], ['birth', 'naissance'], ['email', 'email'], ['phone', 'tel'], ['relay', 'relais']].forEach(function (k) { if (f[k[1]]) c[k[0]] = f[k[1]]; });
  if (f.carte === 'oui') c.card = true;
  openCard(c);
  db.orders.push(pending.o.num); forgetWaiting(pending.o.num);
  commit(c, pending.lines, pending.code, pending.reward, 'Commande ' + pending.o.num);
  pending = null; birthdays(); render(); openClient(c.id); toast('Commande enregistrée ✅');
}

/* ---------- codes de réduction (réglages) ---------- */
function codesHtml() {
  return '<div class="card"><h3>Codes de réduction</h3>' + db.codes.map(function (c, n) {
    return '<div class="row" style="margin-top:6px;align-items:center"><span><b>' + esc(c.c) + '</b> -' + esc(c.v) + ' ' + c.t + '</span><button class="sec" style="flex:none" onclick="toggleCode(' + n + ')">' + (c.on ? 'Activé ✅' : 'Désactivé') + '</button><button class="danger" style="flex:none" onclick="removeCode(' + n + ')">✕</button></div>';
  }).join('') + field('c_name', 'Nouveau code', '', 'placeholder="NOEL10" autocapitalize="characters"') +
    '<div class="row" style="margin-top:8px"><input id="c_val" placeholder="10" inputmode="decimal"><select id="c_type"><option>%</option><option>€</option></select><button style="flex:none" onclick="addCode()">Ajouter</button></div></div>';
}
function addCode() {
  var name = $('c_name').value.replace(/\s/g, '').toUpperCase(), v = num($('c_val').value), t = $('c_type').value;
  if (!name || !v || (t === '%' && v > 100)) { toast('Écris un code et sa valeur.'); return; }
  if (db.codes.some(function (c) { return norm(c.c) === norm(name); })) { toast('Ce code existe déjà.'); return; }
  keepSettings(); db.codes.push({c: name, v: v, t: t, on: true}); save(); render();
}
function toggleCode(n) { keepSettings(); db.codes[n].on = !db.codes[n].on; save(); render(); }
function removeCode(n) { keepSettings(); db.codes.splice(n, 1); save(); render(); }
