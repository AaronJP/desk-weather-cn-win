// 让原有 GJS 核心源码（weather.js / icons.js / astro.js / lang.js / cities_cn.js）在 Tauri WebView 中零改动运行
(function () {
  const invoke = (...args) => window.__TAURI__.core.invoke(...args);

  window.__modules = {};
  let current = null;
  window.__begin = name => { current = name; window.module = { exports: {} }; };
  window.__end = () => { window.__modules[current] = window.module.exports; current = null; };
  window.require = id => {
    const key = id.startsWith("./") ? id : "./" + id;
    const m = window.__modules[key];
    if (!m) throw new Error("module not found: " + id);
    return m;
  };
  window.global = { log: (...a) => console.log("[weather]", ...a) };

  const Soup = {
    Status: { OK: 200 },
    Message: {
      new(method, url) {
        const msg = {
          method, url,
          headers: {},
          get_status() { return this._status; },
        };
        msg.request_headers = { append: (k, v) => { msg.headers[k] = v; } };
        return msg;
      },
    },
    Session: class {
      constructor(opts) { this.opts = opts; }
      abort() {}
      send_and_read_async(message, priority, cancellable, cb) {
        invoke("http_get", { url: message.url, headers: message.headers })
          .then(res => {
            message._status = res.status;
            cb(this, { status: res.status, text: res.text });
          })
          .catch(e => {
            message._status = 0;
            cb(this, { status: 0, error: String(e) });
          });
      }
      send_and_read_finish(result) {
        if (result.status !== 200) {
          throw new Error("HTTP " + result.status + (result.error ? " " + result.error : ""));
        }
        return result.text;
      }
    },
  };

  const GLib = {
    PRIORITY_DEFAULT: 0,
    DateTime: {
      new_now_local: () => ({ get_utc_offset: () => -new Date().getTimezoneOffset() * 60 * 1e6 }),
    },
  };

  window.imports = {
    byteArray: {
      fromGBytes: x => x,
      toString: x => (typeof x === "string" ? x : new TextDecoder().decode(x)),
    },
    gi: { GLib, Soup },
  };

  // Cairo -> Canvas 2D 适配，供 icons.js 的 draw() 使用
  window.cairoContext = function (canvas) {
    const ctx = canvas.getContext("2d");
    return {
      save() { ctx.save(); },
      restore() { ctx.restore(); },
      scale(x, y) { ctx.scale(x, y); },
      translate(x, y) { ctx.translate(x, y); },
      setSourceRGB(r, g, b) {
        ctx.fillStyle = ctx.strokeStyle = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
      },
      setSourceRGBA(r, g, b, a) {
        ctx.fillStyle = ctx.strokeStyle = `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
      },
      setLineWidth(w) { ctx.lineWidth = w; },
      setLineCap(c) { ctx.lineCap = c === 1 ? "round" : c === 0 ? "butt" : "square"; },
      setLineJoin(c) { ctx.lineJoin = c === 1 ? "round" : "miter"; },
      newSubPath() { ctx.beginPath(); },
      arc(x, y, r, s, e) { ctx.moveTo(x + r * Math.cos(s), y + r * Math.sin(s)); ctx.arc(x, y, r, s, e); },
      arcNegative(x, y, r, s, e) { ctx.moveTo(x + r * Math.cos(s), y + r * Math.sin(s)); ctx.arc(x, y, r, s, e, true); },
      rectangle(x, y, w, h) { ctx.rect(x, y, w, h); },
      moveTo(x, y) { ctx.moveTo(x, y); },
      lineTo(x, y) { ctx.lineTo(x, y); },
      curveTo(x1, y1, x2, y2, x, y) { ctx.bezierCurveTo(x1, y1, x2, y2, x, y); },
      closePath() { ctx.closePath(); },
      fill() { ctx.fill(); ctx.beginPath(); },
      stroke() { ctx.stroke(); ctx.beginPath(); },
      $dispose() {},
    };
  };
})();
