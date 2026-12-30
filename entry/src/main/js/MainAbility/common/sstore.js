/**
 * 轻量基础持久化（供 session.js / store.js 共用，避免非天气页经 session 拖入 weather.js）：
 * - @system.storage 只保存 <110B 极小键：wx_active_v1 / wx_unit_v1 / wx_keep_on_v1 / wx_detail_v1；
 * - @system.file（经 fsq 全局串行队列）保存 cities.txt 城市列表（约 200–300B）；
 *   同时兼容旧 storage 短键 wx_cities_v1 的只读回退。
 * 纯 ES5、零正则字面量。
 */
import storage from '@system.storage';
import fsq from './fsq.js';

var DIR = fsq.DIR;
var F_CITIES = DIR + '/cities.txt';
var KEY_CITIES_LEGACY = 'wx_cities_v1';
var KEY_ACTIVE = 'wx_active_v1';
var KEY_UNIT = 'wx_unit_v1';
var KEY_KEEP_ON = 'wx_keep_on_v1';
var KEY_DETAIL = 'wx_detail_v1';

var READ_TIMEOUT_MS = 600;
var STORAGE_VALUE_MAX = 110;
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
  var v = String(value == null ? '' : value);
  if (fsq.u8(v) > STORAGE_VALUE_MAX) {
    if (done) {
      done(false);
    }
    return;
  }
  try {
    storage.set({
      key: key,
      value: v,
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

function encodeCities(cities) {
  var parts = [];
  for (var i = 0; i < cities.length; i += 1) {
    var c = cities[i];
    parts.push(c.name + '|' + (c.prov || '') + '|' + (c.py || '') + '|' +
      Number(c.lat).toFixed(2) + '|' + Number(c.lng).toFixed(2));
  }
  return parts.join(';');
}

function saveCities(cities, done) {
  fsq.wr(F_CITIES, encodeCities(cities), done);
}

function load(done) {
  var box = {};
  var left = 4;
  function step() {
    left -= 1;
    if (left > 0) {
      return;
    }
    var cities = parseCities(box.citiesRaw || '');
    var active = box.active || '';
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
      unit: box.unit === 'f' ? 'f' : 'c',
      keepOn: box.keepOn !== '0'
    });
  }
  fsq.rd(F_CITIES, function (text) {
    if (text) {
      box.citiesRaw = text;
      step();
      return;
    }
    get(KEY_CITIES_LEGACY, '', function (legacy) {
      box.citiesRaw = legacy || DEFAULT_RAW;
      step();
    });
  });
  get(KEY_ACTIVE, '', function (v) { box.active = v; step(); });
  get(KEY_UNIT, 'c', function (v) { box.unit = v; step(); });
  get(KEY_KEEP_ON, '1', function (v) { box.keepOn = v; step(); });
}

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

export default {
  MAX_CITIES: MAX_CITIES,
  F_CITIES: F_CITIES,
  get: get,
  set: set,
  load: load,
  parseCities: parseCities,
  encodeCities: encodeCities,
  parseLine: parseLine,
  saveCities: saveCities,
  saveActive: function (name, done) {
    set(KEY_ACTIVE, name || '', done);
  },
  saveUnit: function (unit, done) {
    set(KEY_UNIT, unit === 'f' ? 'f' : 'c', done);
  },
  saveKeepOn: function (on, done) {
    set(KEY_KEEP_ON, on === true ? '1' : '0', done);
  },
  saveDetail: saveDetail,
  parseDetail: parseDetail,
  loadDetail: loadDetail,
  defaultCities: function () {
    return parseCities(DEFAULT_RAW);
  }
};
