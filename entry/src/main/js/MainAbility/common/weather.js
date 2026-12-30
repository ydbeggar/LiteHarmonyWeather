/**
 * 轻鸿天气 · 天气数据层
 * 数据源：Open-Meteo Forecast API（无需密钥，全球覆盖，支持当前/逐时/7 日与多日详细指标）
 *   https://api.open-meteo.com/v1/forecast
 * 低 fetch 性能优化（v1.0.2）：
 *   - 逐时请求 temporal_resolution=hourly_3（仅 56 点，正好对应界面每 3 小时 8 条，响应体减少约 60%）；
 *   - 日湿度范围/平均气压/平均风速/主导风向改由 daily 聚合字段提供，减少逐时数组与解析循环；
 *   - 提供 7 日完整预报的紧凑持久化编码 encodeCache/decodeCache，供跨页立即渲染。
 * 输出结构（parse 后）：
 *   { ok, current:{...}, days:[{date, code, text, iconPath, tmax, tmin, feelsMax, feelsMin,
 *     sunrise, sunset, precip, pop, windMax, windDir, windDirName, uv, humMin, humMax,
 *     pressure, hours:[{time,temp,pop,text,iconPath}] x 8}] x 7 }
 * 纯 ES5、零正则字面量（Lite JS 引擎限制）。
 */

var API = 'https://api.open-meteo.com/v1/forecast';
var CURRENT = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m';
var CURRENT_LITE = 'temperature_2m,weather_code,is_day';
var HOURLY = 'temperature_2m,weather_code,precipitation_probability';
var DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,uv_index_max,relative_humidity_2m_max,relative_humidity_2m_min,surface_pressure_mean,wind_speed_10m_mean,wind_direction_10m_dominant';
var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
var DIRS = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
var WX = '/common/wx_';

function num(value, fallback) {
  var n = Number(value);
  return isFinite(n) ? n : fallback;
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function hmNow() {
  try {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  } catch (err) {
    return '--:--';
  }
}

function timePart(dateTime) {
  var s = String(dateTime || '');
  if (s.length >= 16) {
    return s.substring(11, 16);
  }
  return '--:--';
}

function buildUrl(city) {
  var lat = Number(city.lat).toFixed(2);
  var lng = Number(city.lng).toFixed(2);
  return API + '?latitude=' + lat + '&longitude=' + lng +
    '&current=' + CURRENT + '&hourly=' + HOURLY + '&daily=' + DAILY +
    '&timezone=Asia%2FShanghai&forecast_days=7&temporal_resolution=hourly_3';
}

/** 城市列表轻量当前天气请求（仅 current，响应体极小）。 */
function buildCurrentUrl(city) {
  var lat = Number(city.lat).toFixed(2);
  var lng = Number(city.lng).toFixed(2);
  return API + '?latitude=' + lat + '&longitude=' + lng +
    '&current=' + CURRENT_LITE + '&timezone=Asia%2FShanghai';
}

/** 多城市单次批量当前天气请求：Open-Meteo 多坐标返回 JSON 数组，顺序与坐标一致。 */
function buildBatchCurrentUrl(cities) {
  if (!cities || !cities.length) {
    return '';
  }
  if (cities.length === 1) {
    return buildCurrentUrl(cities[0]);
  }
  var lats = [];
  var lngs = [];
  for (var i = 0; i < cities.length; i += 1) {
    lats.push(Number(cities[i].lat).toFixed(2));
    lngs.push(Number(cities[i].lng).toFixed(2));
  }
  return API + '?latitude=' + lats.join(',') + '&longitude=' + lngs.join(',') +
    '&current=' + CURRENT_LITE + '&timezone=Asia%2FShanghai';
}

function parseCurrentObject(data) {
  var cur = data && data.current ? data.current : null;
  if (!cur) {
    return null;
  }
  var temp = Number(cur.temperature_2m);
  if (!isFinite(temp)) {
    return null;
  }
  var code = num(cur.weather_code, 3);
  var isDay = num(cur.is_day, 1) !== 0;
  var meta = metaOf(code, isDay);
  return { ok: true, temp: temp, iconPath: meta.path, text: meta.text };
}

/** 解析轻量当前天气：{ ok, temp, iconPath, text }；失败返回 null。 */
function parseCurrent(text) {
  var data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  return parseCurrentObject(data);
}

/** 解析批量当前天气：兼容单对象/数组，返回与请求坐标顺序对应的数组（异常项为 null）。 */
function parseCurrentBatch(text, count) {
  var data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  var list = Object.prototype.toString.call(data) === '[object Array]' ? data : [data];
  var limit = Number(count);
  if (!isFinite(limit) || limit < 0) {
    limit = list.length;
  }
  if (limit > list.length) {
    limit = list.length;
  }
  var out = [];
  for (var i = 0; i < limit; i += 1) {
    out.push(parseCurrentObject(list[i]));
  }
  return out;
}

/**
 * WMO 天气代码 → 中文短文案 + 自绘图标键。
 * 文案最长 4 个汉字，保证 7 日列表单行显示。
 */
function metaOf(code, isDay) {
  var c = Math.round(num(code, 3));
  var day = isDay !== false && isDay !== 0;
  var text = '多云';
  var icon = day ? 'partly' : 'partly_night';
  if (c === 0) {
    text = '晴';
    icon = day ? 'sun' : 'moon';
  } else if (c === 1) {
    text = '晴间多云';
    icon = day ? 'partly' : 'partly_night';
  } else if (c === 2) {
    text = '多云';
    icon = day ? 'partly' : 'partly_night';
  } else if (c === 3) {
    text = '阴';
    icon = 'cloudy';
  } else if (c === 45 || c === 48) {
    text = '雾';
    icon = 'fog';
  } else if (c >= 51 && c <= 55) {
    text = '毛毛雨';
    icon = 'drizzle';
  } else if (c === 56 || c === 57 || c === 66 || c === 67) {
    text = '冻雨';
    icon = 'sleet';
  } else if (c === 61) {
    text = '小雨';
    icon = 'rain';
  } else if (c === 63) {
    text = '中雨';
    icon = 'rain';
  } else if (c === 65) {
    text = '大雨';
    icon = 'heavy_rain';
  } else if (c >= 71 && c <= 75) {
    text = c === 71 ? '小雪' : (c === 73 ? '中雪' : '大雪');
    icon = 'snow';
  } else if (c === 77) {
    text = '米雪';
    icon = 'snow';
  } else if (c === 80) {
    text = '阵雨';
    icon = 'rain';
  } else if (c === 81) {
    text = '中阵雨';
    icon = 'rain';
  } else if (c === 82) {
    text = '强阵雨';
    icon = 'heavy_rain';
  } else if (c === 85 || c === 86) {
    text = '阵雪';
    icon = 'snow';
  } else if (c === 95) {
    text = '雷阵雨';
    icon = 'thunder';
  } else if (c === 96 || c === 99) {
    text = '雷雨冰雹';
    icon = 'thunder';
  }
  return { text: text, icon: icon, path: WX + icon + '.png' };
}

function windDirName(deg) {
  var d = num(deg, 0) % 360;
  if (d < 0) {
    d += 360;
  }
  var idx = Math.round(d / 45) % 8;
  return DIRS[idx];
}

function uvLevel(uv) {
  var v = num(uv, 0);
  if (v < 3) {
    return '低';
  }
  if (v < 6) {
    return '中等';
  }
  if (v < 8) {
    return '高';
  }
  if (v < 11) {
    return '很高';
  }
  return '极高';
}

function weekdayOf(dateStr) {
  var p = String(dateStr || '').split('-');
  if (p.length < 3) {
    return '';
  }
  try {
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    var w = d.getDay();
    if (w >= 0 && w <= 6) {
      return WEEK[w];
    }
  } catch (err) {
    /* ignore */
  }
  return '';
}

function dayLabel(dateStr, index) {
  if (index === 0) {
    return '今天';
  }
  if (index === 1) {
    return '明天';
  }
  var w = weekdayOf(dateStr);
  return w || ('第' + (index + 1) + '天');
}

function dateShort(dateStr) {
  var p = String(dateStr || '').split('-');
  if (p.length < 3) {
    return '--/--';
  }
  return Number(p[1]) + '/' + Number(p[2]);
}

function detailTitle(dateStr) {
  var w = weekdayOf(dateStr);
  return (w ? w + ' ' : '') + dateShort(dateStr);
}

function hasVal(v) {
  return v !== undefined && v !== null && v !== '';
}

/**
 * 解析 Open-Meteo JSON 文本；结构不完整返回 null。
 * 同时兼容 v1.0.2 精简请求（hourly_3 + daily 聚合）与旧版逐时字段 fixture。
 */
function parse(text) {
  var data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  if (!data || !data.current || !data.daily || !data.daily.time || !data.daily.time.length) {
    return null;
  }
  var cur = data.current;
  var daily = data.daily;
  var hourly = data.hourly || {};
  var times = daily.time;
  var ht = hourly.time || [];
  var hTemp = hourly.temperature_2m || [];
  var hCode = hourly.weather_code || [];
  var hPop = hourly.precipitation_probability || [];
  var hHum = hourly.relative_humidity_2m || [];
  var hWind = hourly.wind_speed_10m || [];
  var hDir = hourly.wind_direction_10m || [];
  var hPress = hourly.surface_pressure || [];
  var dCode = daily.weather_code || [];
  var dMax = daily.temperature_2m_max || [];
  var dMin = daily.temperature_2m_min || [];
  var dFeelsMax = daily.apparent_temperature_max || [];
  var dFeelsMin = daily.apparent_temperature_min || [];
  var dSunrise = daily.sunrise || [];
  var dSunset = daily.sunset || [];
  var dPrecip = daily.precipitation_sum || [];
  var dPop = daily.precipitation_probability_max || [];
  var dWind = daily.wind_speed_10m_max || [];
  var dUv = daily.uv_index_max || [];
  var dHumMax = daily.relative_humidity_2m_max || [];
  var dHumMin = daily.relative_humidity_2m_min || [];
  var dPress = daily.surface_pressure_mean || [];
  var dWindAvg = daily.wind_speed_10m_mean || [];
  var dWindDir = daily.wind_direction_10m_dominant || [];

  var curDay = Math.round(num(cur.is_day, 1)) === 1;
  var curMeta = metaOf(cur.weather_code, curDay);
  var current = {
    temp: num(cur.temperature_2m, 0),
    feels: num(cur.apparent_temperature, num(cur.temperature_2m, 0)),
    humidity: Math.round(num(cur.relative_humidity_2m, 0)),
    isDay: curDay,
    precip: Math.round(num(cur.precipitation, 0) * 10) / 10,
    code: Math.round(num(cur.weather_code, 3)),
    pressure: Math.round(num(cur.surface_pressure, 0)),
    wind: Math.round(num(cur.wind_speed_10m, 0)),
    windDir: Math.round(num(cur.wind_direction_10m, 0)),
    windDirName: windDirName(cur.wind_direction_10m),
    text: curMeta.text,
    iconPath: curMeta.path,
    time: String(cur.time || '')
  };

  // 按日期收集每 3 小时的逐时点：hourly_3 每个日 8 点；旧版 24 小时数据自动只取 00/03/.../21。
  var hoursByDate = {};
  for (var q = 0; q < ht.length; q += 1) {
    var hts = String(ht[q] || '');
    if (hts.length < 16) {
      continue;
    }
    var hhq = parseInt(hts.substring(11, 13), 10);
    if (isNaN(hhq) || hhq % 3 !== 0) {
      continue;
    }
    var hdate = hts.substring(0, 10);
    var bucket = hoursByDate[hdate];
    if (!bucket) {
      bucket = [];
      hoursByDate[hdate] = bucket;
    }
    if (bucket.length >= 8) {
      continue;
    }
    var hc = Math.round(num(hCode[q], 3));
    var hm = metaOf(hc, hhq >= 6 && hhq < 19);
    bucket.push({
      time: hts.substring(11, 16),
      temp: num(hTemp[q], 0),
      pop: Math.round(num(hPop[q], 0)),
      code: hc,
      text: hm.text,
      iconPath: hm.path
    });
  }

  var days = [];
  var count = times.length > 7 ? 7 : times.length;
  for (var i = 0; i < count; i += 1) {
    var base = i * 24;
    var code = Math.round(num(dCode[i], 3));
    var dm = metaOf(code, true);
    var hours = hoursByDate[String(times[i])] || [];

    var useHum = hasVal(dHumMin[i]) && hasVal(dHumMax[i]);
    var usePress = hasVal(dPress[i]) && num(dPress[i], -1) > 0;
    var useWind = hasVal(dWindAvg[i]);
    var useDir = hasVal(dWindDir[i]);
    var humMin = useHum ? Math.round(num(dHumMin[i], 0)) : 0;
    var humMax = useHum ? Math.round(num(dHumMax[i], humMin)) : 0;
    if (humMin > humMax) {
      var humSwap = humMin;
      humMin = humMax;
      humMax = humSwap;
    }
    var press = usePress ? Math.round(num(dPress[i], 0)) : current.pressure;
    var windAvg = useWind ? Math.round(num(dWindAvg[i], 0)) : 0;
    var dirDeg = useDir ? num(dWindDir[i], current.windDir) : current.windDir;

    // 旧版响应无 daily 聚合字段时，回退到逐时数组计算（兼容历史 fixture）。
    if (!useHum || !usePress || !useWind || !useDir) {
      var fHumMin = 100;
      var fHumMax = 0;
      var pressSum = 0;
      var pressCount = 0;
      var windSum = 0;
      var windCount = 0;
      for (var j = 0; j < 24; j += 1) {
        var hi = base + j;
        if (hi < hWind.length) {
          var wv = num(hWind[hi], -1);
          if (wv >= 0) {
            windSum += wv;
            windCount += 1;
          }
        }
        if (hi < hHum.length) {
          var hv = num(hHum[hi], -1);
          if (hv >= 0) {
            if (hv < fHumMin) {
              fHumMin = hv;
            }
            if (hv > fHumMax) {
              fHumMax = hv;
            }
          }
        }
        if (hi < hPress.length) {
          var pv = num(hPress[hi], -1);
          if (pv > 0) {
            pressSum += pv;
            pressCount += 1;
          }
        }
      }
      if (!useHum) {
        if (fHumMin > fHumMax) {
          fHumMin = 0;
          fHumMax = 0;
        }
        humMin = Math.round(fHumMin);
        humMax = Math.round(fHumMax);
      }
      if (!usePress) {
        press = pressCount > 0 ? Math.round(pressSum / pressCount) : current.pressure;
      }
      if (!useWind) {
        windAvg = windCount > 0 ? Math.round(windSum / windCount) : 0;
      }
      if (!useDir) {
        var midIdx = base + 12;
        dirDeg = midIdx < hDir.length ? num(hDir[midIdx], current.windDir) : current.windDir;
      }
    }
    days.push({
      date: String(times[i]),
      code: code,
      text: dm.text,
      iconPath: dm.path,
      tmax: num(dMax[i], 0),
      tmin: num(dMin[i], 0),
      feelsMax: num(dFeelsMax[i], num(dMax[i], 0)),
      feelsMin: num(dFeelsMin[i], num(dMin[i], 0)),
      sunrise: timePart(dSunrise[i]),
      sunset: timePart(dSunset[i]),
      precip: Math.round(num(dPrecip[i], 0) * 10) / 10,
      pop: Math.round(num(dPop[i], 0)),
      windAvg: windAvg,
      windMax: Math.round(num(dWind[i], 0)),
      windDir: Math.round(dirDeg),
      windDirName: windDirName(dirDeg),
      uv: num(dUv[i], 0),
      humMin: humMin,
      humMax: humMax,
      pressure: press,
      hours: hours
    });
  }
  if (!days.length) {
    return null;
  }
  return { ok: true, current: current, days: days, updatedAt: hmNow() };
}

/* --------------------- 完整预报紧凑持久化（跨页秒开缓存） --------------------- */
/* 编码：1|city|ts|updatedAt|curTime|cur9字段;day(18字段，末列 hours 用 ^ 连接，每 hour time,temp,pop,code) */

function r1(v) {
  return Math.round(num(v, 0) * 10) / 10;
}

function encodeCache(cityName, data, ts) {
  if (!cityName || !data || !data.current || !data.days || !data.days.length) {
    return '';
  }
  var cur = data.current;
  var head = [
    '1', cityName, String(Number(ts) || 0), data.updatedAt || '--:--', cur.time || '',
    r1(cur.temp), r1(cur.feels), Math.round(num(cur.humidity, 0)), cur.isDay === false ? '0' : '1',
    r1(cur.precip), Math.round(num(cur.code, 3)), Math.round(num(cur.pressure, 0)),
    Math.round(num(cur.wind, 0)), Math.round(num(cur.windDir, 0))
  ];
  var days = [];
  var dayLimit = data.days.length > 7 ? 7 : data.days.length;
  for (var i = 0; i < dayLimit; i += 1) {
    var d = data.days[i];
    var hs = [];
    var hours = d.hours || [];
    var hLimit = hours.length > 8 ? 8 : hours.length;
    for (var j = 0; j < hLimit; j += 1) {
      var h = hours[j];
      hs.push(h.time + ',' + r1(h.temp) + ',' + Math.round(num(h.pop, 0)) + ',' + Math.round(num(h.code, 3)));
    }
    days.push([
      d.date, Math.round(num(d.code, 3)), r1(d.tmax), r1(d.tmin), r1(d.feelsMax), r1(d.feelsMin), d.sunrise, d.sunset,
      r1(d.precip), Math.round(num(d.pop, 0)), Math.round(num(d.windAvg, 0)), Math.round(num(d.windMax, 0)),
      Math.round(num(d.windDir, 0)), num(d.uv, 0), Math.round(num(d.humMin, 0)), Math.round(num(d.humMax, 0)),
      Math.round(num(d.pressure, 0)),
      hs.join('^')
    ].join('|'));
  }
  return head.join('|') + ';' + days.join(';');
}

function decodeCache(raw) {
  var text = String(raw || '');
  if (!text || text.substring(0, 2) !== '1|') {
    return null;
  }
  var parts = text.split(';');
  var top = parts[0].split('|');
  if (top.length < 14 || top[0] !== '1' || !top[1]) {
    return null;
  }
  var ts = Number(top[2]);
  if (!isFinite(ts)) {
    ts = 0;
  }
  var isDay = top[8] !== '0';
  var code = Math.round(num(top[10], 3));
  var meta = metaOf(code, isDay);
  var current = {
    temp: num(top[5], 0),
    feels: num(top[6], num(top[5], 0)),
    humidity: Math.round(num(top[7], 0)),
    isDay: isDay,
    precip: num(top[9], 0),
    code: code,
    pressure: Math.round(num(top[11], 0)),
    wind: Math.round(num(top[12], 0)),
    windDir: Math.round(num(top[13], 0)),
    windDirName: windDirName(top[13]),
    text: meta.text,
    iconPath: meta.path,
    time: top[4] || ''
  };
  var days = [];
  for (var i = 1; i < parts.length; i += 1) {
    var f = parts[i].split('|');
    if (f.length < 18 || !f[0]) {
      continue;
    }
    var dCode = Math.round(num(f[1], 3));
    var dm = metaOf(dCode, true);
    var hours = [];
    if (f[17]) {
      var hs = f[17].split('^');
      for (var j = 0; j < hs.length; j += 1) {
        var hf = hs[j].split(',');
        if (hf.length < 4) {
          continue;
        }
        var label = hf[0] || '--:--';
        var hh = parseInt(label.substring(0, 2), 10);
        if (isNaN(hh)) {
          hh = 12;
        }
        var hc = Math.round(num(hf[3], dCode));
        var hm = metaOf(hc, hh >= 6 && hh < 19);
        hours.push({
          time: label,
          temp: num(hf[1], 0),
          pop: Math.round(num(hf[2], 0)),
          code: hc,
          text: hm.text,
          iconPath: hm.path
        });
      }
    }
    var dir = num(f[12], 0);
    days.push({
      date: f[0],
      code: dCode,
      text: dm.text,
      iconPath: dm.path,
      tmax: num(f[2], 0),
      tmin: num(f[3], 0),
      feelsMax: num(f[4], num(f[2], 0)),
      feelsMin: num(f[5], num(f[3], 0)),
      sunrise: f[6] || '--:--',
      sunset: f[7] || '--:--',
      precip: num(f[8], 0),
      pop: Math.round(num(f[9], 0)),
      windAvg: Math.round(num(f[10], 0)),
      windMax: Math.round(num(f[11], 0)),
      windDir: Math.round(dir),
      windDirName: windDirName(dir),
      uv: num(f[13], 0),
      humMin: Math.round(num(f[14], 0)),
      humMax: Math.round(num(f[15], 0)),
      pressure: Math.round(num(f[16], 0)),
      hours: hours
    });
  }
  if (!days.length) {
    return null;
  }
  return {
    city: top[1],
    ts: ts,
    data: { ok: true, current: current, days: days, updatedAt: top[3] || '--:--' }
  };
}

/* ----------------------------- 展示格式化 ----------------------------- */

function toUnit(v, unit) {
  var n = num(v, 0);
  return unit === 'f' ? n * 9 / 5 + 32 : n;
}

function fmtTemp(v, unit) {
  return Math.round(toUnit(v, unit)) + '°';
}

function fmtTempRange(tmax, tmin, unit) {
  return fmtTemp(tmax, unit) + '/' + fmtTemp(tmin, unit);
}

function fmtPrecip(mm) {
  var v = Math.round(num(mm, 0) * 10) / 10;
  return v.toFixed(1) + ' mm';
}

function fmtUv(uv) {
  var v = Math.round(num(uv, 0) * 10) / 10;
  var shown = v === Math.round(v) ? String(Math.round(v)) : String(v);
  return shown + ' ' + uvLevel(v);
}

export default {
  API: API,
  buildUrl: buildUrl,
  buildCurrentUrl: buildCurrentUrl,
  buildBatchCurrentUrl: buildBatchCurrentUrl,
  parseCurrent: parseCurrent,
  parseCurrentBatch: parseCurrentBatch,
  encodeCache: encodeCache,
  decodeCache: decodeCache,
  hmNow: hmNow,
  metaOf: metaOf,
  windDirName: windDirName,
  uvLevel: uvLevel,
  weekdayOf: weekdayOf,
  dayLabel: dayLabel,
  dateShort: dateShort,
  detailTitle: detailTitle,
  parse: parse,
  fmtTemp: fmtTemp,
  fmtTempRange: fmtTempRange,
  fmtPrecip: fmtPrecip,
  fmtUv: fmtUv
};