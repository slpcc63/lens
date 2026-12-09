// Cruise Control 2.0.0 — page-side observer.
// This is the only part of Cruise Control that runs in the page's own JavaScript world.
// It reads copies of the responses the page already receives and hands the text
// to the extension's private side (filter.js). It makes no requests, never
// rewrites a response, and holds no settings, favorites or names.
(() => {
  'use strict';
  if (window.top !== window.self) return;
  const CHANNEL = 'cc-bridge-v1';
  const MAX_BYTES = 4 * 1024 * 1024;
  // Bound originals now, so later page changes to these globals do not affect Cruise Control.
  const dispatch = EventTarget.prototype.dispatchEvent.bind(document);
  const Custom = CustomEvent;
  // detail is always a string: "<kind>\n<payload text>". Strings cross between
  // the page world and the extension world unchanged.
  const send = (kind, text = '') => { try { dispatch(new Custom(CHANNEL, {detail: kind + '\n' + text})); } catch {} };

  function relevantURL(url) {
    try {
      const parsed = new URL(url, location.href);
      if (!/^(https:|wss:)$/.test(parsed.protocol)) return false;
      if (parsed.hostname !== 'sniffies.com' && !parsed.hostname.endsWith('.sniffies.com')) return false;
      return !/\/(?:auth(?:entication)?|account|password|chat|messages?|conversations?|payments?|billing|verification)(?:\/|$)/i.test(parsed.pathname);
    } catch { return false; }
  }
  function sendText(kind, text) {
    if (typeof text !== 'string') return;
    if (text.length > MAX_BYTES) { send('too-large'); return; }
    send(kind, text);
  }
  async function readResponse(response) {
    if (!/json/i.test(response.headers.get('content-type') || '')) return;
    if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) { send('too-large'); return; }
    const copy = response.clone();
    if (!copy.body?.getReader) return;
    const reader = copy.body.getReader();
    const decoder = new TextDecoder();
    let text = '', size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) { send('too-large'); void reader.cancel().catch(() => {}); return; }
        text += decoder.decode(value, { stream: true });
      }
      sendText('fetch', text + decoder.decode());
    } finally { reader.releaseLock(); }
  }

  // fetch: pass the response through untouched; read a clone of JSON replies only.
  try {
    const originalFetch = window.fetch;
    if (typeof originalFetch === 'function') {
      window.fetch = function (...args) {
        return Reflect.apply(originalFetch, this, args).then(response => {
          if (relevantURL(response.url)) void readResponse(response).catch(() => {});
          return response;
        });
      };
    }
  } catch {}

  // XMLHttpRequest: add one load listener per request; nothing else changes.
  try {
    const originalOpen = XMLHttpRequest.prototype.open;
    const attached = new WeakSet();
    XMLHttpRequest.prototype.open = function (...args) {
      const result = Reflect.apply(originalOpen, this, args);
      if (!attached.has(this)) {
        attached.add(this);
        this.addEventListener('load', () => {
          try {
            if (!relevantURL(this.responseURL)) return;
            if (this.responseType === 'json') sendText('xhr', JSON.stringify(this.response));
            else if (!this.responseType || this.responseType === 'text') sendText('xhr', this.responseText);
          } catch {}
        });
      }
      return result;
    };
  } catch {}

  // WebSocket: listen to messages on Sniffies sockets; the socket itself is unchanged.
  try {
    const OriginalSocket = window.WebSocket;
    if (OriginalSocket) {
      window.WebSocket = new Proxy(OriginalSocket, {
        construct(target, args, newTarget) {
          const socket = Reflect.construct(target, args, newTarget);
          if (relevantURL(String(args[0]))) {
            const lost = () => send('presence-lost');
            socket.addEventListener('close', lost);
            socket.addEventListener('error', lost);
            socket.addEventListener('message', event => {
              try {
                if (typeof event.data === 'string') sendText('socket', event.data);
                else if (event.data instanceof Blob && event.data.size <= MAX_BYTES) void event.data.text().then(text => sendText('socket', text)).catch(() => {});
                else if (event.data instanceof ArrayBuffer && event.data.byteLength <= MAX_BYTES) sendText('socket', new TextDecoder().decode(event.data));
                else send('too-large');
              } catch {}
            });
          }
          return socket;
        }
      });
    }
  } catch {}
})();
