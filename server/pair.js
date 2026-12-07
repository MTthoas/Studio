/* Studio · écran d'appairage. Script classique, sans dépendance ni stockage local.
   Toute donnée venue du réseau est posée par textContent. */
(function () {
  'use strict';

  var LEN = 20;
  var VALID = /^[0-9A-HJKMNP-TV-Z]$/; // base32 Crockford : sans I, L, O, U
  var TIMEOUT = 15000;

  var DICT = {
    fr: {
      docTitle: 'Appairer cet appareil · Studio',
      title: 'Appairer cet appareil',
      serverLabel: 'Serveur',
      serverLoading: 'connexion…',
      where1: 'Saisissez le code affiché dans le terminal du serveur, ou par la commande',
      where2: '.',
      codeLabel: "Code d'appairage",
      deviceLabel: 'Nom de cet appareil',
      deviceHint: 'Pour le reconnaître dans la liste du serveur.',
      submit: 'Appairer',
      sending: 'Appairage…',
      done: 'Appairé, ouverture…',
      count: '{n} / 20',
      countFull: 'Code complet',
      ignored: 'Caractère ignoré : {c}',
      helloFail: 'Le serveur ne répond pas. Vous pouvez tout de même essayer.',
      generic: "L'appairage a échoué. Vérifiez la connexion au réseau privé, puis réessayez.",
      note1: "Cette page n'est joignable que par votre réseau privé.",
      note2: "Le code ne sert qu'une fois et expire au bout de 15 minutes.",
      note3: 'Cet appareil peut être révoqué à tout moment depuis le serveur.',
      dev: { iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', win: 'PC Windows', android: 'Android', linux: 'Linux', other: 'Navigateur' }
    },
    en: {
      docTitle: 'Pair this device · Studio',
      title: 'Pair this device',
      serverLabel: 'Server',
      serverLoading: 'connecting…',
      where1: 'Enter the code shown in the server terminal, or by the command',
      where2: '.',
      codeLabel: 'Pairing code',
      deviceLabel: 'Name of this device',
      deviceHint: "To recognise it in the server's list.",
      submit: 'Pair',
      sending: 'Pairing…',
      done: 'Paired, opening…',
      count: '{n} / 20',
      countFull: 'Code complete',
      ignored: 'Character ignored: {c}',
      helloFail: 'The server is not responding. You can still try.',
      generic: 'Pairing failed. Check your connection to the private network, then try again.',
      note1: 'This page can only be reached through your private network.',
      note2: 'The code works once and expires after 15 minutes.',
      note3: 'This device can be revoked at any time from the server.',
      dev: { iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', win: 'Windows PC', android: 'Android', linux: 'Linux', other: 'Browser' }
    }
  };

  var lang = /^fr\b/i.test(navigator.language || '') ? 'fr' : 'en';
  var T = DICT[lang];

  function fmt(s, vars) {
    return s.replace(/\{(\w+)\}/g, function (_, k) { return vars && k in vars ? String(vars[k]) : ''; });
  }

  function $(id) { return document.getElementById(id); }

  function applyLang() {
    document.documentElement.lang = lang;
    var nodes = document.querySelectorAll('[data-t]');
    for (var i = 0; i < nodes.length; i++) {
      var k = nodes[i].getAttribute('data-t');
      if (typeof T[k] === 'string') nodes[i].textContent = T[k];
    }
  }

  function guessDevice() {
    var ua = navigator.userAgent || '';
    var touch = (navigator.maxTouchPoints || 0) > 1;
    if (/iPhone|iPod/.test(ua)) return T.dev.iphone;
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) return T.dev.ipad;
    if (/Android/.test(ua)) return T.dev.android;
    if (/Windows/.test(ua)) return T.dev.win;
    if (/Macintosh|Mac OS X/.test(ua)) return T.dev.mac;
    if (/Linux|X11|CrOS/.test(ua)) return T.dev.linux;
    return T.dev.other;
  }

  /* Normalise un fragment saisi : majuscules, O→0, I/L→1, séparateurs retirés.
     Renvoie les caractères valides et le premier caractère rejeté (hors séparateurs). */
  function clean(raw) {
    var out = '';
    var bad = '';
    var s = String(raw || '').toUpperCase();
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === 'O') c = '0';
      else if (c === 'I' || c === 'L') c = '1';
      if (VALID.test(c)) out += c;
      else if (!bad && !/[\s\-_.·–—]/.test(c)) bad = c;
    }
    return { code: out, bad: bad };
  }

  function group(code) {
    var parts = [];
    for (var i = 0; i < code.length; i += 5) parts.push(code.slice(i, i + 5));
    return parts.join('-');
  }

  // Position dans la chaîne groupée qui suit le n-ième caractère utile.
  function caretFor(n) {
    if (n <= 0) return 0;
    return n + Math.floor((n - 1) / 5);
  }

  function init() {
    applyLang();

    var form = $('pair-form');
    var codeEl = $('pair-code');
    var devEl = $('pair-device');
    var btn = $('pair-submit');
    var btnLabel = $('pair-submit-label');
    var hint = $('pair-code-hint');
    var errEl = $('pair-error');
    var serverName = $('pair-server-name');

    var code = '';
    var state = 'idle';
    var warnTimer = 0;

    devEl.value = guessDevice().slice(0, 64);

    function setState(s) {
      state = s;
      form.setAttribute('data-state', s);
      var busy = s === 'sending' || s === 'done';
      form.setAttribute('aria-busy', busy ? 'true' : 'false');
      codeEl.disabled = busy;
      devEl.disabled = busy;
      btnLabel.textContent = s === 'sending' ? T.sending : s === 'done' ? T.done : T.submit;
      btn.disabled = busy || code.length !== LEN;
    }

    function showError(msg) {
      errEl.textContent = msg || '';
      codeEl.setAttribute('aria-invalid', msg ? 'true' : 'false');
      if (msg) errEl.setAttribute('data-shown', 'true');
      else errEl.removeAttribute('data-shown');
    }

    function renderHint(bad) {
      clearTimeout(warnTimer);
      if (bad) {
        hint.textContent = fmt(T.ignored, { c: bad });
        hint.setAttribute('data-warn', 'true');
        hint.removeAttribute('data-full');
        warnTimer = setTimeout(function () { renderHint(''); }, 2200);
        return;
      }
      hint.removeAttribute('data-warn');
      hint.setAttribute('data-count', String(code.length));
      if (code.length === LEN) {
        hint.textContent = T.countFull;
        hint.setAttribute('data-full', 'true');
      } else {
        hint.textContent = fmt(T.count, { n: code.length });
        hint.removeAttribute('data-full');
      }
    }

    function onCodeInput() {
      var raw = codeEl.value;
      var pos = codeEl.selectionStart == null ? raw.length : codeEl.selectionStart;
      var before = clean(raw.slice(0, pos)).code.length;
      var res = clean(raw);
      var next = res.code.slice(0, LEN);
      var changed = next !== code;
      code = next;
      var shown = group(code);
      if (codeEl.value !== shown) {
        codeEl.value = shown;
        if (document.activeElement === codeEl) {
          var c = caretFor(Math.min(before, code.length));
          try { codeEl.setSelectionRange(c, c); } catch (e) { /* type sans sélection */ }
        }
      }
      if (changed && state === 'error') { showError(''); setState('idle'); }
      renderHint(res.bad);
      btn.disabled = state === 'sending' || state === 'done' || code.length !== LEN;
    }

    codeEl.addEventListener('input', onCodeInput);
    codeEl.addEventListener('paste', function () { setTimeout(onCodeInput, 0); });

    function redirect() { location.replace('/'); }

    function request(url, opts) {
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT) : 0;
      if (ctrl) opts.signal = ctrl.signal;
      return fetch(url, opts).then(function (r) {
        clearTimeout(timer);
        return r.text().then(function (txt) {
          var body = null;
          try { body = JSON.parse(txt); } catch (e) { body = null; }
          return { status: r.status, ok: r.ok, body: body };
        });
      }, function (e) { clearTimeout(timer); throw e; });
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (state === 'sending' || state === 'done') return;
      if (code.length !== LEN) { codeEl.focus(); return; }
      var name = devEl.value.trim().slice(0, 64) || guessDevice();
      showError('');
      setState('sending');
      request('/api/pair', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Studio': '1' },
        body: JSON.stringify({ code: code, name: name })
      }).then(function (res) {
        if (res.ok && res.body && res.body.ok === true) {
          setState('done');
          redirect();
          return;
        }
        var msg = res.body && typeof res.body.message === 'string' && res.body.message.trim()
          ? res.body.message : T.generic;
        fail(msg);
      }, function () { fail(T.generic); });
    });

    function fail(msg) {
      setState('error');
      showError(msg);
      codeEl.focus();
      try { codeEl.select(); } catch (e) { /* rien */ }
    }

    // Présentation du serveur ; redirection immédiate si ce navigateur est déjà appairé.
    request('/api/hello', { method: 'GET', credentials: 'same-origin', cache: 'no-store' }).then(function (res) {
      var b = res.body;
      if (!b || b.ok !== true) throw new Error('hello');
      if (b.paired === true) { redirect(); return; }
      var n = typeof b.name === 'string' ? b.name.trim() : '';
      if (n) serverName.textContent = n.slice(0, 80);
      document.body.setAttribute('data-hello', n ? 'ok' : 'error');
    }).catch(function () {
      document.body.setAttribute('data-hello', 'error');
      if (state === 'idle' && !errEl.textContent) errEl.textContent = T.helloFail;
    });

    // Au retour sur la page (onglet restauré), on resynchronise l'affichage.
    onCodeInput();
    setState('idle');
    if (!codeEl.value) codeEl.focus();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
