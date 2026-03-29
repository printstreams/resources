// <script src="../fetchPolyfills.js"></script> at the top of head

(function () {
  'use strict';

  const _nativeFetch = window.fetch.bind(window);

  async function fetchAllParts(url, init) {
    const parts = [];
    let i = 1;
    let fmt = null; // 'padded' | 'raw'

    // Strip body/method from init for part GETs
    var partInit = {};
    if (init) {
      if (init.headers) partInit.headers = init.headers;
      if (init.credentials) partInit.credentials = init.credentials;
      if (init.mode) partInit.mode = init.mode;
      if (init.cache) partInit.cache = init.cache;
      if (init.redirect) partInit.redirect = init.redirect;
      if (init.referrer) partInit.referrer = init.referrer;
      if (init.referrerPolicy) partInit.referrerPolicy = init.referrerPolicy;
      if (init.integrity) partInit.integrity = init.integrity;
      if (init.signal) partInit.signal = init.signal;
    }

    while (true) {
      let res;
      const pad = url + '.part' + String(i).padStart(2, '0');
      const raw = url + '.part' + i;

      if (fmt === null) {
        res = await _nativeFetch(pad, partInit);
        if (res.status === 404 || res.status === 403) {
          res = await _nativeFetch(raw, partInit);
          if (res.status === 404 || res.status === 403) break;
          fmt = 'raw';
        } else {
          fmt = 'padded';
        }
      } else {
        res = await _nativeFetch(fmt === 'padded' ? pad : raw, partInit);
        if (res.status === 404 || res.status === 403) break;
      }

      if (!res.ok) break;
      parts.push(await res.arrayBuffer());
      i++;
    }

    return parts.length > 0 ? parts : null;
  }

  function combineBuffers(parts) {
    const total = parts.reduce(function (n, b) { return n + b.byteLength; }, 0);
    const out = new Uint8Array(total);
    let off = 0;
    parts.forEach(function (b) { out.set(new Uint8Array(b), off); off += b.byteLength; });
    return out.buffer;
  }

  function guessContentType(url) {
    var m = url.match(/\.([a-zA-Z0-9]+)(?:\?|#|$)/);
    if (!m) return 'application/octet-stream';
    var ext = m[1].toLowerCase();
    var map = {
      'js': 'application/javascript',
      'mjs': 'application/javascript',
      'json': 'application/json',
      'wasm': 'application/wasm',
      'html': 'text/html',
      'htm': 'text/html',
      'css': 'text/css',
      'xml': 'application/xml',
      'svg': 'image/svg+xml',
      'png': 'image/png',
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'gif': 'image/gif',
      'webp': 'image/webp',
      'mp3': 'audio/mpeg',
      'ogg': 'audio/ogg',
      'wav': 'audio/wav',
      'mp4': 'video/mp4',
      'webm': 'video/webm',
      'woff': 'font/woff',
      'woff2': 'font/woff2',
      'ttf': 'font/ttf',
      'otf': 'font/otf',
      'zip': 'application/zip',
      'pdf': 'application/pdf',
      'txt': 'text/plain',
      'data': 'application/octet-stream',
      'bin': 'application/octet-stream',
      'unityweb': 'application/octet-stream'
    };
    return map[ext] || 'application/octet-stream';
  }

  window.fetch = function (input, init) {
    var url;
    var effectiveInit = init;

    if (input instanceof Request) {
      url = input.url;
      if (!effectiveInit) {
        effectiveInit = {
          method: input.method,
          headers: input.headers,
          mode: input.mode,
          credentials: input.credentials,
          cache: input.cache,
          redirect: input.redirect,
          referrer: input.referrer,
          referrerPolicy: input.referrerPolicy,
          integrity: input.integrity,
          signal: input.signal
        };
        if (input.method !== 'GET' && input.method !== 'HEAD' && input.body) {
          effectiveInit.body = input.body;
        }
      }
    } else {
      url = String(input);
    }

    return _nativeFetch(input, init).then(async function (res) {
      if (res.status !== 404 && res.status !== 403) return res;

      var parts = await fetchAllParts(url, effectiveInit);
      if (!parts) return res;

      return new Response(combineBuffers(parts), {
        status: 200, statusText: 'OK',
        headers: { 'Content-Type': guessContentType(url) }
      });
    }, async function () {
      var parts = await fetchAllParts(url, effectiveInit);
      if (!parts) throw new TypeError('Failed to fetch: ' + url);

      return new Response(combineBuffers(parts), {
        status: 200, statusText: 'OK',
        headers: { 'Content-Type': guessContentType(url) }
      });
    });
  };

  var NativeXHR = window.XMLHttpRequest;
  var EVENT_NAMES = ['readystatechange', 'load', 'loadend', 'loadstart', 'progress', 'abort', 'error', 'timeout'];

  function WrappedXHR() {
    this._real = new NativeXHR();
    this._method = 'GET';
    this._url = '';
    this._async = true;
    this._user = undefined;
    this._password = undefined;
    this._headers = [];
    this._body = undefined;
    this._retried = false;
    this._suppress = false;
    this._savedResponseType = '';
    this._userListeners = {};
    this._userOnHandlers = {};
    EVENT_NAMES.forEach(function (n) { this._userListeners[n] = []; }, this);
    this._bindReal();
  }

  WrappedXHR.prototype._bindReal = function () {
    var self = this;
    var real = this._real;
    EVENT_NAMES.forEach(function (evName) {
      real.addEventListener(evName, function (e) {
        if (evName === 'readystatechange' && real.readyState === 4 && (real.status === 404 || real.status === 403) && !self._retried) {
          self._retried = true;
          self._suppress = true;

          fetchAllParts(self._url, {}).then(function (parts) {
            if (!parts) {
              self._suppress = false;
              self._fire('readystatechange', e);
              self._fire('load', e);
              self._fire('loadend', e);
              return;
            }
            var blob = new Blob(parts.map(function (b) { return new Uint8Array(b); }),
              { type: guessContentType(self._url) });
            var blobUrl = URL.createObjectURL(blob);
            self._suppress = false;
            real.open(self._method, blobUrl, self._async, self._user, self._password);
            if (self._savedResponseType) {
              real.responseType = self._savedResponseType;
            }
            self._headers.forEach(function (h) { real.setRequestHeader(h[0], h[1]); });
            real.send(self._body);
          });
          return;
        }

        if (self._suppress) return;

        self._fire(evName, e);
      });
    });
  };

  WrappedXHR.prototype._fire = function (evName, e) {
    var h = this._userOnHandlers[evName];
    if (typeof h === 'function') h.call(this, e);
    var listeners = this._userListeners[evName];
    if (listeners) {
      listeners.slice().forEach(function (entry) { entry.fn.call(this, e); }, this);
    }
  };

  WrappedXHR.prototype.open = function (method, url, async, user, password) {
    this._method = method;
    this._url = url;
    this._async = (async !== false);
    this._user = user;
    this._password = password;
    this._retried = false;
    this._suppress = false;
    this._headers = [];
    this._savedResponseType = '';
    this._real.open(method, url, this._async, user, password);
  };

  WrappedXHR.prototype.send = function (body) {
    this._body = body;
    this._real.send(body);
  };

  WrappedXHR.prototype.setRequestHeader = function (name, value) {
    this._headers.push([name, value]);
    this._real.setRequestHeader(name, value);
  };

  WrappedXHR.prototype.abort = function () { this._real.abort(); };
  WrappedXHR.prototype.getResponseHeader = function (n) { return this._real.getResponseHeader(n); };
  WrappedXHR.prototype.getAllResponseHeaders = function () { return this._real.getAllResponseHeaders(); };
  WrappedXHR.prototype.overrideMimeType = function (m) { this._real.overrideMimeType(m); };

  WrappedXHR.prototype.addEventListener = function (type, fn, options) {
    if (!this._userListeners[type]) this._userListeners[type] = [];
    this._userListeners[type].push({ fn: fn, once: !!(options && options.once) });
  };
  WrappedXHR.prototype.removeEventListener = function (type, fn) {
    if (this._userListeners[type])
      this._userListeners[type] = this._userListeners[type].filter(function (entry) { return entry.fn !== fn; });
  };
  WrappedXHR.prototype.dispatchEvent = function (e) { return this._real.dispatchEvent(e); };

  ['readyState', 'response', 'responseText', 'responseURL', 'responseXML',
   'status', 'statusText', 'timeout', 'upload', 'withCredentials'].forEach(function (prop) {
    Object.defineProperty(WrappedXHR.prototype, prop, {
      get: function () { return this._real[prop]; },
      set: function (v) { this._real[prop] = v; },
      configurable: true
    });
  });

  Object.defineProperty(WrappedXHR.prototype, 'responseType', {
    get: function () { return this._real.responseType; },
    set: function (v) {
      this._savedResponseType = v;
      this._real.responseType = v;
    },
    configurable: true
  });

  EVENT_NAMES.forEach(function (evName) {
    Object.defineProperty(WrappedXHR.prototype, 'on' + evName, {
      get: function () { return this._userOnHandlers[evName] || null; },
      set: function (fn) { this._userOnHandlers[evName] = fn || null; },
      configurable: true
    });
  });

  WrappedXHR.UNSENT = 0; WrappedXHR.OPENED = 1; WrappedXHR.HEADERS_RECEIVED = 2;
  WrappedXHR.LOADING = 3; WrappedXHR.DONE = 4;

  window.XMLHttpRequest = WrappedXHR;

  WrappedXHR.prototype._fire = function (evName, e) {
    var h = this._userOnHandlers[evName];
    if (typeof h === 'function') h.call(this, e);
    var listeners = this._userListeners[evName];
    if (listeners) {
      var snapshot = listeners.slice();
      for (var i = 0; i < snapshot.length; i++) {
        var entry = snapshot[i];
        if (entry.once) {
          this._userListeners[evName] = this._userListeners[evName].filter(function (x) { return x !== entry; });
        }
        entry.fn.call(this, e);
      }
    }
  };
})();
