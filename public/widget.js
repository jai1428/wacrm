/*!
 * Metawox WhatsApp chat button - https://metawox.com
 * Paste the code from Metawox > Settings > Links, QR & widget into your site.
 * <script src="https://metawox.com/widget.js" data-phone="919800000000" async></script>
 * Options: data-message, data-greeting, data-button, data-color (#rrggbb),
 * data-position (right|left), data-delay (seconds before the greeting shows).
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script || window.__metawoxWidget) return;
  window.__metawoxWidget = true;

  function opt(name, fallback) {
    var v = script.getAttribute('data-' + name);
    return v === null || v === '' ? fallback : v;
  }

  var phone = String(opt('phone', '')).replace(/\D/g, '');
  if (!/^[0-9]{8,15}$/.test(phone)) {
    if (window.console) console.warn('[Metawox] data-phone is missing or not a full number with country code.');
    return;
  }
  var message = opt('message', '');
  var greeting = opt('greeting', '');
  var buttonText = opt('button', '');
  var color = /^#[0-9a-fA-F]{6}$/.test(opt('color', '')) ? opt('color', '') : '#1f9d55';
  var left = opt('position', 'right') === 'left';
  var delay = Math.max(0, Math.min(120, parseInt(opt('delay', '4'), 10) || 0));
  var link = 'https://wa.me/' + phone + (message ? '?text=' + encodeURIComponent(message) : '');
  var DISMISS_KEY = 'metawox-widget-dismissed';

  function textColor(hex) {
    var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? '#111827' : '#ffffff';
  }
  var fg = textColor(color);
  var side = left ? 'left' : 'right';

  var host = document.createElement('div');
  host.setAttribute('data-metawox-widget', '');
  host.style.cssText = 'position:fixed;bottom:20px;' + side + ':20px;z-index:2147483000;';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var css =
    ':host,*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
    '.wrap{display:flex;flex-direction:column;align-items:' + (left ? 'flex-start' : 'flex-end') + ';gap:10px}' +
    '.btn{display:inline-flex;align-items:center;gap:8px;border:0;cursor:pointer;background:' + color + ';color:' + fg + ';' +
    'height:56px;min-width:56px;padding:0 ' + (buttonText ? '20px 0 16px' : '0') + ';justify-content:center;border-radius:28px;' +
    'box-shadow:0 6px 20px rgba(0,0,0,.18);font-size:15px;font-weight:600;transition:transform .15s ease}' +
    '.btn:hover{transform:translateY(-1px)}.btn:focus-visible{outline:3px solid #2563eb;outline-offset:3px}' +
    '.btn svg{width:26px;height:26px;flex:none}' +
    '.bubble{position:relative;max-width:260px;background:#fff;color:#111827;border-radius:14px;padding:12px 34px 12px 14px;' +
    'box-shadow:0 8px 28px rgba(0,0,0,.16);font-size:14px;line-height:1.4;cursor:pointer}' +
    '.close{position:absolute;top:6px;right:6px;width:22px;height:22px;border:0;border-radius:11px;background:transparent;' +
    'color:#6b7280;cursor:pointer;font-size:16px;line-height:22px}.close:hover{background:#f3f4f6}' +
    '@media (prefers-reduced-motion: reduce){.btn{transition:none}}';

  var icon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/>' +
    '<path d="M8.5 10h7M8.5 13.5h4.5"/></svg>';

  var wrap = document.createElement('div');
  wrap.className = 'wrap';

  var style = document.createElement('style');
  style.textContent = css;

  function open() {
    window.open(link, '_blank', 'noopener');
  }

  var bubble = null;
  function dismissed() {
    try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch (e) { return false; }
  }
  function hideBubble() {
    if (bubble && bubble.parentNode) bubble.parentNode.removeChild(bubble);
    bubble = null;
    try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch (e) { /* ignore */ }
  }
  function showBubble() {
    if (!greeting || bubble || dismissed()) return;
    bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.setAttribute('role', 'status');
    bubble.textContent = greeting;
    var x = document.createElement('button');
    x.className = 'close';
    x.type = 'button';
    x.setAttribute('aria-label', 'Close message');
    x.textContent = '\u00d7';
    x.addEventListener('click', function (e) { e.stopPropagation(); hideBubble(); });
    bubble.appendChild(x);
    bubble.addEventListener('click', open);
    wrap.insertBefore(bubble, wrap.firstChild);
  }

  var btn = document.createElement('button');
  btn.className = 'btn';
  btn.type = 'button';
  btn.setAttribute('aria-label', buttonText || 'Chat with us on WhatsApp');
  btn.innerHTML = icon;
  if (buttonText) {
    var span = document.createElement('span');
    span.textContent = buttonText;
    btn.appendChild(span);
  }
  btn.addEventListener('click', open);

  wrap.appendChild(btn);
  root.appendChild(style);
  root.appendChild(wrap);

  function mount() {
    document.body.appendChild(host);
    if (greeting && delay > 0) setTimeout(showBubble, delay * 1000);
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);

  window.MetawoxWidget = { open: open, showGreeting: showBubble };
})();
