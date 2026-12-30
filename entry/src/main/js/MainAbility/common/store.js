/**
 * 天气持久化（v1.0.3 文件缓存版）：
 * 基础配置与城市列表委托给轻量 common/sstore.js（@system.storage 单值强制 <110B）；
 * 天气摘要与每城完整预报存 @system.file（全部经 fsq 全局严格串行队列）：
 *     internal://app/wx/sum.txt          各城当前温度/图标摘要汇总（≤12 条，约 200–500B）
 *     internal://app/wx/w_<hash>.txt     单个城市 7 日完整预报紧凑串（约 1.4KB，硬预算 ≤3600B）
 *   按需单文件读取，不把多城完整预报同时读入内存；断网/未连手机可直接查看缓存。
 * 纯 ES5、零正则字面量。
 */
import fsq from './fsq.js';
import Weather from './weather.js';
import SStore from './sstore.js';

var DIR = fsq.DIR;
var F_SUM = DIR + '/sum.txt';
var KEY_SUM_LEGACY = 'wx_wsum_v1';
var MAX_SUMMARIES = 12;

function hash36(str) {
  var h = 0;
  var s = String(str || '');
  for (var i = 0; i < s.length; i += 1) {
    h = (h * 131 + s.charCodeAt(i)) % 2147483647;
  }
  return h.toString(36);
}

function cityFileUri(name) {
  return DIR + '/w_' + hash36(name) + '.txt';
}

/* --------------------- 天气摘要（文件 sum.txt） --------------------- */
/* 编码：name|temp|iconPath|updatedAt|ts;... 仅存当前温度与图标，8 城约 300B。 */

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

function trimSummaries(map) {
  var names = [];
  for (var key in map) {
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      names.push(key);
    }
  }
  while (names.length > MAX_SUMMARIES) {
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

var _sumMap = null;
var _sumLoading = false;
var _sumCbs = [];

function copySummaries(map) {
  var out = {};
  for (var k in map) {
    if (Object.prototype.hasOwnProperty.call(map, k) && map[k]) {
      out[k] = {
        temp: map[k].temp,
        iconPath: map[k].iconPath,
        updatedAt: map[k].updatedAt,
        ts: map[k].ts
      };
    }
  }
  return out;
}

function finishSumLoad(map) {
  _sumMap = map || {};
  _sumLoading = false;
  var cbs = _sumCbs;
  _sumCbs = [];
  for (var i = 0; i < cbs.length; i += 1) {
    try {
      cbs[i](_sumMap);
    } catch (err) {
      /* ignore */
    }
  }
}

function withSumMap(cb) {
  if (_sumMap) {
    cb(_sumMap);
    return;
  }
  _sumCbs.push(cb);
  if (_sumLoading) {
    return;
  }
  _sumLoading = true;
  fsq.rd(F_SUM, function (text) {
    var map = parseSummaries(text);
    var hasAny = false;
    for (var k in map) {
      if (Object.prototype.hasOwnProperty.call(map, k)) {
        hasAny = true;
        break;
      }
    }
    if (hasAny) {
      finishSumLoad(map);
      return;
    }
    SStore.get(KEY_SUM_LEGACY, '', function (legacy) {
      finishSumLoad(parseSummaries(legacy));
    });
  });
}

function loadSummaries(done) {
  withSumMap(function (map) {
    if (typeof done === 'function') {
      done(copySummaries(map));
    }
  });
}

function mergeSummaries(items, done) {
  if (!items || !items.length) {
    if (typeof done === 'function') {
      done(false);
    }
    return;
  }
  withSumMap(function (map) {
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
    fsq.wr(F_SUM, encodeSummaries(map), done);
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

/* --------------------- 每城完整预报缓存（独立小文件 w_<hash>.txt） --------------------- */

function saveCityWeather(name, data, ts, done) {
  if (!name || !data || !data.current || !data.days || !data.days.length) {
    if (done) {
      done(false);
    }
    return;
  }
  var at = Number(ts) || new Date().getTime();
  var raw = Weather.encodeCache(name, data, at);
  var left = 2;
  var allOk = true;
  function oneDone(ok) {
    if (!ok) {
      allOk = false;
    }
    left -= 1;
    if (left === 0 && typeof done === 'function') {
      done(allOk);
    }
  }
  // 两个写请求同时进入 fsq 全局 FIFO，严格一个接一个落盘，绝不并发
  fsq.wr(cityFileUri(name), raw, oneDone);
  mergeSummary(name, data.current.temp, data.current.iconPath, data.updatedAt || '', at, oneDone);
}

function loadCityWeather(name, done) {
  if (!name) {
    if (done) {
      done(null);
    }
    return;
  }
  fsq.rd(cityFileUri(name), function (text) {
    if (!text) {
      if (done) {
        done(null);
      }
      return;
    }
    var dec = Weather.decodeCache(text);
    if (!dec || dec.city !== name || !dec.data || !dec.data.days || !dec.data.days.length) {
      if (done) {
        done(null);
      }
      return;
    }
    dec.data.fetchedAt = dec.ts || 0;
    if (done) {
      done(dec);
    }
  });
}

function removeCityData(name, done) {
  var left = 2;
  function oneDone() {
    left -= 1;
    if (left === 0 && typeof done === 'function') {
      done(true);
    }
  }
  fsq.wr(cityFileUri(name), '', oneDone);
  withSumMap(function (map) {
    delete map[name];
    fsq.wr(F_SUM, encodeSummaries(map), oneDone);
  });
}

export default {
  MAX_CITIES: SStore.MAX_CITIES,
  F_CITIES: SStore.F_CITIES,
  F_SUM: F_SUM,
  cityFileUri: cityFileUri,
  load: SStore.load,
  parseCities: SStore.parseCities,
  encodeCities: SStore.encodeCities,
  parseLine: SStore.parseLine,
  saveCities: SStore.saveCities,
  saveActive: SStore.saveActive,
  saveUnit: SStore.saveUnit,
  saveKeepOn: SStore.saveKeepOn,
  parseSummaries: parseSummaries,
  encodeSummaries: encodeSummaries,
  loadSummaries: loadSummaries,
  mergeSummary: mergeSummary,
  mergeSummaries: mergeSummaries,
  saveCityWeather: saveCityWeather,
  loadCityWeather: loadCityWeather,
  removeCityData: removeCityData,
  parseDetail: SStore.parseDetail,
  saveDetail: SStore.saveDetail,
  loadDetail: SStore.loadDetail,
  defaultCities: SStore.defaultCities,
  _resetForTest: function () {
    _sumMap = null;
    _sumLoading = false;
    _sumCbs = [];
  }
};
