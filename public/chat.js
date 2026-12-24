/*!
 * Metawox website chat - https://metawox.com
 * Paste the code from Metawox > Links & QR > Website chat into your site:
 * <script src="https://metawox.com/chat.js" data-id="YOUR_CHAT_ID" async></script>
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script || window.__metawoxChat) return;
  window.__metawoxChat = true;

  var chatId = String(script.getAttribute('data-id') || '');
  if (!/^[0-9a-f]{24}$/.test(chatId)) {
    if (window.console) console.warn('[Metawox] data-id is missing. Copy the code again from Metawox.');
    return;
  }
  var base;
  try {
    base = new URL(script.src).origin;
  } catch (e) {
    return;
  }
  var api = base + '/api/webchat/' + chatId;

  // Visitor and chat ids survive page loads on this site.
  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem('metawox-chat-' + key);
      if (value === null) localStorage.removeItem('metawox-chat-' + key);
      else localStorage.setItem('metawox-chat-' + key, value);
    } catch (e) {
      return null;
    }
    return null;
  }
  var visitor = store('visitor');
  if (!visitor || !/^[A-Za-z0-9_-]{8,64}$/.test(visitor)) {
    visitor = 'v' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    store('visitor', visitor);
  }
  var sessionId = store('session');

  function request(path, body) {
    return fetch(api + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit',
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
        return j;
      });
    });
  }

  function textColor(hex) {
    var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? '#111827' : '#ffffff';
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  request('?visitor=' + encodeURIComponent(visitor) + (sessionId ? '&session=' + encodeURIComponent(sessionId) : ''))
    .then(start)
    .catch(function () { /* chat off or not allowed on this site: show nothing */ });

  function start(cfg) {
    if (!cfg || !cfg.enabled) return;
    var color = /^#[0-9a-fA-F]{6}$/.test(cfg.color) ? cfg.color : '#1f9d55';
    var fg = textColor(color);
    var left = cfg.position === 'left';
    var side = left ? 'left' : 'right';
    var status = cfg.session ? cfg.session.status : 'open';
    var detailsGiven = status === 'lead';
    var waLink = null;

    var host = document.createElement('div');
    host.setAttribute('data-metawox-chat', '');
    host.style.cssText = 'position:fixed;bottom:20px;' + side + ':20px;z-index:2147483000;';
    var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

    var css =
      ':host,*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
      'button,input,textarea{font:inherit}' +
      '.launcher{width:58px;height:58px;border-radius:29px;border:0;cursor:pointer;background:' + color + ';color:' + fg + ';' +
      'box-shadow:0 6px 20px rgba(0,0,0,.2);display:flex;align-items:center;justify-content:center;margin-' + side + ':auto}' +
      '.launcher svg{width:28px;height:28px}' +
      'button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #2563eb;outline-offset:2px}' +
      '.panel{display:none;flex-direction:column;width:360px;max-width:calc(100vw - 24px);height:520px;max-height:calc(100vh - 110px);' +
      'background:#fff;color:#111827;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.22);overflow:hidden;margin-bottom:12px}' +
      '.panel.open{display:flex}' +
      '.head{background:' + color + ';color:' + fg + ';padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:8px}' +
      '.head h2{margin:0;font-size:16px;font-weight:600;line-height:1.3}' +
      '.x{border:0;background:transparent;color:inherit;width:32px;height:32px;border-radius:16px;cursor:pointer;font-size:20px;line-height:32px}' +
      '.x:hover{background:rgba(0,0,0,.08)}' +
      '.log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:8px;background:#f8fafc}' +
      '.msg{max-width:84%;padding:9px 12px;border-radius:14px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}' +
      '.ai{align-self:flex-start;background:#fff;border:1px solid #e5e7eb;border-bottom-left-radius:4px}' +
      '.visitor{align-self:flex-end;background:' + color + ';color:' + fg + ';border-bottom-right-radius:4px}' +
      '.typing{align-self:flex-start;color:#6b7280;font-size:13px;padding:4px 2px}' +
      '.card{align-self:stretch;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}' +
      '.card p{margin:0;font-size:14px;line-height:1.4}' +
      '.card label{font-size:12px;color:#4b5563;display:flex;flex-direction:column;gap:4px}' +
      '.card input{height:38px;border:1px solid #d1d5db;border-radius:8px;padding:0 10px;font-size:14px;color:#111827;background:#fff}' +
      '.primary{height:40px;border:0;border-radius:8px;background:' + color + ';color:' + fg + ';font-weight:600;cursor:pointer;font-size:14px}' +
      '.wa{display:flex;align-items:center;justify-content:center;gap:8px;height:40px;border-radius:8px;background:#25d366;color:#05301a;' +
      'font-weight:600;text-decoration:none;font-size:14px}' +
      '.err{color:#b91c1c;font-size:12px;margin:0}' +
      '.form{display:flex;gap:8px;padding:10px;border-top:1px solid #e5e7eb;background:#fff}' +
      '.form textarea{flex:1;resize:none;height:40px;max-height:96px;border:1px solid #d1d5db;border-radius:10px;padding:9px 10px;font-size:14px;color:#111827;line-height:1.3}' +
      '.send{width:40px;height:40px;border:0;border-radius:10px;background:' + color + ';color:' + fg + ';cursor:pointer;display:flex;align-items:center;justify-content:center}' +
      '.send:disabled{opacity:.5;cursor:default}.send svg{width:18px;height:18px}' +
      '.foot{font-size:11px;color:#9ca3af;text-align:center;padding:0 0 8px;background:#fff}' +
      '.foot a{color:inherit}' +
      '@media (max-width:480px){.panel{width:calc(100vw - 24px);height:calc(100vh - 110px)}}';

    var style = el('style');
    style.textContent = css;
    var wrap = el('div');
    var panel = el('div', 'panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', cfg.title);

    var head = el('div', 'head');
    var h = el('h2', '', cfg.title);
    var close = el('button', 'x', '\u00d7');
    close.setAttribute('aria-label', 'Close chat');
    head.appendChild(h);
    head.appendChild(close);

    var log = el('div', 'log');
    log.setAttribute('aria-live', 'polite');

    var form = el('form', 'form');
    var input = el('textarea');
    input.setAttribute('aria-label', 'Your message');
    input.setAttribute('placeholder', 'Type your message');
    input.setAttribute('maxlength', '1000');
    input.setAttribute('rows', '1');
    var send = el('button', 'send');
    send.type = 'submit';
    send.setAttribute('aria-label', 'Send');
    send.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg>';
    form.appendChild(input);
    form.appendChild(send);

    var foot = el('div', 'foot');
    var credit = el('a', '', 'Chat by Metawox');
    credit.href = 'https://metawox.com';
    credit.target = '_blank';
    credit.rel = 'noopener';
    foot.appendChild(credit);

    panel.appendChild(head);
    panel.appendChild(log);
    panel.appendChild(form);
    panel.appendChild(foot);

    var launcher = el('button', 'launcher');
    launcher.setAttribute('aria-label', 'Open chat');
    launcher.setAttribute('aria-expanded', 'false');
    var chatIcon =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/></svg>';
    var closeIcon =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    launcher.innerHTML = chatIcon;

    wrap.appendChild(panel);
    wrap.appendChild(launcher);
    root.appendChild(style);
    root.appendChild(wrap);
    document.body.appendChild(host);

    function scroll() {
      log.scrollTop = log.scrollHeight;
    }
    function add(role, text) {
      var m = el('div', 'msg ' + (role === 'visitor' ? 'visitor' : 'ai'), text);
      log.appendChild(m);
      scroll();
    }

    var history = cfg.session && cfg.session.messages && cfg.session.messages.length ? cfg.session.messages : [{ role: 'ai', text: cfg.greeting }];
    history.forEach(function (m) { add(m.role, m.text); });

    var detailsCard = null;
    function showWhatsApp() {
      if (!waLink) return;
      var card = el('div', 'card');
      card.appendChild(el('p', '', 'Continue the chat with our team on WhatsApp:'));
      var a = el('a', 'wa', 'Open WhatsApp');
      a.href = waLink;
      a.target = '_blank';
      a.rel = 'noopener';
      card.appendChild(a);
      log.appendChild(card);
      scroll();
    }
    function askDetails(intro) {
      if (detailsGiven || detailsCard) return;
      detailsCard = el('form', 'card');
      detailsCard.appendChild(el('p', '', intro));
      var nameLabel = el('label', '', 'Name');
      var nameInput = el('input');
      nameInput.autocomplete = 'name';
      nameInput.maxLength = 120;
      nameLabel.appendChild(nameInput);
      var phoneLabel = el('label', '', 'WhatsApp number');
      var phoneInput = el('input');
      phoneInput.type = 'tel';
      phoneInput.autocomplete = 'tel';
      phoneInput.placeholder = '+91 98765 43210';
      phoneInput.required = true;
      phoneLabel.appendChild(phoneInput);
      var err = el('p', 'err');
      var submit = el('button', 'primary', 'Send my details');
      submit.type = 'submit';
      detailsCard.appendChild(nameLabel);
      detailsCard.appendChild(phoneLabel);
      detailsCard.appendChild(err);
      detailsCard.appendChild(submit);
      if (waLink) {
        var now = el('a', 'wa', 'Or chat on WhatsApp now');
        now.href = waLink;
        now.target = '_blank';
        now.rel = 'noopener';
        detailsCard.appendChild(now);
      }
      detailsCard.addEventListener('submit', function (e) {
        e.preventDefault();
        err.textContent = '';
        submit.disabled = true;
        request('/details', { visitor: visitor, session: sessionId, name: nameInput.value, phone: phoneInput.value, page: location.href })
          .then(function (r) {
            if (r.session) { sessionId = r.session; store('session', sessionId); }
            detailsGiven = true;
            waLink = r.whatsapp || null;
            if (detailsCard && detailsCard.parentNode) detailsCard.parentNode.removeChild(detailsCard);
            detailsCard = null;
            add('ai', 'Thanks' + (nameInput.value.trim() ? ', ' + nameInput.value.trim().split(' ')[0] : '') + '! Our team will reach you on WhatsApp.');
            showWhatsApp();
          })
          .catch(function (e2) {
            err.textContent = e2.message;
            submit.disabled = false;
          });
      });
      log.appendChild(detailsCard);
      scroll();
    }

    if (cfg.ask_details === 'start' && !detailsGiven && !(cfg.session && cfg.session.messages.length > 1)) {
      askDetails('Leave your name and WhatsApp number so we can reach you, then ask away.');
    } else if (status === 'handover' && cfg.ask_details !== 'never') {
      askDetails('Leave your WhatsApp number and our team will reach you there.');
    }

    var busy = false;
    function submitMessage(e) {
      if (e) e.preventDefault();
      var text = input.value.trim();
      if (!text || busy) return;
      busy = true;
      send.disabled = true;
      input.value = '';
      add('visitor', text);
      var typing = el('div', 'typing', 'Typing\u2026');
      log.appendChild(typing);
      scroll();
      request('/message', { visitor: visitor, session: sessionId, text: text, page: location.href })
        .then(function (r) {
          if (r.session) { sessionId = r.session; store('session', sessionId); }
          if (r.reply) add('ai', r.reply);
          if (r.handover) {
            var firstHandover = !waLink;
            if (r.whatsapp) waLink = r.whatsapp;
            if (cfg.ask_details !== 'never' && !detailsGiven) askDetails('Leave your WhatsApp number and our team will reach you there.');
            else if (firstHandover) showWhatsApp();
          }
        })
        .catch(function (e2) {
          add('ai', e2.message);
        })
        .then(function () {
          if (typing.parentNode) typing.parentNode.removeChild(typing);
          busy = false;
          send.disabled = false;
          input.focus();
        });
    }
    form.addEventListener('submit', submitMessage);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) submitMessage(e);
    });

    function setOpen(open) {
      panel.classList.toggle('open', open);
      launcher.setAttribute('aria-expanded', open ? 'true' : 'false');
      launcher.setAttribute('aria-label', open ? 'Close chat' : 'Open chat');
      launcher.innerHTML = open ? closeIcon : chatIcon;
      if (open) {
        scroll();
        setTimeout(function () { input.focus(); }, 50);
      }
    }
    launcher.addEventListener('click', function () { setOpen(!panel.classList.contains('open')); });
    close.addEventListener('click', function () { setOpen(false); launcher.focus(); });
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { setOpen(false); launcher.focus(); }
    });
  }
})();
