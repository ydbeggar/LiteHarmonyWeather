/**
 * 轻鸿天气 · 天气数据层
 * 数据源：Open-Meteo Forecast API（无需密钥，全球覆盖，支持当前/逐时/7 日与多日详细指标）
 *   https://api.open-meteo.com/v1/forecast
 * 输出结构（parse 后）：
 *   { ok, current:{...}, days:[{date, code, text, iconPath, tmax, tmin, feelsMax, feelsMin,
 *     sunrise, sunset, precip, pop, windMax, windDir, windDirName, uv, humMin, humMax,
 *     pressure, hours:[{time,temp,pop,text,iconPath}] x 8}] x 7 }
 * 纯 ES5、零正则字面量（Lite JS 引擎限制）。
 */

var API = 'https://api.open-meteo.com/v1/forecast';
var CURRENT = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m';
var CURRENT_LITE = 'temperature_2m,weather_code,is_day';
var HOURLY = 'temperature_2m,weather_code,precipitation_probability,relative_humidity_2m,wind_speed_10m,wind_direction_10m,surface_pressure';
var DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,uv_index_max';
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
    '&timezone=Asia%2FShanghai&forecast_days=7';
}

/** 城市列表轻量当前天气请求（仅 current，响应体极小）。 */
function buildCurrentUrl(city) {
  var lat = Number(city.lat).toFixed(2);
  var lng = Number(city.lng).toFixed(2);
  return API + '?latitude=' + lat + '&longitude=' + lng +
    '&current=' + CURRENT_LITE + '&timezone=Asia%2FShanghai';
}

/** 解析轻量当前天气：{ ok, temp, iconPath, text }；失败返回 null。 */
function parseCurrent(text) {
  var data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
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

/**
 * 解析 Open-Meteo JSON 文本；结构不完整返回 null。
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

  var days = [];
  var count = times.length > 7 ? 7 : times.length;
  for (var i = 0; i < count; i += 1) {
    var base = i * 24;
    var code = Math.round(num(dCode[i], 3));
    var dm = metaOf(code, true);
    // 逐时（每 3 小时 1 条，共 8 条）
    var hours = [];
    for (var k = 0; k < 8; k += 1) {
      var idx = base + k * 3;
      if (idx < ht.length) {
        var label = timePart(ht[idx]);
        var hh = parseInt(label.substring(0, 2), 10);
        if (isNaN(hh)) {
          hh = 12;
        }
        var hc = Math.round(num(hCode[idx], code));
        var hm = metaOf(hc, hh >= 6 && hh < 19);
        hours.push({
          time: label,
          temp: num(hTemp[idx], 0),
          pop: Math.round(num(hPop[idx], 0)),
          code: hc,
          text: hm.text,
          iconPath: hm.path
        });
      }
    }
    // 当日湿度范围、平均气压、正午风向
    var humMin = 100;
    var humMax = 0;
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
          if (hv < humMin) {
            humMin = hv;
          }
          if (hv > humMax) {
            humMax = hv;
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
    if (humMin > humMax) {
      humMin = 0;
      humMax = 0;
    }
    var press = pressCount > 0 ? Math.round(pressSum / pressCount) : current.pressure;
    var midIdx = base + 12;
    var dirDeg = midIdx < hDir.length ? num(hDir[midIdx], current.windDir) : current.windDir;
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
      windAvg: windCount > 0 ? Math.round(windSum / windCount) : 0,
      windMax: Math.round(num(dWind[i], 0)),
      windDir: Math.round(dirDeg),
      windDirName: windDirName(dirDeg),
      uv: num(dUv[i], 0),
      humMin: Math.round(humMin),
      humMax: Math.round(humMax),
      pressure: press,
      hours: hours
    });
  }
  if (!days.length) {
    return null;
  }
  return { ok: true, current: current, days: days, updatedAt: hmNow() };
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
  parseCurrent: parseCurrent,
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