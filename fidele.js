'use strict';
/* points, cadeaux, carte de fidélité et caisse */
var RATIO = 10, TIERS = [300, 750, 1500], GRAMS = {300: '5 à 15 g', 750: '20 à 50 g', 1500: '60 à 150 g'}, PER_TIER = 3, YEAR = 365 * 24 * 3600 * 1000;

function pointsFor(amount) { return Math.floor(cents(amount) * RATIO + 1e-6); }
function monthKey(d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
function nextMonth() { var d = new Date(); return monthKey(new Date(d.getFullYear(), d.getMonth() + 1, 1)); }
function monthName(k) { return new Date(+k.slice(0, 4), +k.slice(5) - 1, 1).toLocaleDateString('fr-FR', {month: 'long', year: 'numeric'}); }

/* anciens comptes (1 € = 1 point) : les achats comptent maintenant 10 fois plus */
function migrate(d) {
  if (d.pts10) return;
  d.clients.forEach(function (c) {
    var bonus = 0, last = '';
    (c.history || []).forEach(function (h) {
      if (/Création de la carte|Anniversaire/.test(h.text)) bonus += h.pts;
      else if (h.pts > 0) last = h.date;
    });
    bonus = Math.min(bonus, c.points);
    c.points = (c.points - bonus) * RATIO + bonus;
    c.lastBuy = last || c.cardDate || new Date().toISOString();
    delete c.reward;
  });
  d.sales.forEach(function (s) { if (s.pts) s.pts *= RATIO; if (s.used) s.used *= RATIO; });
  d.pts10 = true;
}
/* les points tombent 12 mois après le dernier achat */
function expire() {
  var n = 0;
  db.clients.forEach(function (c) {
    if (c.points && c.lastBuy && Date.now() - Date.parse(c.lastBuy) > YEAR) { history(c, 'Points expirés (12 mois sans achat)', -c.points); n++; }
  });
  if (n) persist();
}
function birthdayDue(c, buying) {
  var b = parseBirth(c.birth), now = new Date();
  return !!(c.card && b && b.m === now.getMonth() + 1 && c.bday !== now.getFullYear() && (buying || (c.lastBuy && monthKey(new Date(c.lastBuy)) === monthKey())));
}
function gift(id) { return db.gifts.filter(function (g) { return g.id === id; })[0]; }
function monthGifts(month) { return db.gifts.filter(function (g) { return g.month === (month || monthKey()); }); }
function available(points) { return monthGifts().filter(function (g) { return g.qty > 0 && g.tier <= points; }); }
function birthdayGifts() { return monthGifts().filter(function (g) { return g.qty > 0 && g.tier === TIERS[0]; }); }
function giveGift(c, g, birthday) {
  var cost = birthday ? 0 : g.tier;
  g.qty--;
  if (birthday) c.bday = new Date().getFullYear();
  history(c, (birthday ? '🎂 Cadeau d\'anniversaire : ' : '🎁 Cadeau : ') + g.name, -cost);
  return {id: g.id, cost: cost, birthday: !!birthday};
}
function offer(cid, gid, birthday) {
  var c = client(cid), g = gift(gid);
  if (!confirm('Offrir « ' + g.name + ' » à ' + fullName(c) + ' ?' + (birthday ? '' : ' (-' + g.tier + ' points)'))) return;
  giveGift(c, g, birthday); persist(); openClient(cid);
}
function offersHtml(c) {
  if (!c.card) return '';
  function button(g, b) { return '<button class="sec big" style="margin-top:6px" onclick="offer(' + c.id + ',' + g.id + ',' + b + ')">' + esc(g.name) + (b ? '' : ' (' + g.tier + ' pts)') + '</button>'; }
  var out = '';
  if (birthdayDue(c)) out += '<div class="card"><b>🎂 Son cadeau d\'anniversaire</b>' + (birthdayGifts().map(function (g) { return button(g, true); }).join('') || '<div class="mut">Ajoute un cadeau à 300 points ce mois-ci.</div>') + '</div>';
  if (c.points >= TIERS[0]) out += '<div class="card"><b>🎁 Elle peut avoir un cadeau</b><div class="mut">ou garder ses points</div>' + (available(c.points).map(function (g) { return button(g, false); }).join('') || '<div class="mut">Aucun cadeau en stock ce mois-ci.</div>') + '</div>';
  return out;
}
function nextTier(points) { return TIERS.filter(function (t) { return t > points; })[0]; }

/* ---------- carte virtuelle ---------- */
function cardNumber(c) { return 'AFMB ' + String(c.id).slice(-8).replace(/(\d{4})/, '$1 '); }
function drawCard(cv, c) {
  var x = cv.getContext('2d'), g = x.createLinearGradient(0, 0, 1000, 600);
  g.addColorStop(0, '#7d4cb5'); g.addColorStop(1, '#3d2260');
  x.fillStyle = g; x.fillRect(0, 0, 1000, 600);
  x.fillStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.arc(900, 80, 260, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
  x.textAlign = 'left'; x.font = 'bold 58px sans-serif'; x.fillText('AFMB Creation', 60, 105);
  x.font = '32px sans-serif'; x.fillText('Carte de fidélité', 60, 155);
  x.font = 'bold 52px sans-serif'; x.fillText(fullName(c), 60, 300, 640);
  x.font = '30px monospace'; x.fillText(cardNumber(c), 60, 355);
  x.textAlign = 'right'; x.font = 'bold 120px sans-serif'; x.fillText(c.points, 940, 320);
  x.font = '34px sans-serif'; x.fillText('points', 940, 370);
  var n = nextTier(c.points), top = TIERS[TIERS.length - 1];
  x.fillStyle = 'rgba(255,255,255,.25)'; x.fillRect(60, 430, 880, 22);
  x.fillStyle = '#ffd36b'; x.fillRect(60, 430, 880 * Math.min(c.points / top, 1), 22);
  TIERS.forEach(function (t) { x.fillStyle = '#fff'; x.fillRect(60 + 880 * t / top - 4, 422, 4, 38); });
  x.textAlign = 'left'; x.font = '32px sans-serif';
  x.fillText(n ? 'Encore ' + (n - c.points) + ' points pour le palier cadeau ' + n : 'Tous les cadeaux sont débloqués 🎁', 60, 512);
  x.font = '26px sans-serif';
  x.fillText('1 € = 10 points · points valables jusqu\'au ' + new Date(Date.parse(c.lastBuy || c.cardDate || new Date().toISOString()) + YEAR).toLocaleDateString('fr-FR'), 60, 560);
}
function showCard(id) {
  var c = client(id);
  sheet('<h3>Sa carte</h3><canvas id="cardimg" width="1000" height="600" style="width:100%;border-radius:14px"></canvas>' +
    '<button class="big" onclick="shareCard(' + id + ')">📤 Envoyer sa carte</button><button class="sec big" onclick="openClient(' + id + ')">Retour</button>');
  drawCard($('cardimg'), c);
}
function shareCard(id) {
  var c = client(id);
  Native.shareImage($('cardimg').toDataURL('image/jpeg', 0.92).split(',')[1], 'Voici ta carte de fidélité AFMB Creation 💜');
}

/* ---------- caisse ---------- */
var ticket = newTicket(), tq = '';
function newTicket() { return {lines: [], client: 0, code: '', pay: '', given: '', gift: 0, bgift: 0, mode: ''}; }
function ticketLines() {
  ticket.lines = ticket.lines.filter(function (l) { var i = item(l.id); if (i) l.qty = Math.min(l.qty, i.qty); return i && l.qty > 0; });
  return ticket.lines.map(function (l) { return {id: l.id, qty: l.qty, price: item(l.id).price}; });
}
function ticketTotal() { return totals(ticketLines(), findCode(ticket.code), 0); }
function saleAmount(s) { return s.total != null ? s.total : s.price * s.qty; }
function todayHtml() {
  var day = new Date().toDateString(), sum = {}, all = 0;
  db.sales.forEach(function (s) {
    if (new Date(s.date).toDateString() !== day) return;
    var k = s.pay || 'Autre'; sum[k] = cents((sum[k] || 0) + saleAmount(s)); all = cents(all + saleAmount(s));
  });
  return '<div class="card" style="margin:0 0 10px"><b>Aujourd\'hui : ' + euro(all) + '</b><div class="mut">' + (Object.keys(sum).map(function (k) { return k + ' ' + euro(sum[k]); }).join(' · ') || 'Aucune vente') + '</div></div>';
}
function cashHtml() {
  return todayHtml() + '<input placeholder="Référence ou nom…" value="' + esc(tq) + '" oninput="tq=this.value;showTiles()"><div id="tiles">' + tilesHtml() + '</div><div id="paybar">' + payBar() + '</div>';
}
function tilesHtml() {
  var list = db.items.filter(function (i) { return i.qty > 0 && (!tq.trim() || norm(i.ref + ' ' + i.name).indexOf(norm(tq.trim())) >= 0); }).slice().reverse();
  if (!list.length) return '<div class="empty">Aucun article en stock.</div>';
  return '<div class="tiles">' + list.map(function (i) {
    var l = ticket.lines.filter(function (x) { return x.id === i.id; })[0];
    return '<div class="card tile' + (l ? ' picked' : '') + '" onclick="addTicket(' + i.id + ')">' + img(localPhoto(i)) + '<div class="mut">' + esc(i.ref) + '</div><div class="price">' + euro(i.price) + '</div>' + (l ? '<span class="badge">' + l.qty + '</span>' : '') + '</div>';
  }).join('') + '</div>';
}
function payBar() {
  if (!ticket.lines.length) return '';
  var n = ticket.lines.reduce(function (t, l) { return t + l.qty; }, 0);
  return '<button class="paybar" onclick="showPay()">Encaisser ' + euro(ticketTotal().total) + ' · ' + n + ' article' + (n > 1 ? 's' : '') + '</button>';
}
function showTiles() { $('tiles').innerHTML = tilesHtml(); $('paybar').innerHTML = payBar(); }
function addTicket(id) {
  var l = ticket.lines.filter(function (x) { return x.id === id; })[0];
  if (!l) ticket.lines.push({id: id, qty: 1});
  else if (l.qty < item(id).qty) l.qty++;
  else toast('Il n\'y en a pas plus en stock.');
  showTiles();
}
function ticketQty(id, d) {
  ticket.lines.forEach(function (l) { if (l.id === id) l.qty = Math.min(item(id).qty, l.qty + d); });
  if (!ticketLines().length) { closeSheet(); render(); return; }
  showPay();
}
function startBasket(id) { ticket = newTicket(); ticket.client = id; tq = ''; closeSheet(); go('cash'); }
function change() {
  var total = ticketTotal().total, given = num(ticket.given);
  if (!ticket.given) return '';
  return given >= total ? 'Monnaie à rendre : ' + euro(cents(given - total)) : 'Il manque ' + euro(cents(total - given));
}
function pickClient(id) { ticket.client = id; ticket.mode = ''; ticket.gift = 0; ticket.bgift = 0; showPay(); }
function clientFound(q) {
  if (!q.trim()) return '';
  return db.clients.filter(function (c) { return norm(fullName(c) + ' ' + c.phone).indexOf(norm(q.trim())) >= 0; }).slice(0, 5).map(function (c) {
    return '<button class="sec big" style="margin-top:6px;text-align:left" onclick="pickClient(' + c.id + ')">' + esc(fullName(c)) + ' · ' + (c.card ? c.points + ' pts' : 'sans carte') + '</button>';
  }).join('') || '<div class="mut">Pas trouvée.</div>';
}
function clientBlock() {
  var c = ticket.client && client(ticket.client);
  if (c) {
    var after = c.card ? c.points + pointsFor(ticketTotal().goods) : 0, out = '<div class="card"><b>👤 ' + esc(fullName(c)) + '</b>';
    if (!c.card) out += '<button class="sec big" onclick="addCard(' + c.id + ')">Créer sa carte de fidélité</button>';
    else {
      out += '<div class="price">⭐ ' + c.points + ' → ' + after + ' points</div>';
      var list = available(after);
      if (list.length) out += '<label>🎁 Cadeau</label><select onchange="ticket.gift=+this.value"><option value="0">Elle garde ses points</option>' + list.map(function (g) { return '<option value="' + g.id + '"' + (g.id === ticket.gift ? ' selected' : '') + '>' + esc(g.name) + ' (' + g.tier + ' pts)</option>'; }).join('') + '</select>';
      else if (after >= TIERS[0]) out += '<div class="mut">Aucun cadeau en stock ce mois-ci.</div>';
      if (birthdayDue(c, true) && birthdayGifts().length) out += '<label>🎂 Cadeau d\'anniversaire</label><select onchange="ticket.bgift=+this.value"><option value="0">Pas maintenant</option>' + birthdayGifts().map(function (g) { return '<option value="' + g.id + '"' + (g.id === ticket.bgift ? ' selected' : '') + '>' + esc(g.name) + '</option>'; }).join('') + '</select>';
    }
    return out + '<button class="sec big" onclick="pickClient(0)">Changer</button></div>';
  }
  if (ticket.mode === 'new') return '<div class="card"><b>Nouvelle cliente</b>' + field('n_first', 'Prénom', '') + field('n_last', 'Nom', '') + field('n_phone', 'Téléphone', '', 'inputmode="tel"') +
    field('n_birth', 'Anniversaire (JJ/MM/AAAA)', '', 'inputmode="numeric" oninput="slashes(this)"') + '<button class="big" onclick="newClient()">Créer sa carte</button><button class="sec big" onclick="ticket.mode=\'\';showPay()">Annuler</button></div>';
  return '<div class="card"><b>Cliente (pour les points)</b><input placeholder="Chercher : nom ou téléphone" style="margin-top:6px" oninput="$(\'who\').innerHTML=clientFound(this.value)"><div id="who"></div><button class="sec big" onclick="ticket.mode=\'new\';showPay()">＋ Nouvelle cliente</button></div>';
}
function addCard(id) { var c = client(id); c.card = true; openCard(c); persist(); showPay(); }
function newClient() {
  var first = $('n_first').value.trim(), last = $('n_last').value.trim(), birth = $('n_birth').value.trim();
  if (!first) { toast('Il manque son prénom.'); return; }
  if (birth && !parseBirth(birth)) { toast('Date : JJ/MM/AAAA'); return; }
  var c = blankClient(); c.id = Date.now(); c.first = first; c.last = last; c.phone = $('n_phone').value.trim(); c.birth = birth;
  db.clients.push(c); openCard(c); persist(); pickClient(c.id); toast('Carte créée ✅');
}
function setPay(p) { ticket.pay = p; showPay(); }
function showPay() {
  var lines = ticketLines(), t = ticketTotal(), list = codes(), y = $('sheet').classList.contains('open') ? $('box').scrollTop : 0;
  sheet('<h3>Encaisser</h3>' + lines.map(function (l) {
    var i = item(l.id);
    return '<div class="card"><b>' + esc(i.name) + '</b><div class="mut">' + esc(i.ref) + ' · ' + euro(i.price) + '</div><div class="acts"><button class="sec" onclick="ticketQty(' + l.id + ',-1)">−</button><b style="flex:1;text-align:center">' + l.qty + '</b><button class="sec" onclick="ticketQty(' + l.id + ',1)">+</button></div></div>';
  }).join('') + clientBlock() +
    (list.length ? '<label>Code de réduction</label><select onchange="ticket.code=this.value;showPay()"><option value="">Aucun</option>' + list.map(function (x) { return '<option' + (x.c === ticket.code ? ' selected' : '') + '>' + esc(x.c) + '</option>'; }).join('') + '</select>' : '') +
    totalsHtml(t) +
    '<div class="acts">' + ['Espèces', 'Carte', 'Virement'].map(function (p) { return '<button class="' + (ticket.pay === p ? '' : 'sec') + '" onclick="setPay(\'' + p + '\')">' + p + '</button>'; }).join('') + '</div>' +
    (ticket.pay === 'Espèces' ? field('given', 'Elle me donne (€)', ticket.given, 'inputmode="decimal" oninput="ticket.given=this.value;$(\'back\').textContent=change()"') + '<div class="price" style="font-size:20px" id="back">' + change() + '</div>' : '') +
    '<button class="big" onclick="validatePay()">✅ Valider la vente</button><button class="sec big" onclick="closeSheet();render()">Ajouter d\'autres articles</button>');
  $('box').scrollTop = y;
}
function validatePay() {
  var lines = ticketLines(); if (!lines.length) return;
  if (ticket.mode === 'new') { toast('Crée d\'abord sa carte, ou touche Annuler.'); return; }
  if (!ticket.pay) { toast('Choisis : espèces, carte ou virement.'); return; }
  var t = ticketTotal(), back = change();
  if (ticket.pay === 'Espèces' && ticket.given && num(ticket.given) < t.total) { toast(back); return; }
  var c = ticket.client && client(ticket.client), code = findCode(ticket.code), pts = 0;
  if (c) pts = commit(c, lines, code, 'Achat sur place', {pay: ticket.pay, gift: ticket.gift, bgift: ticket.bgift});
  else {
    var factor = t.sub ? t.goods / t.sub : 0, cum = 0, paid = 0, now = Date.now();
    lines.forEach(function (l, n) {
      var i = item(l.id); cum += l.price * l.qty; var amount = cents(cum * factor - paid); paid = cents(paid + amount); i.qty -= l.qty;
      db.sales.push({id: now + n, ticket: now, itemId: i.id, ref: i.ref, name: i.name, qty: l.qty, price: cents(amount / l.qty), total: amount, pay: ticket.pay, date: new Date().toISOString()});
    });
    save();
  }
  var pay = ticket.pay; ticket = newTicket(); tq = ''; render();
  sheet('<h3>Vente enregistrée ✅</h3><div class="price" style="font-size:24px">' + euro(t.total) + ' · ' + pay + '</div>' +
    (pay === 'Espèces' && back ? '<div class="price" style="font-size:22px">' + back + '</div>' : '') +
    (c && c.card ? '<div class="card">⭐ +' + pts + ' points · total ' + c.points + '</div><button class="big" onclick="showCard(' + c.id + ')">📇 Envoyer sa carte</button>' : '') +
    '<button class="sec big" onclick="closeSheet()">Vente suivante</button>');
}

/* ---------- onglet Cadeaux (vendeuse) ---------- */
var giftMonth = monthKey(), gdraft = null;
function giftCost(g) { return cents(num(g.grams) * num(db.settings.kg) / 1000); }
function giftsHtml() {
  var list = monthGifts(giftMonth), previous = db.gifts.filter(function (g) { return g.month < giftMonth; });
  return '<div class="acts" style="margin:0 0 6px">' + [monthKey(), nextMonth()].map(function (m) { return '<button class="' + (giftMonth === m ? '' : 'sec') + '" onclick="giftMonth=\'' + m + '\';render()">' + monthName(m) + '</button>'; }).join('') + '</div>' +
    (!list.length && previous.length ? '<button class="sec big" onclick="copyGifts()">Reprendre les derniers cadeaux</button>' : '') +
    TIERS.map(function (t) {
      var here = list.filter(function (g) { return g.tier === t; });
      return '<h3 style="margin-top:14px">' + t + ' points <span class="mut">(' + t / RATIO + ' €) · ' + here.length + ' / ' + PER_TIER + '</span></h3><div class="mut">⚖️ Conseillé : ' + GRAMS[t] + '</div>' + here.map(function (g) {
        return '<div class="card"><div class="item">' + img(localPhoto(g)) + '<div class="info"><b>' + esc(g.name) + '</b><div class="mut">en stock : ' + g.qty + '</div>' + (num(g.grams) ? '<div class="mut">filament : ' + euro(giftCost(g)) + (g.hours ? ' · ' + esc(g.hours) + ' h' : '') + '</div>' : '') + '</div></div>' +
          '<div class="acts"><button class="sec" onclick="editGift(' + g.id + ')">Modifier</button>' + (g.maker ? '<button class="sec" onclick="Native.open(gift(' + g.id + ').maker)">Ouvrir le fichier</button>' : '') + '</div></div>';
      }).join('') + (here.length < PER_TIER ? '<button class="sec big" style="margin-top:6px" onclick="editGift(0,' + t + ')">＋ Ajouter un cadeau</button>' : '');
    }).join('');
}
function gramsHint(t) { return '⚖️ Conseillé pour ce palier : ' + GRAMS[t]; }
function copyGifts() {
  var months = db.gifts.filter(function (g) { return g.month < giftMonth; }).map(function (g) { return g.month; }).sort(), last = months[months.length - 1];
  monthGifts(last).forEach(function (g, n) { db.gifts.push(Object.assign({}, g, {id: Date.now() + n, month: giftMonth})); });
  persist(); render();
}
function editGift(id, tier) {
  gdraft = id ? Object.assign({}, gift(id)) : {id: 0, name: '', tier: tier, qty: 1, month: giftMonth, photo: '', maker: '', grams: '', hours: ''};
  giftForm();
}
function giftForm() {
  var g = gdraft;
  sheet('<h3>' + (g.id ? 'Modifier le cadeau' : 'Nouveau cadeau') + '</h3><div class="card" style="text-align:center"><div id="photo"></div><div class="acts"><button class="sec" onclick="giftPhoto(true)">📷 Prendre une photo</button><button class="sec" onclick="giftPhoto(false)">Galerie</button></div></div>' +
    field('g_name', 'Nom du cadeau', g.name) + field('g_maker', 'Lien du fichier (MakerWorld)', g.maker, 'inputmode="url"') +
    '<div class="row"><div>' + field('g_grams', 'Grammes', g.grams, 'inputmode="decimal"') + '</div><div>' + field('g_hours', 'Heures', g.hours, 'inputmode="decimal"') + '</div></div>' +
    '<label>Palier</label><select id="g_tier" onchange="$(\'g_hint\').textContent=gramsHint(+this.value)">' + TIERS.map(function (t) { return '<option value="' + t + '"' + (t === g.tier ? ' selected' : '') + '>' + t + ' points</option>'; }).join('') + '</select><div class="mut" id="g_hint">' + gramsHint(g.tier) + '</div>' +
    '<div class="row"><div>' + field('g_qty', 'Combien tu en as', g.qty, 'inputmode="numeric"') + '</div><div><label>Mois</label><select id="g_month">' + [monthKey(), nextMonth()].map(function (m) { return '<option value="' + m + '"' + (m === g.month ? ' selected' : '') + '>' + monthName(m) + '</option>'; }).join('') + '</select></div></div>' +
    '<button class="big" onclick="saveGift()">Enregistrer</button><div class="row"><button class="sec big" onclick="closeSheet()">Fermer</button>' + (g.id ? '<button class="danger big" onclick="removeGift(' + g.id + ')">Supprimer</button>' : '') + '</div>');
  showGiftPhoto();
}
function showGiftPhoto() { $('photo').innerHTML = gdraft.photo ? '<img src="' + esc(Native.photoUrl(gdraft.photo)) + '" style="max-width:100%;max-height:200px;border-radius:10px">' : '<div class="mut" style="padding:20px">Pas encore de photo</div>'; }
function readGift(g) {
  ['name', 'maker', 'grams', 'hours'].forEach(function (k) { g[k] = $('g_' + k).value.trim(); });
  g.tier = +$('g_tier').value; g.qty = Math.floor(num($('g_qty').value)); g.month = $('g_month').value;
  return g;
}
function giftPhoto(camera) {
  var d = readGift(gdraft);
  store('gdraft', d);
  call(function (id) { Native.pickPhoto(id, camera); }).then(function (n) { store('gdraft', null); if (gdraft === d) { d.photo = n; showGiftPhoto(); } }, function (e) { store('gdraft', null); if (e) toast(e); });
}
/* si le téléphone a relancé l'appli pendant la photo */
function resumeGift() {
  var d = store('gdraft'); if (!d) return;
  store('gdraft', null); gdraft = d; tab = 'gifts'; render(); giftForm();
  var n = Native.lastPhoto(); if (n && n !== '-') { d.photo = n; showGiftPhoto(); }
}
function saveGift() {
  var g = readGift(gdraft);
  if (!g.name) { toast('Il manque le nom du cadeau.'); return; }
  if (monthGifts(g.month).filter(function (x) { return x.tier === g.tier && x.id !== g.id; }).length >= PER_TIER) { toast('Il y a déjà ' + PER_TIER + ' cadeaux à ce palier.'); return; }
  if (!g.id) { g.id = Date.now(); db.gifts.push(g); } else db.gifts[db.gifts.indexOf(gift(g.id))] = g;
  giftMonth = g.month; persist(); closeSheet(); render(); toast('Cadeau enregistré ✅');
}
function removeGift(id) {
  if (!confirm('Supprimer ce cadeau ?')) return;
  db.gifts = db.gifts.filter(function (g) { return g.id !== id; }); persist(); closeSheet(); render();
}
function onlineGifts() { return db.gifts.filter(function (g) { return g.month >= monthKey() && g.qty > 0; }).map(function (g) { return {name: g.name, tier: g.tier, month: g.month, photo: g.photo || ''}; }); }

/* ---------- onglet Cadeau du mois (cliente) ---------- */
function monthGiftHtml() {
  var list = (remote && remote.gifts || []).filter(function (g) { return g.month === monthKey(); });
  return '<div class="card" style="margin:0"><b>Ta carte de fidélité</b><div class="mut">1 € = 10 points. À chaque palier, choisis un cadeau ou garde tes points.<br>🎂 Le mois de ton anniversaire : un petit cadeau avec un achat.<br>Points valables 12 mois après ton dernier achat.</div></div>' +
    (list.length ? TIERS.map(function (t) {
      var here = list.filter(function (g) { return g.tier === t; });
      return here.length ? '<h3 style="margin-top:14px">' + t + ' points <span class="mut">(' + t / RATIO + ' € d\'achats)</span></h3><div class="grid">' + here.map(function (g) {
        var src = /^p[0-9]+\.jpg$/.test(g.photo) ? 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/main/photos/' + g.photo : '';
        return '<div class="card">' + img(src) + '<b>' + esc(g.name) + '</b></div>';
      }).join('') + '</div>' : '';
    }).join('') : '<div class="empty">Les cadeaux du mois arrivent bientôt 🎁</div>');
}
