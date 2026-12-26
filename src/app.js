// Windows 桌面天气挂件：复用 Linux 版 weather.js / astro.js / icons.js / lang.js / cities_cn.js
const Weather = require("./weather");
const Icons = require("./icons");
const Astro = require("./astro");
const Lang = require("./lang");
const invoke = window.__TAURI__.core.invoke;
const getCurrentWindow = window.__TAURI__.window.getCurrentWindow;
const { LogicalSize, PhysicalPosition } = window.__TAURI__.dpi;

const WIDTH = 320, PADDING = 14, GRID = 10, ZOOM = 2;
// 卡片四周等宽透明留白，窗口尺寸 = 卡片尺寸 + 2*EDGE，保证四角圆角不被 WebView2 裁切
const EDGE = 16;
const DAYS = [5, 7], HOURS = 24, SLOT = 3, FACTS = 250, DETAIL_WIDE = 1.25;
const REFRESH = 15, RELOCATE = 180, STALE = 120;
const INK = "#efefef", INK_2 = "#9c9c9c", LINE = "#383838";
const ALERT = "#fbb315", HEAT = "#e0703a", RAIN = "#338ced";

const APP = { name: "DeskWeatherCN", version: "1.2.1", author: "AaronJP" };
const DEFAULTS = {
  city: "",
  source: "china",
  auto: true,
  scale: 1.0,
  opacity: 0.62,
  language: "s",
  autostart: false,
  configVersion: 2,
};
const SOURCES = {
  "中国天气网（默认）": "china",
  "Open-Meteo（数据最全）": "open-meteo",
  "MSN 天气": "msn",
};

const degrees = n => (n === null || n === undefined ? "—" : `${Math.round(n)}°`);
const percent = n => (n === null || n === undefined ? "—" : `${Math.round(n)}%`);
const windLevel = speed => {
  const limits = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
  const level = limits.findIndex(limit => speed < limit);
  return level < 0 ? 12 : level;
};
const uvLevel = uv => (uv < 3 ? "低" : uv < 6 ? "中" : uv < 8 ? "高" : uv < 11 ? "很高" : "极高");
const windFrom = degree => ["北", "东北", "东", "东南", "南", "西南", "西", "西北"][Math.round(degree / 45) % 8] + "风";
const duration = sec => {
  const m = Math.round(sec / 60);
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
};
const average = values => {
  const known = values.filter(v => v !== null && v !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};
function lunarDate(date) {
  try {
    const parts = new Intl.DateTimeFormat(Lang.lunarLocale(), { timeZone: "UTC", month: "long", day: "numeric" })
      .formatToParts(new Date(date + "T12:00:00Z"));
    const part = t => (parts.find(p => p.type === t) || {}).value || "";
    const month = part("month").replace("冬月", "十一月").replace("腊月", "十二月").replace("臘月", "十二月");
    const day = Number(part("day"));
    const digits = "一二三四五六七八九十";
    if (!month || !day) return "—";
    const name = day <= 10 ? "初" + digits[day - 1]
      : day < 20 ? "十" + digits[day - 11]
      : day === 20 ? "二十" : day < 30 ? "廿" + digits[day - 21] : "三十";
    return month + name;
  } catch (e) { return "—"; }
}
const tr = text => Lang.convert(text);
const esc = s => String(s === null || s === undefined ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function iconHtml(size, kind, night, cls = "ic") {
  const dpr = window.devicePixelRatio || 1;
  return `<canvas class="${cls}" data-kind="${kind}" data-night="${night ? 1 : 0}" data-size="${size}" ` +
    `style="width:${size}px;height:${size}px" width="${Math.round(size * dpr)}" height="${Math.round(size * dpr)}"></canvas>`;
}
function paintIcons(root) {
  root.querySelectorAll("canvas.ic").forEach(c => {
    const size = Number(c.dataset.size), dpr = window.devicePixelRatio || 1;
    const ctx = c.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    Icons.draw(window.cairoContext(c), size, c.dataset.kind, c.dataset.night === "1");
  });
}
function moonHtml(size, phase, south) {
  const dpr = window.devicePixelRatio || 1;
  return `<canvas class="moon" data-phase="${phase ? phase.angle : ""}" data-lit="${phase ? phase.lit : ""}" ` +
    `data-south="${south ? 1 : 0}" style="width:${size}px;height:${size}px" ` +
    `width="${Math.round(size * dpr)}" height="${Math.round(size * dpr)}"></canvas>`;
}
function paintMoons(root) {
  root.querySelectorAll("canvas.moon").forEach(c => {
    const dpr = window.devicePixelRatio || 1, ctx = c.getContext("2d");
    const size = Number(c.style.width.replace("px", ""));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = size / 2 - 0.5, phase = c.dataset.phase === "" ? null : { angle: Number(c.dataset.phase), lit: Number(c.dataset.lit) };
    ctx.translate(size / 2, size / 2);
    ctx.fillStyle = "#45474f";
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 2 * Math.PI); ctx.fill();
    if (phase) {
      const waning = phase.angle > 180;
      if (waning !== (c.dataset.south === "1")) ctx.scale(-1, 1);
      const turn = (waning ? 360 - phase.angle : phase.angle) * Math.PI / 180;
      ctx.fillStyle = "#ededdf";
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      ctx.scale(Math.cos(turn) || 1e-6, 1);
      ctx.arc(0, 0, r, Math.PI / 2, -Math.PI / 2, true);
      ctx.closePath();
      ctx.fill();
    }
  });
}

const card = document.getElementById("card");
const settingsEl = document.getElementById("settings");
const win = getCurrentWindow();
let config = { ...DEFAULTS };
const client = new Weather.Client();
let place = null, data = null, dataAt = 0, problem = null, notice = null, loadSeq = 0;
let expanded = false, selectedDay = null, expandedZoom = ZOOM;
let typing = 0, saveTimer = 0, statusTimer = 0;
let lastBounds = { x: 0, y: 0, w: 290, h: 220 };

function px(n) { return Math.round(n * config.scale * (expanded ? expandedZoom : 1)); }
function localTime() {
  const offset = data ? data.offset * 1000 : -new Date().getTimezoneOffset() * 60000;
  return new Date(Date.now() + offset).toISOString().slice(0, 16);
}
function dayName(date) {
  const today = localTime().slice(0, 10);
  if (date === today) return "今天";
  const d = new Date(date + "T12:00:00Z");
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getUTCDay()];
}
function days() { return data ? data.days : []; }
function hours() {
  if (!data) return [];
  if (!selectedDay) {
    const start = data.now.time.slice(0, 13);
    const at = data.hours.findIndex(h => h.time >= start);
    return data.hours.slice(at < 0 ? 0 : at, (at < 0 ? 0 : at) + HOURS);
  }
  return data.hours.filter(h => h.time.startsWith(selectedDay)).slice(0, HOURS);
}
function status() {
  if (!data) return [problem || "读取中…", !!problem];
  if (notice) return [notice, true];
  const time = data.now.time.slice(11);
  const localOffset = -new Date().getTimezoneOffset() * 60;
  const isAway = data.offset !== localOffset;
  if (Date.now() - dataAt >= STALE * 60000) return [`⚠ ${time} 之后没有更新`, true];
  const source = place && place.detected ? "自动定位 · " : place ? "坐标定位 · " : "";
  return [source + (isAway ? `当地 ${time}` : `${time} 更新`), false];
}

async function loadConfig() {
  try {
    const raw = await invoke("load_config");
    const saved = JSON.parse(raw || "{}");
    const migrated = saved.configVersion !== 2;
    config = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS)) {
      if (saved[key] !== undefined && saved[key] !== null) config[key] = saved[key];
    }
    // 旧版配置可能含预置坐标，升级到 v2 时清空并切回网络自动定位，保护位置隐私
    if (migrated) {
      config.city = "";
      config.auto = true;
      saveConfig();
    }
    if (!SOURCES[Object.keys(SOURCES).find(k => SOURCES[k] === config.source)])
      config.source = "china";
  } catch (e) { config = { ...DEFAULTS }; }
  Lang.set(config.language);
  invoke("get_autostart").then(v => { config.autostart = !!v; }).catch(() => {});
}
function saveConfig() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => invoke("save_config", { content: JSON.stringify(config, null, 2) }).catch(() => {}), 300);
}
async function saveBounds() {
  try {
    const b = await win.outerPosition();
    // 只保存小卡片尺寸与当前位置，避免展开页 / 设置页的尺寸被写回 window.json
    lastBounds.x = b.x;
    lastBounds.y = b.y;
    await invoke("save_bounds", { ...lastBounds });
  } catch (e) {}
}

// 只做格式与范围校验：逆地理编码或天气接口失败不视为「坐标无效」，避免偷偷切去 IP 定位
function parseCoords(text) {
  const m = (text || "").trim().match(/^(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const [latitude, longitude] = m.slice(1).map(Number);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}
async function locate() {
  // 有效坐标永远优先，与 auto 开关状态无关
  const coords = parseCoords(config.city);
  if (coords) {
    try {
      place = await client.locate(config.city);
    } catch (e) {
      // 逆地理编码异常时仍保持坐标模式，显示坐标原文
      place = { name: config.city.trim(), ...coords };
    }
    if (!place) { problem = "坐标解析失败，请检查格式"; return null; }
    return place;
  }
  // 无有效坐标时，auto 决定是否允许用网络 IP 定位兜底
  if (!config.auto) {
    place = null;
    problem = "请填写坐标，或开启网络位置自动定位";
    return null;
  }
  try {
    place = await client.detect();
    if (!place) { problem = "定位不到，请手动填写坐标"; return null; }
    return place;
  } catch (e) { problem = "自动定位失败：" + e.message; return null; }
}

async function load() {
  const seq = ++loadSeq;
  problem = null;
  notice = null;
  const p = await locate();
  if (seq !== loadSeq) return;
  if (p) {
    try {
      let d;
      try {
        d = await client.forecast(p, config.source);
      } catch (e) {
        // 中国天气网偶尔被 CDN 拦截时，自动降级到 Open-Meteo，保证卡片仍有天气
        if (config.source !== "china") throw e;
        notice = "中国天气网暂不可用 · 已用 Open-Meteo";
        d = await client.forecast(p, "open-meteo");
      }
      if (seq !== loadSeq) return;
      data = d;
      dataAt = Date.now();
    } catch (e) {
      if (seq !== loadSeq) return;
      problem = "无法取得天气：" + e.message;
    }
  }
  render();
}

function render() {
  clearTimeout(statusTimer);
  if (settingsEl.classList.contains("hidden")) {
    if (expanded) renderDetail(); else renderSmall();
    statusTimer = setTimeout(render, 60000);
  }
}

// ---- 小卡片 ----
function renderSmall() {
  const padding = px(PADDING);
  const inner = Math.ceil((px(WIDTH) + 2 * padding) / GRID) * GRID - 2 * padding;
  card.style.padding = `${padding}px`;
  card.style.margin = `${EDGE}px`;
  card.style.background = `rgba(25, 25, 25, ${config.opacity})`;
  card.style.borderRadius = `${px(12)}px`;
  card.style.width = `${inner + 2 * padding}px`;

  const [st, alert] = status();
  const name = place ? place.name : config.city.trim() || "天气";
  const now = data && data.now, [today] = days(), [kind, text] = now ? Weather.describe(now.code) : ["cloudy", "—"];
  let html = `<div class="title-row" style="height:${px(14 * 1.6)}px">` +
    `<span class="title-name" style="font-size:${px(14)}px">${esc(tr(name))}</span>` +
    `<span class="status ${alert ? "alert" : ""}" style="font-size:${px(11)}px">${esc(tr(st))}</span></div>`;

  html += `<div class="summary" style="margin-top:${px(8)}px;height:${px(Math.max(62, 40 * 1.4))}px">` +
    `<div class="summary-icon" style="opacity:${now ? 1 : 0.25}">${iconHtml(px(62), kind, !!now && now.night)}</div>` +
    `<span class="summary-temp" style="font-size:${px(40)}px;margin-left:${px(10)}px">${now ? degrees(now.temp) : "—"}</span>` +
    `<div class="summary-col" style="margin-left:${px(14)}px">` +
    `<div class="line bold" style="font-size:${px(14)}px">${esc(tr(text))}</div>` +
    `<div class="line muted" style="font-size:${px(12)}px">${today ? `${degrees(today.low)} – ${degrees(today.high)}` : " "}</div>` +
    `<div class="line muted" style="font-size:${px(12)}px">${today ? tr(`降雨 ${percent(today.rain)}`) : " "}</div>` +
    `</div></div>`;

  const count = DAYS[0], colW = Math.floor(inner / count);
  html += `<div class="day-strip" style="margin-top:${px(8)}px">`;
  for (let i = 0; i < count; i++) {
    const d = days()[i];
    const [k] = d ? Weather.describe(d.code) : ["cloudy", "—"];
    html += `<div class="day-col" style="width:${colW}px">` +
      `<div class="name ${i ? "" : "first"}" style="font-size:${px(12)}px">${d ? esc(tr(dayName(d.date))) : " "}</div>` +
      `<div class="icon" style="opacity:${d ? 1 : 0.25}">${iconHtml(px(30), k, false)}</div>` +
      `<div class="temp" style="font-size:${px(12)}px">${d ? `${degrees(d.low)} ${degrees(d.high)}` : " "}</div>` +
      `<div class="rain" style="font-size:${px(11)}px;height:${px(11 * 1.5)}px">` +
      (d ? iconHtml(px(11), "drop", false) : "") +
      `<span>${d ? percent(d.rain) : " "}</span></div></div>`;
  }
  html += "</div>";
  card.innerHTML = html;
  paintIcons(card);
  const cw = Math.ceil((inner + 2 * padding) / GRID) * GRID;
  const ch = card.offsetHeight;
  return resizeTo(cw, ch).then(() => {
    lastBounds.w = cw + 2 * EDGE;
    lastBounds.h = ch + 2 * EDGE;
    saveBounds();
  });
}

// ---- 展开页 ----
function renderDetail() {
  const zoom = expandedZoom;
  const smallW = Math.ceil((px(WIDTH) / expandedZoom + 2 * px(PADDING) / expandedZoom) / GRID) * GRID;
  const width = Math.round(smallW * DETAIL_WIDE * expandedZoom);
  const padding = px(PADDING * ZOOM);
  const inner = width - 2 * padding;
  card.style.padding = `${padding}px`;
  card.style.margin = `${EDGE}px`;
  card.style.background = "rgb(25, 25, 25)";
  card.style.borderRadius = `${px(12 * ZOOM)}px`;
  card.style.width = `${width}px`;

  const [st, alert] = status();
  const name = place ? place.name : config.city.trim() || "天气";
  const now = data && data.now, [today] = days(), [kind, text] = now ? Weather.describe(now.code) : ["cloudy", "—"];
  let html = `<div class="title-row" style="height:${px(18 * 1.5)}px">` +
    `<span class="title-name" style="font-size:${px(17)}px">${esc(tr(name))}</span>` +
    `<span class="status ${alert ? "alert" : ""}" style="font-size:${px(11)}px">${esc(tr(st))}</span></div>`;

  // 顶部主信息：图标 + 温度 + 天气概述，缩小字号避免挤占宽度
  html += `<div class="summary" style="margin-top:${px(4)}px;height:${px(64)}px">` +
    `<div class="summary-icon" style="opacity:${now ? 1 : 0.25}">${iconHtml(px(64), kind, !!now && now.night)}</div>` +
    `<span class="summary-temp" style="font-size:${px(44)}px;margin-left:${px(8)}px">${now ? degrees(now.temp) : "—"}</span>` +
    `<div class="summary-col" style="margin-left:${px(14)}px;min-width:0">` +
    `<div class="line bold" style="font-size:${px(15)}px">${esc(tr(text))}</div>` +
    `<div class="line muted" style="font-size:${px(12)}px">${today ? `${degrees(today.low)} – ${degrees(today.high)}` : " "}</div>` +
    `<div class="line muted" style="font-size:${px(12)}px">${today ? tr(`降雨 ${percent(today.rain)}`) : " "}</div>` +
    `</div></div>`;

  // 体感/湿度/风 与 日出/日落/紫外线 拆成第二行两列，避免并排超宽被右侧裁切
  if (now) {
    html += `<div class="detail-metrics" style="margin-top:${px(6)}px;gap:${px(12)}px">` +
      `<div class="summary-col" style="flex:1;min-width:0">` +
      `<div class="line muted" style="font-size:${px(11)}px">${esc(tr(`体感 ${degrees(now.feels)}`))}</div>` +
      `<div class="line muted" style="font-size:${px(11)}px">${esc(tr(`湿度 ${percent(now.humidity)}`))}</div>` +
      `<div class="line muted" style="font-size:${px(11)}px">${now.wind !== null && now.wind !== undefined ? esc(tr(`风 ${windLevel(now.wind)} 级 · ${Math.round(now.wind)} km/h`)) : " "}</div>` +
      `</div><div class="summary-col" style="flex:1;min-width:0">` +
      `<div class="line muted" style="font-size:${px(11)}px">${today && today.sunrise ? tr(`日出 ${today.sunrise}`) : " "}</div>` +
      `<div class="line muted" style="font-size:${px(11)}px">${today && today.sunset ? tr(`日落 ${today.sunset}`) : " "}</div>` +
      `<div class="line muted" style="font-size:${px(11)}px">${today && today.uv !== null ? tr(`紫外线 ${Math.round(today.uv)} · ${uvLevel(today.uv)}`) : " "}</div>` +
      `</div></div>`;
  }

  html += `<div class="plot-head" style="margin-top:${px(4)}px;height:${px(18)}px">` +
    `<span class="plot-title" style="font-size:${px(12)}px">${esc(tr(selectedDay ? `${dayName(selectedDay)} ${Number(selectedDay.slice(5, 7))}/${Number(selectedDay.slice(8))}` : "接下来 24 小时"))}</span>` +
    `<div class="legend">` +
    `<span class="dot-label" style="font-size:${px(10)}px"><i class="dot" style="background:${HEAT}"></i>${esc(tr("温度"))}</span>` +
    `<span class="dot-label" style="font-size:${px(10)}px"><i class="dot" style="background:${RAIN}"></i>${esc(tr("降雨机率"))}</span>` +
    `</div></div>`;
  const plotH = Math.max(px(84), px(18) + px(16) + px(22) + px(16));
  html += `<div class="plot" id="plot" style="margin-top:${px(4)}px;height:${plotH}px"><canvas id="plotCanvas"></canvas></div>`;

  const count = DAYS[1], colW = Math.floor(inner / count);
  html += `<div class="day-strip" style="margin-top:${px(6)}px">`;
  for (let i = 0; i < count; i++) {
    const d = days()[i], [k] = d ? Weather.describe(d.code) : ["cloudy", "—"];
    const active = d && d.date === selectedDay ? "active" : "";
    html += `<div class="day-col clickable ${active}" data-date="${d ? d.date : ""}" style="width:${colW}px;padding:${px(4)}px 0">` +
      `<div class="name ${i ? "" : "first"}" style="font-size:${px(12)}px">${d ? esc(tr(dayName(d.date))) : " "}</div>` +
      `<div class="icon" style="opacity:${d ? 1 : 0.25}">${iconHtml(px(30), k, false)}</div>` +
      `<div class="temp" style="font-size:${px(12)}px">${d ? `${degrees(d.low)} ${degrees(d.high)}` : " "}</div>` +
      `<div class="rain" style="font-size:${px(11)}px;height:${px(11 * 1.5)}px">` +
      (d ? iconHtml(px(11), "drop", false) : "") +
      `<span>${d ? percent(d.rain) : " "}</span></div></div>`;
  }
  html += "</div>";

  html += `<div class="facts-line" style="margin-top:${px(6)}px"></div>`;
  const date = selectedDay || localTime().slice(0, 10), isNow = !selectedDay;
  html += `<div class="facts-title" style="margin-top:${px(4)}px;font-size:${px(12)}px">${esc(tr(`${dayName(date)} ${Number(date.slice(5, 7))}/${Number(date.slice(8))}` + (isNow ? " · 现在" : "")))}</div>`;
  const facts = computeFacts(date, isNow);
  const rows = [
    ["sunrise", "sunset", "daylight", "sunshine"],
    ["moonrise", "moonset", "phase", "age"],
    ["sign", "moonSign", "lunar", "term"],
    ["direction", "gust", "rainfall", "pressure"],
    ["dew", "cloud", "visibility", "uv"],
  ];
  const labels = {
    sunrise: "日出", sunset: "日落", daylight: "白天长度", sunshine: "日照",
    moonrise: "月出", moonset: "月没", phase: "月相", age: "月龄",
    sign: "太阳星座", moonSign: "月亮星座", lunar: "农历", term: "下一个节气",
    direction: "风向", gust: "阵风", rainfall: "雨量", pressure: "气压",
    dew: "露点", cloud: "云量", visibility: "能见度", uv: "紫外线",
  };
  // 4 列非等宽网格：第 3 列（白天长度/月相/农历等）内容较长，给它更多宽度，
  // 第 4 列再额外留出间距，避免「亏凸月 93%」与「17.3 天」贴在一起
  for (const row of rows) {
    html += `<div class="fact-row" style="margin-top:${px(2)}px;column-gap:${px(8)}px">`;
    row.forEach((key, i) => {
      const pad = i === 3 ? `padding-left:${px(8)}px` : "";
      html += `<div class="fact-tile" style="${pad}">` +
        `<span class="fact-name" style="font-size:${px(10)}px">${esc(tr(labels[key]))}</span>` +
        `<span class="fact-value" style="font-size:${px(12)}px;height:${px(16)}px">` +
        (key === "phase" ? moonHtml(px(14), facts._moonPhase, facts._south) : "") +
        `${esc(tr(facts[key]))}</span></div>`;
    });
    html += "</div>";
  }

  card.innerHTML = html;
  paintIcons(card);
  paintMoons(card);
  drawPlot(inner, plotH);
  card.querySelectorAll(".day-col.clickable").forEach(el => {
    el.addEventListener("click", e => {
      e.stopPropagation();
      const d = el.dataset.date;
      if (!d) return;
      selectedDay = selectedDay === d ? null : d;
      renderDetail();
    });
  });
  // 展开页不覆盖 lastBounds / window.json，收起时才能回到原来的小卡片尺寸
  return resizeTo(width, card.offsetHeight);
}

function computeFacts(date, isNow) {
  const set = (o, k, v) => { o[k] = v === null || v === undefined ? "—" : String(v); };
  const out = {};
  if (!data || !place) {
    for (const k of ["sunrise", "sunset", "daylight", "sunshine", "moonrise", "moonset", "phase", "age",
      "sign", "moonSign", "lunar", "term", "direction", "gust", "rainfall", "pressure", "dew", "cloud", "visibility", "uv"])
      set(out, k, null);
    return out;
  }
  const offset = data.offset * 1000, start = Date.parse(date + "T00:00:00Z") - offset;
  const at = isNow ? Date.now() : start + Astro.DAY / 2;
  const clock = ms => (ms === null ? "这天没有" : new Date(ms + offset + 30000).toISOString().slice(11, 16));
  const { latitude, longitude } = place;
  const day = data.days.find(d => d.date === date);
  set(out, "sunrise", day && day.sunrise);
  set(out, "sunset", day && day.sunset);
  set(out, "daylight", day && day.daylight !== null ? duration(day.daylight) : null);
  set(out, "sunshine", day && day.sunshine !== null ? `${(day.sunshine / 3600).toFixed(1)} 小时` : null);
  const moon = Astro.riseSet(Astro.moon, start, latitude, longitude);
  set(out, "moonrise", clock(moon.rise));
  set(out, "moonset", clock(moon.set));
  const phase = Astro.moonPhase(at);
  out._moonPhase = phase;
  out._south = latitude < 0;
  set(out, "phase", `${phase.name} ${Math.round(phase.lit * 100)}%`);
  set(out, "age", `${phase.age.toFixed(1)} 天`);
  set(out, "sign", Astro.sunSign(at));
  set(out, "moonSign", Astro.moonSign(at));
  set(out, "lunar", lunarDate(date));
  const term = Astro.nextTerm(start);
  if (term) {
    const when = new Date(Date.parse(date + "T00:00:00Z") + term.days * Astro.DAY);
    set(out, "term", term.days ? `${term.name} ${when.getUTCMonth() + 1}/${when.getUTCDate()}` : `${term.name}（当天）`);
  } else set(out, "term", null);
  const hs = data.hours.filter(h => h.time.startsWith(date));
  const hour = isNow && data.hours.find(h => h.time === localTime().slice(0, 13) + ":00");
  const pick = (k, combine) => (hour ? hour[k] : hs.length ? combine(hs.map(h => h[k])) : null);
  const direction = hour ? hour.direction : day && day.direction;
  const gust = hour ? hour.gust : day && day.gust;
  set(out, "direction", direction !== null && direction !== undefined ? windFrom(direction) : null);
  set(out, "gust", gust !== null && gust !== undefined ? `${Math.round(gust)} km/h` : null);
  set(out, "rainfall", day && day.rainfall !== null ? `${day.rainfall.toFixed(1)} mm` : null);
  const pressure = pick("pressure", average), dew = pick("dew", average), cloud = pick("cloud", average);
  const visibility = pick("visibility", vals => Math.min(...vals.filter(v => v !== null)));
  set(out, "pressure", pressure !== null ? `${Math.round(pressure)} hPa` : null);
  set(out, "dew", dew !== null ? degrees(dew) : null);
  set(out, "cloud", cloud !== null ? percent(cloud) : null);
  set(out, "visibility", visibility !== null && isFinite(visibility)
    ? `${visibility >= 10000 ? Math.round(visibility / 1000) : (visibility / 1000).toFixed(1)} km` : null);
  set(out, "uv", day && day.uv !== null ? `${Math.round(day.uv)} · ${uvLevel(day.uv)}` : null);
  return out;
}

function drawPlot(width, height) {
  const canvas = document.getElementById("plotCanvas");
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const hs = hours(), slots = Math.floor(HOURS / SLOT);
  if (hs.length < 2) return;
  const temps = hs.map(h => h.temp);
  const least = Math.min(...temps), most = Math.max(...temps), spread = Math.max(4, most - least), mid = (least + most) / 2;
  const tNorm = temps.map(t => 0.5 + (t - mid) / spread);
  const rNorm = Array.from({ length: slots }, (_, i) => {
    const slot = hs.slice(i * SLOT, (i + 1) * SLOT);
    return Math.max(0, ...slot.map(h => h.rain || 0)) / 100;
  });
  const labels = Array.from({ length: slots }, (_, i) => {
    const slot = hs.slice(i * SLOT, (i + 1) * SLOT);
    if (!slot.length) return null;
    return {
      temp: degrees(slot[0].temp),
      hour: `${Number(slot[0].time.slice(11, 13))} 时`,
      rain: percent(slot.every(h => h.rain === null) ? null : Math.max(...slot.map(h => h.rain || 0))),
    };
  });

  const slotW = width / slots;
  const labelH = px(12 * 1.5), smallH = px(11 * 1.5), bars = px(20), gap = px(4);
  const top = labelH + gap * 2;
  const hourBand = smallH + gap * 1.5;
  const rainBand = bars + smallH + gap;
  const base = height - hourBand, low = base - rainBand, high = top;
  const pointY = i => low - (low - high) * tNorm[i];
  const pointX = i => (i + SLOT / 2) * width / HOURS;

  // 降雨柱
  const barW = Math.round(slotW * 0.5);
  ctx.fillStyle = RAIN;
  rNorm.forEach((r, i) => {
    const h = bars * r;
    if (h < 1) return;
    const rad = Math.min(px(3), h), x = Math.round((i + 0.5) * slotW - barW / 2), y = base - h;
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.arcTo(x, y, x + rad, y, rad);
    ctx.lineTo(x + barW - rad, y);
    ctx.arcTo(x + barW, y, x + barW, y + rad, rad);
    ctx.lineTo(x + barW, base);
    ctx.closePath();
    ctx.fill();
  });
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, base + 0.5); ctx.lineTo(width, base + 0.5); ctx.stroke();

  // 温度曲线
  const pts = tNorm.slice(0, HOURS - 1).map((_, i) => [pointX(i), pointY(i)]);
  ctx.strokeStyle = HEAT;
  ctx.fillStyle = HEAT;
  ctx.lineWidth = Math.max(1, px(2));
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  pts.forEach(([x, y], i) => {
    if (i % SLOT) return;
    ctx.beginPath(); ctx.arc(x, y, ctx.lineWidth * 1.6, 0, 2 * Math.PI); ctx.fill();
  });

  // 数字标签
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  labels.forEach((lab, i) => {
    if (!lab) return;
    const cx = (i + 0.5) * slotW;
    ctx.fillStyle = INK;
    ctx.font = `${px(12)}px "Microsoft YaHei UI", "Segoe UI", sans-serif`;
    ctx.fillText(tr(lab.temp), cx, pointY(i * SLOT) - labelH / 2 - gap);
    ctx.fillStyle = INK_2;
    ctx.font = `${px(11)}px "Microsoft YaHei UI", "Segoe UI", sans-serif`;
    ctx.fillText(tr(lab.rain), cx, base - bars * rNorm[i] - smallH / 2 - gap / 2);
    ctx.fillText(tr(lab.hour), cx, base + gap * 1.5 + smallH / 2);
  });
}

// Tauri 2 的 setSize 必须接收 LogicalSize 实例，直接传普通对象会静默失败
async function resizeTo(w, h) {
  try {
    await win.setSize(new LogicalSize({
      width: Math.round(w) + 2 * EDGE,
      height: Math.round(h) + 2 * EDGE,
    }));
  } catch (e) {}
}

// 设置面板：置顶聚焦；关闭设置：回到普通层级（切勿沉到桌面图标层之下，否则卡片会完全不可见）
async function bringSettingsFront() {
  await win.setAlwaysOnTop(true).catch(() => {});
  await win.setFocus().catch(() => {});
}
async function sendCardBack() {
  await win.setAlwaysOnTop(false).catch(() => {});
}

// 桌面图标由全屏 SHELLDLL_DefView 绘制，窗口无法排在它下面又保持可见；
// 因此在启动时读取图标位置，若卡片压住图标就挪到最近的空白区域。
function overlapsIcon(x, y, w, h, rects, pad = 10) {
  return rects.some(([x1, y1, x2, y2]) =>
    x < x2 + pad && x + w + pad > x1 && y < y2 + pad && y + h + pad > y1);
}
// setup 阶段窗口尚未创建，位置恢复改由前端在 WebView 就绪后执行
async function restoreBounds() {
  try {
    const b = await invoke("load_bounds");
    if (!b || typeof b.x !== "number" || typeof b.y !== "number") return;
    let w = b.w, h = b.h;
    if (typeof w === "number" && typeof h === "number" && (w > 460 || h > 360)) {
      w = 350; h = 260;
    }
    await win.setPosition(new PhysicalPosition({ x: b.x, y: b.y })).catch(() => {});
    if (typeof w === "number" && typeof h === "number") {
      await win.setSize(new LogicalSize({ width: w, height: h })).catch(() => {});
    }
  } catch (e) {}
}

async function avoidDesktopIcons() {
  try {
    const rects = await invoke("get_icon_rects");
    const b = await win.outerPosition();
    const s = await win.outerSize();
    const w = s.width, h = s.height;
    const maxX = Math.max(0, (window.screen.availWidth || 1280) - w - 16);
    const maxY = Math.max(0, (window.screen.availHeight || 800) - h - 16);
    // 读不到图标坐标时，若停在左上图标区，兜底挪到右下角空白区
    if (!rects || !rects.length) {
      if (b.x < 260 && b.y < 420) {
        await win.setPosition(new PhysicalPosition({ x: maxX, y: maxY }));
        saveBounds();
      }
      return;
    }
    if (!overlapsIcon(b.x, b.y, w, h, rects)) return;
    let best = null;
    for (let x = 8; x <= maxX; x += 24) {
      for (let y = 8; y <= maxY; y += 24) {
        if (overlapsIcon(x, y, w, h, rects)) continue;
        const d = Math.hypot(x - b.x, y - b.y);
        if (!best || d < best.d) best = { x, y, d };
      }
    }
    if (best) {
      await win.setPosition(new PhysicalPosition({ x: best.x, y: best.y }));
      saveBounds();
    }
  } catch (e) {}
}

async function toggleExpand() {
  if (!settingsEl.classList.contains("hidden")) return;
  expanded = !expanded;
  if (expanded) {
    // 同步计算展开倍率并立即渲染，绝不 await IPC，避免双击后长时间无响应
    const avail = (window.screen.availHeight || 900) - 40;
    expandedZoom = Math.min(ZOOM, Math.max(0.45, avail / (680 * config.scale)));
  } else if (lastBounds.x || lastBounds.y) {
    win.setPosition(new PhysicalPosition({ x: lastBounds.x, y: lastBounds.y })).catch(() => {});
    saveBounds();
  }
  selectedDay = null;
  render();
}

// ---- 设置面板 ----
async function renderSettings() {
  card.classList.add("hidden");
  settingsEl.classList.remove("hidden");
  await bringSettingsFront();
  settingsEl.innerHTML =
    `<h2>${esc(tr("天气 · 设置"))}<span class="about-line">${esc(APP.name)} v${esc(APP.version)} · ${esc(tr("开发者"))} ${esc(APP.author)}</span></h2>` +
    `<div class="field"><label>${esc(tr("坐标（纬度, 经度）"))}</label>` +
    `<input type="text" id="f-city" value="${esc(config.city)}" />` +
    `<div class="hint">${esc(tr("填写有效坐标后优先按坐标显示，与下方开关无关"))}</div></div>` +
    `<div class="field"><label>${esc(tr("天气数据来源"))}</label><select id="f-source">` +
    Object.keys(SOURCES).map(k => `<option value="${SOURCES[k]}" ${config.source === SOURCES[k] ? "selected" : ""}>${esc(tr(k))}</option>`).join("") +
    `</select></div>` +
    `<div class="field"><label class="check"><input type="checkbox" id="f-auto" ${config.auto ? "checked" : ""} />${esc(tr("无坐标时自动用网络定位"))}</label></div>` +
    `<div class="field"><label class="check"><input type="checkbox" id="f-boot" ${config.autostart ? "checked" : ""} />${esc(tr("开机自动启动"))}</label></div>` +
    `<div class="field"><div class="row"><label>${esc(tr("尺寸缩放"))}</label><span class="val" id="v-scale">${config.scale.toFixed(2)}×</span></div>` +
    `<input type="range" id="f-scale" min="0.7" max="1.6" step="0.05" value="${config.scale}" /></div>` +
    `<div class="field"><div class="row"><label>${esc(tr("背景不透明度"))}</label><span class="val" id="v-opacity">${Math.round(config.opacity * 100)}%</span></div>` +
    `<input type="range" id="f-opacity" min="0.15" max="1" step="0.01" value="${config.opacity}" /></div>` +
    `<div class="field"><label>${esc(tr("界面语言"))}</label><select id="f-lang">` +
    `<option value="s" ${config.language !== "t" ? "selected" : ""}>简体中文</option>` +
    `<option value="t" ${config.language === "t" ? "selected" : ""}>繁體中文</option></select></div>` +
    `<div class="about"><a href="#" class="about-link" id="a-about">${esc(tr("关于"))} ${esc(APP.name)} ›</a></div>` +
    `<div class="buttons"><button id="b-save" class="primary">${esc(tr("保存"))}</button>` +
    `<button id="b-exit">${esc(tr("退出"))}</button></div>`;
  // 设置面板宽度与小卡片一致，保存切回卡片时窗口不会先缩窄而裁掉右侧圆角
  const cardWidth = Math.ceil((px(WIDTH) + 2 * px(PADDING)) / GRID) * GRID;
  resizeTo(cardWidth, 562);
  const $ = id => document.getElementById(id);
  $("a-about").onclick = e => { e.preventDefault(); $("about-modal").classList.remove("hidden"); };
  $("f-scale").oninput = () => { $("v-scale").textContent = Number($("f-scale").value).toFixed(2) + "×"; };
  $("f-opacity").oninput = () => { $("v-opacity").textContent = Math.round(Number($("f-opacity").value) * 100) + "%"; };
  $("b-save").onclick = saveSettings;
  $("b-exit").onclick = () => invoke("exit_app");
}
async function saveSettings() {
  const $ = id => document.getElementById(id);
  config.auto = $("f-auto").checked;
  // 有效坐标优先；auto 仅决定无有效坐标时是否允许用网络 IP 定位
  config.city = $("f-city").value.trim();
  config.source = $("f-source").value;
  config.scale = Number($("f-scale").value);
  config.opacity = Number($("f-opacity").value);
  config.language = $("f-lang").value;
  const boot = $("f-boot").checked;
  invoke("set_autostart", { enabled: boot }).then(v => { config.autostart = !!v; }).catch(() => {});
  Lang.set(config.language);
  saveConfig();

  // 立即显示卡片，窗口缩放与天气加载在后台进行，不再出现保存后长时间空白
  expanded = false;
  selectedDay = null;
  data = null;
  dataAt = 0;
  notice = null;
  problem = null;
  settingsEl.classList.add("hidden");
  card.classList.remove("hidden");
  renderSmall();
  sendCardBack();
  load();
}

// ---- 事件 ----
// 拖动要点：
// 1) 用 screenX/screenY 绝对屏幕坐标算位移，绝不依赖随窗口移动的 clientX，避免“窗口移动→坐标变化→再移动”的抖动反馈；
// 2) setPosition 串行化并合并最新目标，避免异步 IPC 堆积导致来回跳动/重影；
// 3) 不调用 startDragging，避免 Windows 原生模态拖曳吞掉双击事件。
let dragState = null, dragPending = null, dragFlushing = false, dragSeq = 0;
let suppressDblUntil = 0, manualDblAt = 0, lastDownAt = 0, lastDownX = 0, lastDownY = 0, boundsTimer = 0;

function flushDrag() {
  if (dragFlushing || !dragPending) return;
  dragFlushing = true;
  const target = dragPending;
  dragPending = null;
  win.setPosition(new PhysicalPosition(target))
    .catch(() => {})
    .finally(() => {
      dragFlushing = false;
      if (dragPending) flushDrag();
    });
}

function beginDrag(e, withDouble) {
  if (e.button !== 0) return;
  if (withDouble) {
    const now = Date.now();
    const isDouble = now - lastDownAt < 600
      && Math.hypot(e.screenX - lastDownX, e.screenY - lastDownY) < 14;
    lastDownAt = now; lastDownX = e.screenX; lastDownY = e.screenY;
    if (isDouble) {
      lastDownAt = 0;
      manualDblAt = now;
      dragSeq++;
      dragState = null;
      dragPending = null;
      if (now >= suppressDblUntil) toggleExpand();
      return;
    }
  }

  const token = ++dragSeq;
  dragState = {
    token,
    startScreenX: e.screenX, startScreenY: e.screenY,
    winX: null, winY: null,
    moved: false,
  };
  win.outerPosition().then(pos => {
    if (dragState && dragState.token === token) {
      dragState.winX = pos.x;
      dragState.winY = pos.y;
    }
  }).catch(() => {});
}

card.addEventListener("mousedown", e => {
  if (!settingsEl.classList.contains("hidden")) return;
  if (e.target.closest(".day-col.clickable")) return;
  beginDrag(e, true);
});
// 设置面板空白处也可拖动窗口；输入框、下拉、按钮、链接保持正常交互
settingsEl.addEventListener("mousedown", e => {
  if (!document.getElementById("about-modal").classList.contains("hidden")) return;
  if (e.target.closest("input, select, button, a, label, textarea")) return;
  e.preventDefault();
  beginDrag(e, false);
});

window.addEventListener("mousemove", e => {
  if (!dragState || dragState.winX === null) return;
  const dx = e.screenX - dragState.startScreenX;
  const dy = e.screenY - dragState.startScreenY;
  if (!dragState.moved) {
    if (Math.hypot(dx, dy) < 5) return;
    dragState.moved = true;
  }
  const dpr = window.devicePixelRatio || 1;
  dragPending = {
    x: Math.round(dragState.winX + dx * dpr),
    y: Math.round(dragState.winY + dy * dpr),
  };
  flushDrag();
});

window.addEventListener("mouseup", () => {
  dragSeq++;
  if (dragState && dragState.moved) {
    suppressDblUntil = Date.now() + 250;
    setTimeout(saveBounds, 120);
  }
  dragState = null;
});

card.addEventListener("dblclick", e => {
  if (e.target.closest(".day-col.clickable")) return;
  if (Date.now() - manualDblAt < 700 || Date.now() < suppressDblUntil) return;
  toggleExpand();
});
card.addEventListener("contextmenu", e => {
  e.preventDefault();
  renderSettings();
});
settingsEl.addEventListener("contextmenu", e => e.preventDefault());

// 关于弹窗：关闭与打开项目主页 / 上游仓库
const aboutModal = document.getElementById("about-modal");
const closeAbout = () => aboutModal.classList.add("hidden");
document.getElementById("b-about-close").onclick = closeAbout;
document.getElementById("b-about-ok").onclick = closeAbout;
aboutModal.addEventListener("click", e => { if (e.target === aboutModal) closeAbout(); });
aboutModal.querySelectorAll("a.ext").forEach(a => {
  a.onclick = e => { e.preventDefault(); invoke("open_url", { url: a.dataset.url }).catch(() => {}); };
});
window.addEventListener("keydown", e => { if (e.key === "Escape") closeAbout(); });

window.addEventListener("resize", () => {
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (!dragState && !expanded && settingsEl.classList.contains("hidden")) saveBounds();
  }, 500);
});

async function init() {
  await invoke("apply_widget_style").catch(() => {});
  await restoreBounds();
  await loadConfig();
  await avoidDesktopIcons();
  await load();
  setInterval(() => {
    if (!data || Date.now() - dataAt >= REFRESH * 60000) load();
    // 仅网络定位模式才周期性重跑 IP 定位；坐标模式只按 REFRESH 刷新天气
    if (config.auto && !parseCoords(config.city) &&
        (!place || (place.detected && Date.now() - dataAt >= RELOCATE * 60000))) load();
  }, 60000);
  window.addEventListener("online", () => { if (!data) load(); });
}
init();
