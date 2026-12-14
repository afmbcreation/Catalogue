'use strict';
/* version navigateur (iPhone) */
(function () {
  var KEY = 'Jg/1WOpfteqLOKYq7tTdQlS0ypXzO+YImGl/xWiN8FI=';
  function bytes(b) { var s = atob(b), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  var clear = {};
  try { clear = JSON.parse(localStorage.getItem('pay')) || {}; } catch (e) { clear = {}; }
  function unlock(data) {
    var all = bytes(data);
    return crypto.subtle.importKey('raw', bytes(KEY), 'AES-GCM', false, ['decrypt']).then(function (k) {
      return crypto.subtle.decrypt({name: 'AES-GCM', iv: all.slice(0, 12)}, k, all.slice(12));
    }).then(function (p) { clear = {}; clear[data] = new TextDecoder().decode(p); try { localStorage.setItem('pay', JSON.stringify(clear)); } catch (e) { } });
  }
  window.Native = {
    isAdmin: function () { return false; },
    load: function () { return ''; },
    save: function () { return true; },
    lastPhoto: function () { return ''; },
    decrypt: function (d) { return clear[d] || ''; },
    encrypt: function () { return ''; },
    shareImage: function () { },
    copy: function (t) { if (navigator.clipboard) navigator.clipboard.writeText(t); },
    open: function (u) { var a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); },
    sms: function (n, t) { var ios = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent); location.href = 'sms:' + n.replace(/\s/g, '') + (ios ? '&' : '?') + 'body=' + encodeURIComponent(t); },
    http: function (id, method, url, token, sent) {
      var status;
      fetch(url, {method: method, body: sent || undefined, cache: 'no-store'}).then(function (r) { status = r.status; return r.text(); }).then(function (body) {
        var done = function () { nativeReply(id, true, JSON.stringify({status: status, body: body})); };
        var pay; try { pay = JSON.parse(body).pay; } catch (e) { pay = null; }
        if (status === 200 && pay) unlock(pay).then(done, done); else done();
      }, function () { nativeReply(id, false, 'Pas de connexion internet.'); });
    }
  };
})();
