// 查城市和读天气。支持中国天气网、Open-Meteo、MSN 天气，均不用申请金钥
const ByteArray = imports.byteArray;
const GLib = imports.gi.GLib;
const Soup = imports.gi.Soup;
const Astro = require("./astro");
const CITIES = require("./cities_cn");

const FORECAST = "https://api.open-meteo.com/v1/forecast";
// 中国天气网 CDN 当前对 HTTPS 数据接口返回 403（X-CCDN-FORBID-CODE），HTTP 仍可正常读取
const CHINA_INDEX = "http://d1.weather.com.cn/weather_index/";
const CHINA_PAGE = "http://www.weather.com.cn/weathern/";
const MSN_FIND = "https://weather.service.msn.com/find.aspx";
const IP_WHO = "https://ipwho.is";                          // 主定位源：返回中文省、市与坐标
const IP_LOCATION = "https://get.geojs.io/v1/ip/geo.json";  // 备用定位源
const REVERSE_GEO = "https://api.bigdatacloud.net/data/reverse-geocode-client"; // 免费无金钥的坐标逆地理编码
const TANET = 1659;     // 台湾学术网路，各校的 IP 都会被定到台中
const CN_OFFSET = 8 * 3600;

// 台湾的县市名称它不一定查得到，所以直接写在这里
const TAIWAN = {
    "台北市": [25.04, 121.56], "新北市": [25.01, 121.46], "基隆市": [25.13, 121.74], "桃园市": [24.99, 121.30],
    "新竹市": [24.80, 120.97], "新竹县": [24.83, 121.01], "苗栗县": [24.56, 120.82], "台中市": [24.16, 120.65],
    "彰化县": [24.08, 120.54], "南投县": [23.90, 120.69], "云林县": [23.70, 120.53], "嘉义市": [23.48, 120.45],
    "嘉义县": [23.46, 120.29], "台南市": [22.99, 120.19], "高雄市": [22.63, 120.30], "屏东县": [22.68, 120.49],
    "宜兰县": [24.75, 121.75], "花莲县": [23.99, 121.62], "台东县": [22.76, 121.14], "澎湖县": [23.57, 119.57],
    "金门县": [24.43, 118.32], "连江县": [26.16, 119.95],
};

// 天气代码（WMO）-> [图示, 说明]
const CODES = {
    0: ["clear", "晴"], 1: ["clear", "大致晴朗"], 2: ["partly", "晴时多云"], 3: ["cloudy", "阴"],
    45: ["fog", "雾"], 48: ["fog", "雾"],
    51: ["drizzle", "毛毛雨"], 53: ["drizzle", "毛毛雨"], 55: ["drizzle", "毛毛雨"],
    56: ["sleet", "冻雨"], 57: ["sleet", "冻雨"], 66: ["sleet", "冻雨"], 67: ["sleet", "冻雨"],
    61: ["drizzle", "小雨"], 63: ["rain", "雨"], 65: ["rain", "大雨"],
    71: ["snow", "小雪"], 73: ["snow", "雪"], 75: ["snow", "大雪"], 77: ["snow", "雪粒"], 85: ["snow", "阵雪"], 86: ["snow", "大阵雪"],
    80: ["drizzle", "短暂阵雨"], 81: ["rain", "阵雨"], 82: ["rain", "强阵雨"],
    95: ["thunder", "雷雨"], 96: ["thunder", "雷雨夹冰雹"], 99: ["thunder", "强雷雨夹冰雹"],
};

function describe(code) {
    return CODES[code] || ["cloudy", "—"];
}

// 两点大约相距几公里
function distance(a, b) {
    const y = (a[0] - b[0]) * 111, x = (a[1] - b[1]) * 111 * Math.cos(a[0] * Math.PI / 180);
    return Math.hypot(x, y);
}

// 逆地理编码服务偶尔回传繁体行政区名，统一转成简体
const TRAD_SIMP = {
    "區": "区", "縣": "县", "龍": "龙", "陽": "阳", "廣": "广", "東": "东", "臺": "台",
    "灣": "湾", "蘇": "苏", "錫": "锡", "寧": "宁", "滬": "沪", "鄭": "郑", "濟": "济",
    "魯": "鲁", "粵": "粤", "閩": "闽", "雲": "云", "貴": "贵", "瓊": "琼", "慶": "庆",
    "義": "义", "烏": "乌", "齊": "齐", "爾": "尔", "濱": "滨", "莊": "庄", "蘭": "兰",
    "門": "门", "遠": "远", "興": "兴", "紹": "绍", "蓮": "莲", "連": "连", "順": "顺",
    "嶺": "岭", "島": "岛", "嶼": "屿", "澤": "泽", "陰": "阴", "陸": "陆", "豐": "丰",
    "華": "华", "嚴": "严", "麗": "丽", "雙": "双", "懷": "怀", "鶴": "鹤", "營": "营",
    "煙": "烟", "棗": "枣", "棧": "栈", "櫻": "樱", "橋": "桥", "瀘": "泸", "賓": "宾",
    "頭": "头", "錦": "锦", "盤": "盘", "撫": "抚", "額": "额", "樂": "乐",
    "黃": "黄", "蒼": "苍", "倉": "仓", "壇": "坛", "壩": "坝", "墊": "垫",
};
function simp(text) {
    return String(text || "").replace(/[區縣龍陽廣東臺灣蘇錫寧滬鄭濟魯粵閩雲貴瓊慶義烏齊爾濱莊蘭門遠興紹蓮連順嶺島嶼澤陰陸豐華嚴麗雙懷鶴營煙棗棧櫻橋瀘賓頭錦盤撫額樂黃蒼倉壇壩墊]/g,
        ch => TRAD_SIMP[ch] || ch);
}

// ---- 各来源的天气描述转成统一的 WMO 码 ----
const CHINA_CODE = {
    "00": 0, "01": 2, "02": 3, "03": 80, "04": 95, "05": 96, "06": 56, "07": 61, "08": 63, "09": 65,
    "10": 65, "11": 65, "12": 65, "13": 85, "14": 71, "15": 73, "16": 75, "17": 75, "18": 45, "19": 56,
    "20": 3, "21": 61, "22": 63, "23": 65, "24": 65, "25": 65, "26": 71, "27": 73, "28": 75,
    "29": 3, "30": 3, "31": 3, "32": 3, "33": 3, "34": 3, "-1": 3,
};
const MSN_CODE = {
    0: 99, 1: 96, 2: 96, 3: 95, 4: 95, 5: 56, 6: 56, 7: 56, 8: 51, 9: 51, 10: 56,
    11: 80, 12: 80, 13: 71, 14: 71, 15: 73, 16: 73, 17: 56, 18: 96, 19: 3, 20: 45,
    21: 45, 22: 3, 23: 2, 24: 3, 25: 3, 26: 3, 27: 2, 28: 2, 29: 1, 30: 1,
    31: 0, 32: 0, 33: 1, 34: 1, 35: 96, 36: 0, 37: 95, 38: 95, 39: 95, 40: 80,
    41: 75, 42: 71, 43: 75, 44: 2, 45: 65, 46: 71, 47: 95,
};

function wmoFromText(text) {
    const s = String(text || "");
    if (!s) return null;
    if (/雷|thunder/i.test(s)) return 95;
    if (/冰雹|hail/i.test(s)) return 96;
    if (/雨夹雪|冻雨|freezing|sleet/i.test(s)) return 56;
    if (/雪|snow/i.test(s)) return /大|heavy/i.test(s) ? 75 : 71;
    if (/暴雨|大雨|heavy rain/i.test(s)) return 65;
    if (/中雨|moderate rain/i.test(s)) return 63;
    if (/阵雨|showers?/i.test(s)) return 80;
    if (/毛毛雨|drizzle/i.test(s)) return 51;
    if (/雨|rain/i.test(s)) return 61;
    if (/雾|霾|沙尘|fog|haze|dust|smoky/i.test(s)) return 45;
    if (/阴|overcast/i.test(s)) return 3;
    if (/多云|晴时多云|mostly cloudy|partly cloudy/i.test(s)) return 2;
    if (/云|cloudy/i.test(s)) return 3;
    if (/晴|sunny|clear|fair/i.test(s)) return 0;
    return null;
}

const DIRECTIONS = { "北": 0, "东北": 45, "东": 90, "东南": 135, "南": 180, "西南": 225, "西": 270, "西北": 315, "无持续风向": 0, "静风": 0 };
function directionFromText(text) {
    if (!text) return null;
    for (const [key, deg] of Object.entries(DIRECTIONS)) if (text.includes(key)) return deg;
    return null;
}
function speedFromLevel(text) {
    const m = String(text || "").match(/(\d+)/);
    if (!m) return null;
    const level = Math.min(12, Number(m[1]));
    return [0, 3, 8, 16, 24, 34, 44, 55, 67, 80, 94, 108, 122][level];
}
const UV_HINTS = { "最弱": 1, "弱": 2, "中等": 5, "较强": 7, "强": 9, "很强": 11, "极强": 13 };
function uvFromHint(text) {
    for (const [key, value] of Object.entries(UV_HINTS)) if (String(text || "").includes(key)) return value;
    return null;
}

// 从某个标记（如 "hour3data="）之后取出第一个完整的 JSON 数组或对象
function sliceJson(text, start) {
    const i = text.indexOf(start);
    if (i < 0) return null;
    const open = text.indexOf("[", i), brace = text.indexOf("{", i);
    if (open < 0 && brace < 0) return null;
    const isObj = brace >= 0 && (open < 0 || brace < open);
    const begin = isObj ? brace : open, endChar = isObj ? "}" : "]";
    const openChar = isObj ? "{" : "[";
    let depth = 0, inStr = false, escape = false;
    for (let p = begin; p < text.length; p++) {
        const ch = text[p];
        if (inStr) {
            if (escape) escape = false;
            else if (ch === "\\") escape = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === openChar) depth++;
        else if (ch === endChar) {
            depth--;
            if (depth === 0) {
                try { return JSON.parse(text.slice(begin, p + 1)); } catch (e) { return null; }
            }
        }
    }
    return null;
}

// 从 JSONP 风格的响应里取出某个 var 的 JSON 值
function varValue(text, name) {
    const m = text.match(new RegExp("var\\s+" + name + "\\s*="));
    return m ? sliceJson(text.slice(m.index), m[0]) : null;
}

// 本地时间字符串（UTC+偏移）
function localStamp(ms, offset) {
    return new Date(ms + offset * 1000).toISOString().slice(0, 16);
}

// 用本机天文算法补齐日出、日落和日照时长
function sunFacts(date, latitude, longitude, offset) {
    const start = Date.parse(date + "T00:00:00Z") - offset * 1000;
    const { rise, set } = Astro.riseSet(Astro.sun, start, latitude, longitude);
    const clock = ms => ms === null ? null : new Date(ms + offset * 1000 + 30000).toISOString().slice(11, 16);
    return { sunrise: clock(rise), sunset: clock(set), daylight: rise !== null && set !== null ? Math.round((set - rise) / 1000) : null };
}

// 来源不提供逐小时预报时，按当日高低温插值出 24 小时曲线（首小时对齐当前实况）
function estimateHours(days, now, offset) {
    const start = Date.parse(now.time.slice(0, 13) + ":00:00Z") - offset * 1000;
    const hours = [];
    for (let i = 0; i < 24; i++) {
        const ms = start + i * 3600000;
        const time = localStamp(ms, offset);
        const date = time.slice(0, 10), hour = Number(time.slice(11, 13));
        const day = days.find(item => item.date === date) || days[0];
        let temp = now.temp;
        if (day && day.high !== null && day.low !== null) {
            const mid = (day.high + day.low) / 2, amp = (day.high - day.low) / 2;
            temp = mid - amp * Math.cos((hour - 5) * Math.PI / 10);
            if (i === 0) temp = now.temp;
            else if (i < 4) {
                const nowHour = Number(now.time.slice(11, 13));
                const drift = now.temp - (mid - amp * Math.cos((nowHour - 5) * Math.PI / 10));
                temp += drift * (1 - i / 4);
            }
        }
        hours.push({ time, temp, rain: day ? day.rain : null, pressure: null, dew: null, cloud: null,
            visibility: null, direction: null, gust: null });
    }
    return hours;
}

// 统一整理成组件需要的数据结构
function normalize({ offset, now, hours, days, latitude, longitude }) {
    const fixed = days.map(day => {
        const sun = sunFacts(day.date, latitude, longitude, offset);
        return {
            date: day.date, code: day.code === undefined ? 3 : day.code,
            high: day.high, low: day.low, rain: day.rain, uv: day.uv === undefined ? null : day.uv,
            sunrise: day.sunrise || sun.sunrise, sunset: day.sunset || sun.sunset,
            rainfall: day.rainfall === undefined ? null : day.rainfall,
            sunshine: day.sunshine === undefined ? null : day.sunshine,
            daylight: day.daylight === undefined ? sun.daylight : day.daylight,
            direction: day.direction === undefined ? null : day.direction,
            gust: day.gust === undefined ? null : day.gust,
        };
    });
    const today = fixed.find(day => day.date === now.time.slice(0, 10)) || fixed[0];
    if (now.night === undefined && today && today.sunrise && today.sunset) {
        const hhmm = now.time.slice(11, 16);
        now.night = hhmm < today.sunrise || hhmm > today.sunset;
    }
    if (now.night === undefined) now.night = false;
    return { offset, now, hours: hours && hours.length ? hours : estimateHours(fixed, now, offset), days: fixed };
}

class Client {
    constructor() {
        this._session = new Soup.Session({ timeout: 20, user_agent: "cinnamon-weather-desklet" });
    }

    destroy() {
        this._session.abort();
    }

    _text(url, params = {}, headers = {}) {
        const query = Object.keys(params).map(key => `${key}=${encodeURIComponent(params[key])}`).join("&");
        const message = Soup.Message.new("GET", query ? `${url}?${query}` : url);
        for (const key of Object.keys(headers)) message.request_headers.append(key, headers[key]);
        return new Promise((resolve, reject) => {
            this._session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (session, result) => {
                try {
                    const text = ByteArray.toString(ByteArray.fromGBytes(session.send_and_read_finish(result)));
                    if (message.get_status() !== Soup.Status.OK) throw new Error(`HTTP ${message.get_status()}`);
                    resolve(text);
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    _get(url, params = {}, headers = {}) {
        return this._text(url, params, headers).then(text => JSON.parse(text));
    }

    // 只接受经纬度座标（如 27.99, 120.70），找到回传 {name, latitude, longitude}，否则回传 null
    async locate(text) {
        text = (text || "").trim();
        const point = text.match(/^(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)$/);
        if (!point) return null;
        const [latitude, longitude] = point.slice(1).map(Number);
        if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
        // 原版精确县市座标表（小半径优先）：在线服务对 2019 年新设的龙港市边界偶有误差，
        // 市政中心附近仍按原版结果给出中文地名
        const KNOWN = [["龙港市", 27.574, 120.431], ["温州市", 27.9938, 120.6994]];
        const hit = KNOWN.find(([, la, lo]) => distance([latitude, longitude], [la, lo]) < 5);
        if (hit) return { name: hit[0], latitude, longitude };
        // 在线逆地理编码：对任何人填写的任意坐标都返回真实的中文县市/区名，
        // 不依赖老旧的中国天气网站点表（该表没有龙港市）
        try {
            const geo = await this._get(REVERSE_GEO, { latitude, longitude, localityLanguage: "zh" });
            const name = simp(geo.locality || geo.city || geo.principalSubdivision || "");
            if (name) return { name, latitude, longitude };
        } catch (e) {
            global.log("desk-weather reverse geocode: " + e.message);
        }
        // 断网时退回很近的内置站点，避免跨县误判
        const here = [latitude, longitude];
        let nearest = null, bestDist = 8;
        for (const id of Object.keys(CITIES)) {
            const [la, lo, name] = CITIES[id];
            const d = distance(here, [la, lo]);
            if (d < bestDist) { bestDist = d; nearest = name; }
        }
        return { name: nearest || `${latitude}, ${longitude}`, latitude, longitude };
    }

    // 用网路 IP 推测在哪个城市。在 IP 看不出位置的网路上回传 null
    // 优先 ipwho.is（能给出中文省市与较准坐标），失败时回退 geojs.io
    async detect() {
        let data;
        try {
            data = await this._get(IP_WHO, { lang: "zh-CN" });
            if (!data.success) throw new Error("ipwho.is failed");
        } catch (e) {
            data = await this._get(IP_LOCATION, {});
        }
        const asn = Number(data.asn || (data.connection && data.connection.asn));
        const org = data.organization_name || (data.connection && data.connection.isp) || "";
        if (asn === TANET || /TANet/i.test(org)) return null;
        const latitude = parseFloat(data.latitude), longitude = parseFloat(data.longitude), here = [latitude, longitude];
        if (!isFinite(latitude) || !isFinite(longitude)) throw new Error("no location for this network");
        const place = { name: data.city || data.region || data.country || "目前位置", latitude, longitude, detected: true };
        if (data.country_code === "TW") {
            // 回传的是英文名称，用最近的县市换成中文
            place.name = Object.keys(TAIWAN).reduce((a, b) => distance(here, TAIWAN[b]) < distance(here, TAIWAN[a]) ? b : a);
        }
        return place;
    }

    // 按设置里选的来源读取天气
    async forecast(place, source = "china") {
        if (source === "china") return this._forecastChina(place);
        if (source === "msn") return this._forecastMsn(place);
        return this._forecastOpenMeteo(place);
    }

    // 来源一：Open-Meteo（数据最完整）
    async _forecastOpenMeteo({ latitude, longitude }) {
        const data = await this._get(FORECAST, {
            latitude, longitude, timezone: "auto", forecast_days: 8,
            current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day",
            hourly: "temperature_2m,precipitation_probability,pressure_msl,dew_point_2m,cloud_cover,visibility,wind_direction_10m,wind_gusts_10m",
            daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max," +
                "precipitation_sum,sunshine_duration,daylight_duration,wind_direction_10m_dominant,wind_gusts_10m_max",
        });
        const { current, hourly, daily } = data;
        return {
            offset: data.utc_offset_seconds,
            now: {
                time: current.time, temp: current.temperature_2m, feels: current.apparent_temperature,
                humidity: current.relative_humidity_2m, code: current.weather_code, wind: current.wind_speed_10m,
                night: !current.is_day,
            },
            hours: hourly.time.map((time, i) => ({
                time, temp: hourly.temperature_2m[i], rain: hourly.precipitation_probability[i],
                pressure: hourly.pressure_msl[i], dew: hourly.dew_point_2m[i], cloud: hourly.cloud_cover[i],
                visibility: hourly.visibility[i], direction: hourly.wind_direction_10m[i], gust: hourly.wind_gusts_10m[i],
            }))
                .filter(hour => hour.temp !== null),
            days: daily.time.map((date, i) => ({
                date, code: daily.weather_code[i], high: daily.temperature_2m_max[i], low: daily.temperature_2m_min[i],
                rain: daily.precipitation_probability_max[i], uv: daily.uv_index_max[i],
                sunrise: daily.sunrise[i].slice(11), sunset: daily.sunset[i].slice(11),
                rainfall: daily.precipitation_sum[i], sunshine: daily.sunshine_duration[i], daylight: daily.daylight_duration[i],
                direction: daily.wind_direction_10m_dominant[i], gust: daily.wind_gusts_10m_max[i],
            })).filter(day => day.high !== null),
        };
    }

    // 来源二：中国天气网。按坐标找最近的官方站点，再读实况、5 日预报和逐三小时预报
    async _forecastChina({ latitude, longitude }) {
        let best = null, bestDist = Infinity;
        for (const id of Object.keys(CITIES)) {
            const [la, lo] = CITIES[id];
            const d = distance([latitude, longitude], [la, lo]);
            if (d < bestDist) { bestDist = d; best = { id, name: CITIES[id][2] }; }
        }
        if (!best) throw new Error("no China Weather station");
        const header = { Referer: "http://www.weather.com.cn/" };
        const index = await this._text(CHINA_INDEX + best.id + ".html", {}, header);
        const sk = varValue(index, "dataSK"), fc = varValue(index, "fc"), zs = varValue(index, "dataZS");
        if (!sk || !fc || !fc.f) throw new Error("China Weather invalid data");
        const num = v => {
            const n = parseFloat(v);
            return isFinite(n) ? n : null;
        };
        const nowClock = sk.time || localStamp(Date.now(), CN_OFFSET).slice(11, 16);
        const nowDate = localStamp(Date.now(), CN_OFFSET).slice(0, 10);
        const now = {
            time: `${nowDate}T${nowClock.slice(0, 5)}`, temp: num(sk.temp), feels: null,
            humidity: num(String(sk.SD || "").replace("%", "")),
            code: wmoFromText(sk.weather) ?? CHINA_CODE[sk.weathercode && sk.weathercode.slice(1)] ?? 3,
            wind: speedFromLevel(sk.WS),
        };
        const bg = nowDate;
        const days = fc.f.map(item => {
            const datePart = String(item.fi || "").split("/");
            const date = datePart.length === 2 ? `${bg.slice(0, 4)}-${datePart[0].padStart(2, "0")}-${datePart[1].padStart(2, "0")}` : bg;
            const code = wmoFromText(item.weather) ?? CHINA_CODE[item.fa] ?? CHINA_CODE[item.fb] ?? 3;
            return {
                date, code, high: num(item.fc), low: num(item.fd), rain: null,
                uv: zs && zs.zs ? uvFromHint(zs.zs.uv_hint) : null,
                sunrise: null, sunset: null, rainfall: null, sunshine: null, daylight: null,
                direction: directionFromText(item.fe),
                gust: null,
            };
        }).filter(day => day.high !== null);

        // 逐三小时预报与日出日落（页面较大，失败时降级为按高低温估算）
        let hours = [], sunMap = {}, rainSum = {}, rainMax = {};
        try {
            const page = await this._text(CHINA_PAGE + best.id + ".shtml", {}, header);
            const groups = sliceJson(page, "hour3data=");
            const rises = sliceJson(page, "sunup =");
            const sets = sliceJson(page, "sunset =");
            for (let i = 0; i < (rises ? rises.length : 0); i++) {
                if (days[i] && rises[i] && sets[i]) sunMap[days[i].date] = { sunrise: rises[i], sunset: sets[i] };
            }
            for (const group of (groups || [])) {
                for (const item of group) {
                    const stamp = String(item.jf || "");
                    if (stamp.length !== 10) continue;
                    const date = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}`;
                    const time = `${date}T${stamp.slice(8, 10)}:00`;
                    const mm = num(item.jc) || 0, code = CHINA_CODE[item.ja];
                    const wet = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
                    const probability = mm > 0 ? Math.min(100, 50 + Math.round(mm * 20)) : (wet ? 40 : 0);
                    rainSum[date] = (rainSum[date] || 0) + mm;
                    rainMax[date] = Math.max(rainMax[date] || 0, probability);
                    hours.push({
                        time, temp: num(item.jb), rain: probability, pressure: null, dew: null,
                        cloud: null, visibility: null, direction: null, gust: null,
                    });
                }
            }
            hours = hours.filter(hour => hour.temp !== null).sort((a, b) => a.time.localeCompare(b.time));
            // 24 小时实况的最新一条可补湿度与风力
            const obs = sliceJson(page, "observe24h_data =");
            const first = obs && obs.od && obs.od.od2 && obs.od.od2[0];
            if (first && now.humidity === null) now.humidity = num(first.od27);
            if (!now.wind && first) now.wind = speedFromLevel(first.od25);
        } catch (e) {
            global.log("desk-weather-china hourly: " + e.message);
        }
        for (const day of days) {
            if (sunMap[day.date]) { day.sunrise = sunMap[day.date].sunrise; day.sunset = sunMap[day.date].sunset; }
            if (day.rain === null && rainMax[day.date] !== undefined) day.rain = rainMax[day.date];
            if (day.rainfall === null && rainSum[day.date] !== undefined) day.rainfall = rainSum[day.date];
        }
        return normalize({ offset: CN_OFFSET, now, hours, days, latitude, longitude });
    }

    // 来源三：MSN 天气（Bing/Foreca 数据），公开 XML 接口，支持坐标
    async _forecastMsn({ latitude, longitude }) {
        const xml = await this._text(MSN_FIND, {
            src: "outlook", weadegreetype: "C", culture: "en-US",
            weasearchstr: `${latitude} ${longitude}`,
        });
        if (!/<weather\b/.test(xml)) throw new Error("MSN Weather no result");
        const attr = (tag, key) => {
            const m = tag.match(new RegExp(key + '="([^"]*)"'));
            return m ? m[1] : null;
        };
        const num = v => {
            const n = parseFloat(v);
            return isFinite(n) ? n : null;
        };
        const cur = (xml.match(/<current\b[^>]*\/>/) || [])[0] || "";
        const forecasts = xml.match(/<forecast\b[^>]*\/>/g) || [];
        if (!cur || !forecasts.length) throw new Error("MSN Weather invalid data");
        const offset = GLib.DateTime.new_now_local().get_utc_offset() / 1e6;
        const date = attr(cur, "date") || localStamp(Date.now(), offset).slice(0, 10);
        const clock = (attr(cur, "observationtime") || "12:00").slice(0, 5);
        const windSpeed = num(String(attr(cur, "windspeed") || "").replace(/[^\d.]/g, ""));
        const now = {
            time: `${date}T${clock}`, temp: num(attr(cur, "temperature")), feels: num(attr(cur, "feelslike")),
            humidity: num(attr(cur, "humidity")),
            code: wmoFromText(attr(cur, "skytext")) ?? MSN_CODE[num(attr(cur, "skycode"))] ?? 3,
            wind: windSpeed,
        };
        const days = forecasts.map(tag => {
            const code = wmoFromText(attr(tag, "skytextday")) ?? MSN_CODE[num(attr(tag, "skycodeday"))] ?? 3;
            return {
                date: attr(tag, "date"), code, high: num(attr(tag, "high")), low: num(attr(tag, "low")),
                rain: num(attr(tag, "precip")), uv: null, sunrise: null, sunset: null,
                rainfall: null, sunshine: null, daylight: null, direction: null, gust: null,
            };
        }).filter(day => day.date && day.high !== null);
        return normalize({ offset, now, hours: [], days, latitude, longitude });
    }
}

module.exports = { Client, describe };
