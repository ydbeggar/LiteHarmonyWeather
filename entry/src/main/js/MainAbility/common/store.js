/**
 * 本地持久化：已添加城市、当前城市、温度单位、屏幕常亮。
 * 城市以紧凑单串保存（name|prov|py|lat|lng;...），不使用 JSON 嵌套，减少读写体积。
 * storage.get 在个别运行环境（如模拟器）不回调时 600ms 超时回退默认值。
 */
import storage from '@system.storage';

var KEY_CITIES = 'wx_cities_v1';
var KEY_ACTIVE = 'wx_active_v1';
var KEY_UNIT = 'wx_unit_v1';
var KEY_KEEP_ON = 'wx_keep_on_v1';
var KEY_SUMMARIES = 'wx_wsum_v1';
var KEY_DETAIL = 'wx_detail_v1';
var KEY_WCACHE = 'wx_wcache_v1';
var READ_TIMEOUT_MS = 600;
var MAX_CITIES = 8;

var DEFAULT_RAW = '北京|北京|beijing|39.90|116.41;上海|上海|shanghai|31.23|121.47;广州|广东|guangzhou|23.13|113.28';

function get(key, fallback, done) {
  var finished = false;
  var timer = 0;
  function complete(value) {
    if (finished) {
      return;
    }
    finished = true;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    done(value);
  }
  try {
    storage.get({
      key: key,
      default: fallback,
      success: function (value) {
        complete(typeof value === 'string' ? value : fallback);
      },
      fail: function () {
        complete(fallback);
      }
    });
    if (!finished) {
      timer = setTimeout(function () {
        timer = 0;
        complete(fallback);
      }, READ_TIMEOUT_MS);
    }
  } catch (err) {
    complete(fallback);
  }
}

function set(key, value, done) {
  try {
    storage.set({
      key: key,
      value: value,
      success: function () {
        if (done) {
          done(true);
        }
      },
      fail: function () {
        if (done) {
          done(false);
        }
      }
    });
  } catch (err) {
    if (done) {
      done(false);
    }
  }
}

function parseLine(line) {
  if (!line) {
    return null;
  }
  var f = String(line).split('|');
  if (f.length < 5) {
    return null;
  }
  var lat = parseFloat(f[3]);
  var lng = parseFloat(f[4]);
  if (!isFinite(lat) || !isFinite(lng)) {
    return null;
  }
  return {
    name: f[0],
    prov: f[1],
    py: f[2],
    lat: lat,
    lng: lng,
    key: f[0]
  };
}

function parseCities(raw) {
  var out = [];
  var seen = {};
  var parts = String(raw || '').split(';');
  for (var i = 0; i < parts.length; i += 1) {
    var c = parseLine(parts[i]);
    if (!c || seen[c.name]) {
      continue;
    }
    if (out.length >= MAX_CITIES) {
      break;
    }
    seen[c.name] = true;
    out.push(c);
  }
  return out.length ? out : parseCities(DEFAULT_RAW);
}

function cityLine(c) {
  return c.name + '|' + (c.prov || '') + '|' + (c.py || '') + '|' + Number(c.lat).toFixed(2) + '|' + Number(c.lng).toFixed(2);
}

function encodeCities(cities) {
  var parts = [];
  for (var i = 0; i < cities.length; i += 1) {
    parts.push(cityLine(cities[i]));
  }
  return parts.join(';');
}

/* --------------------- 天气摘要（跨页城市列表用） --------------------- */
/* 编码：name|temp|iconPath|updatedAt|ts;...  仅保存当前温度与图标，体积极小。 */

function parseSummaries(raw) {
  var out = {};
  var parts = String(raw || '').split(';');
  for (var i = 0; i < parts.length; i += 1) {
    var line = parts[i];
    if (!line) {
      continue;
    }
    var f = String(line).split('|');
    if (f.length < 5 || !f[0]) {
      continue;
    }
    var temp = parseFloat(f[1]);
    var ts = parseFloat(f[4]);
    if (!isFinite(temp)) {
      continue;
    }
    out[f[0]] = {
      temp: temp,
      iconPath: f[2] || '',
      updatedAt: f[3] || '',
      ts: isFinite(ts) ? ts : 0
    };
  }
  return out;
}

function encodeSummaries(map) {
  var parts = [];
  for (var name in map) {
    if (!Object.prototype.hasOwnProperty.call(map, name)) {
      continue;
    }
    var s = map[name];
    if (!s || !isFinite(Number(s.temp))) {
      continue;
    }
    parts.push(name + '|' + Number(s.temp).toFixed(1) + '|' + (s.iconPath || '') + '|' +
      (s.updatedAt || '') + '|' + String(Number(s.ts) || 0));
  }
  return parts.join(';');
}

function loadSummaries(done) {
  get(KEY_SUMMARIES, '', function (raw) {
    if (typeof done === 'function') {
      done(parseSummaries(raw));
    }
  });
}

function trimSummaries(map) {
  // 最多保留 12 条摘要，超出时丢弃最旧条目
  var names = [];
  for (var key in map) {
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      names.push(key);
    }
  }
  while (names.length > 12) {
    var oldest = names[0];
    for (var i = 1; i < names.length; i += 1) {
      if ((map[names[i]].ts || 0) < (map[oldest].ts || 0)) {
        oldest = names[i];
      }
    }
    delete map[oldest];
    var rest = [];
    for (var j = 0; j < names.length; j += 1) {
      if (names[j] !== oldest) {
        rest.push(names[j]);
      }
    }
    names = rest;
  }
}

/** 一次读写合并多条摘要（城市页批量刷新时减少 @system.storage 调用）。 */
function mergeSummaries(items, done) {
  if (!items || !items.length) {
    if (typeof done === 'function') {
      done(false);
    }
    return;
  }
  get(KEY_SUMMARIES, '', function (raw) {
    var map = parseSummaries(raw);
    var changed = false;
    for (var k = 0; k < items.length; k += 1) {
      var it = items[k];
      if (!it || !it.name || !isFinite(Number(it.temp))) {
        continue;
      }
      map[it.name] = {
        temp: Number(it.temp),
        iconPath: it.iconPath || '',
        updatedAt: it.updatedAt || '',
        ts: Number(it.ts) || 0
      };
      changed = true;
    }
    if (!changed) {
      if (typeof done === 'function') {
        done(false);
      }
      return;
    }
    trimSummaries(map);
    set(KEY_SUMMARIES, encodeSummaries(map), done);
  });
}

function mergeSummary(name, temp, iconPath, updatedAt, ts, done) {
  mergeSummaries([{
    name: name,
    temp: temp,
    iconPath: iconPath,
    updatedAt: updatedAt,
    ts: ts
  }], done);
}

/* --------------------- 详情页交接（城市 + 日索引） --------------------- */

function saveDetail(city, day, done) {
  var d = Number(day);
  if (!isFinite(d) || d < 0) {
    d = 0;
  }
  set(KEY_DETAIL, String(city || '') + '|' + String(Math.floor(d)), done);
}

function parseDetail(raw) {
  var s = String(raw || '');
  if (!s) {
    return null;
  }
  var idx = s.lastIndexOf('|');
  if (idx <= 0) {
    return null;
  }
  var city = s.substring(0, idx);
  var day = parseInt(s.substring(idx + 1), 10);
  if (!city || isNaN(day) || day < 0) {
    return null;
  }
  return { city: city, day: day };
}

function loadDetail(done) {
  get(KEY_DETAIL, '', function (raw) {
    if (typeof done === 'function') {
      done(parseDetail(raw));
    }
  });
}

/* --------------------- 完整预报缓存（首页/详情跨页秒开） --------------------- */

function loadWeatherCache(done) {
  get(KEY_WCACHE, '', function (raw) {
    if (typeof done === 'function') {
      done(typeof raw === 'string' ? raw : '');
    }
  });
}

function saveWeatherCache(raw, done) {
  var text = typeof raw === 'string' ? raw : '';
  if (!text || text.length > 12000) {
    if (typeof done === 'function') {
      done(false);
    }
    return;
  }
  set(KEY_WCACHE, text, done);
}

function load(done) {
  get(KEY_CITIES, DEFAULT_RAW, function (rawCities) {
    get(KEY_ACTIVE, '', function (rawActive) {
      get(KEY_UNIT, 'c', function (rawUnit) {
        get(KEY_KEEP_ON, '1', function (rawKeepOn) {
          var cities = parseCities(rawCities);
          var active = typeof rawActive === 'string' ? rawActive : '';
          var exists = false;
          for (var i = 0; i < cities.length; i += 1) {
            if (cities[i].name === active) {
              exists = true;
              break;
            }
          }
          if (!exists) {
            active = cities[0].name;
          }
          done({
            cities: cities,
            active: active,
            unit: rawUnit === 'f' ? 'f' : 'c',
            keepOn: rawKeepOn !== '0'
          });
        });
      });
    });
  });
}

export default {
  MAX_CITIES: MAX_CITIES,
  load: load,
  parseCities: parseCities,
  encodeCities: encodeCities,
  parseLine: parseLine,
  saveCities: function (cities, done) {
    set(KEY_CITIES, encodeCities(cities), done);
  },
  saveActive: function (name, done) {
    set(KEY_ACTIVE, name || '', done);
  },
  saveUnit: function (unit, done) {
    set(KEY_UNIT, unit === 'f' ? 'f' : 'c', done);
  },
  saveKeepOn: function (on, done) {
    set(KEY_KEEP_ON, on === true ? '1' : '0', done);
  },
  parseSummaries: parseSummaries,
  encodeSummaries: encodeSummaries,
  loadSummaries: loadSummaries,
  mergeSummary: mergeSummary,
  mergeSummaries: mergeSummaries,
  loadWeatherCache: loadWeatherCache,
  saveWeatherCache: saveWeatherCache,
  parseDetail: parseDetail,
  saveDetail: saveDetail,
  loadDetail: loadDetail,
  defaultCities: function () {
    return parseCities(DEFAULT_RAW);
  }
};