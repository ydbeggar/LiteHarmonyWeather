'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MAIN = path.join(ROOT, 'entry', 'src', 'main', 'js', 'MainAbility');
const COMMON = path.join(MAIN, 'common');
const FIXTURES = path.join(__dirname, 'fixtures');
const storageData = {};
const fileData = {};
const fileDirs = {};
const storageOversizeAttempts = [];
const storageAllWrites = [];
const writePayloadBytes = [];
const readOptionLengths = [];
const fileCounters = { mkdir: 0, read: 0, write: 0 };
const fileControl = { async: false, delay: 2, failNextWrite: false, dropNextRead: false, mkdirFailIfExists: true };
let mockNativeActive = 0;
let mockNativeMaxConcurrent = 0;
let nativeTimeline = [];
let fetchHandler = function (options) {
  options.success({ code: 200, data: '' });
};
const fetchCalls = [];
const brightnessMock = { calls: [], keep: null };
let deviceInfo = { windowWidth: 408, windowHeight: 480, screenShape: 'rect', model: 'FIT 5 Pro', apiVersion: 23 };
let deviceHandler = function (options) {
  options.success(deviceInfo);
};

function u8len(str) {
  return Buffer.byteLength(String(str == null ? '' : str), 'utf8');
}

function setFIT() {
  deviceInfo = { windowWidth: 408, windowHeight: 480, screenShape: 'rect', model: 'FIT 5 Pro', apiVersion: 23 };
  deviceHandler = function (options) { options.success(deviceInfo); };
}
function setROUND() {
  deviceInfo = { windowWidth: 466, windowHeight: 466, screenShape: 'circle', model: 'HUAWEI WATCH GT 6', apiVersion: 23 };
  deviceHandler = function (options) { options.success(deviceInfo); };
}

function clearPersisted() {
  Object.keys(storageData).forEach(function (k) { delete storageData[k]; });
  Object.keys(fileData).forEach(function (k) { delete fileData[k]; });
  Object.keys(fileDirs).forEach(function (k) { delete fileDirs[k]; });
  storageOversizeAttempts.length = 0;
  storageAllWrites.length = 0;
  writePayloadBytes.length = 0;
  readOptionLengths.length = 0;
  fileCounters.mkdir = 0;
  fileCounters.read = 0;
  fileCounters.write = 0;
  mockNativeActive = 0;
  mockNativeMaxConcurrent = 0;
  nativeTimeline = [];
}

// 全量清缓存：同时清 @system.storage、@system.file 虚拟磁盘、队列/摘要内存缓存（模拟全新安装）
function clearStorage() {
  clearPersisted();
  Store._resetForTest();
  fsq._reset();
}

function nativeBegin(tag) {
  mockNativeActive += 1;
  if (mockNativeActive > mockNativeMaxConcurrent) {
    mockNativeMaxConcurrent = mockNativeActive;
  }
  nativeTimeline.push('S:' + tag);
}

// 严格校验：原生 I/O 完成且上一个回调（含业务回调）彻底返回后，才允许下一个原生调用开始
function nativeEnd(tag, options, cb) {
  if (fileControl.async) {
    setTimeout(function () {
      mockNativeActive -= 1;
      nativeTimeline.push('E:' + tag);
      cb();
    }, fileControl.delay);
    return;
  }
  mockNativeActive -= 1;
  nativeTimeline.push('E:' + tag);
  cb();
}

const mocks = {
  '@system.device': {
    getInfo(options) {
      deviceHandler(options);
    }
  },
  '@system.brightness': {
    setKeepScreenOn(options) {
      brightnessMock.calls.push(options && options.keepScreenOn);
      brightnessMock.keep = options && options.keepScreenOn;
      if (options && options.success) {
        options.success();
      }
    }
  },
  '@system.storage': {
    get(options) {
      const value = Object.prototype.hasOwnProperty.call(storageData, options.key)
        ? storageData[options.key] : options.default;
      options.success(value);
    },
    set(options) {
      const v = String(options.value == null ? '' : options.value);
      storageAllWrites.push({ key: options.key, bytes: u8len(v) });
      // 复现 LiteWearable 真机特性：单值 >=128B 静默写失败（不报错、不落盘）
      if (u8len(v) >= 128) {
        storageOversizeAttempts.push(options.key);
        options.success();
        return;
      }
      storageData[options.key] = v;
      options.success();
    }
  },
  '@system.file': {
    mkdir(options) {
      fileCounters.mkdir += 1;
      const tag = 'mkdir:' + options.uri;
      nativeBegin(tag);
      nativeEnd(tag, options, function () {
        if (fileDirs[options.uri] && fileControl.mkdirFailIfExists) {
          if (options.fail) options.fail({ code: 202 });
          return;
        }
        fileDirs[options.uri] = true;
        if (options.success) options.success({});
      });
    },
    readText(options) {
      fileCounters.read += 1;
      readOptionLengths.push(options.length);
      const tag = 'read:' + options.uri;
      nativeBegin(tag);
      if (fileControl.dropNextRead) {
        fileControl.dropNextRead = false;
        // 模拟原生层丢失回调（触发看门狗兜底），仍清理 active 计数表示测试结束该挂起操作
        setTimeout(function () {
          mockNativeActive -= 1;
          nativeTimeline.push('E:' + tag + ':dropped');
        }, 20);
        return;
      }
      nativeEnd(tag, options, function () {
        if (Object.prototype.hasOwnProperty.call(fileData, options.uri)) {
          let t = String(fileData[options.uri]);
          if (options.length && t.length > options.length) {
            t = t.substring(0, options.length);
          }
          if (options.success) options.success({ text: t });
        } else if (options.fail) {
          options.fail({ code: 204 });
        }
      });
    },
    writeText(options) {
      fileCounters.write += 1;
      writePayloadBytes.push(u8len(options.text));
      const tag = 'write:' + options.uri;
      nativeBegin(tag);
      nativeEnd(tag, options, function () {
        if (fileControl.failNextWrite) {
          fileControl.failNextWrite = false;
          if (options.fail) options.fail({ code: 200 });
          return;
        }
        fileData[options.uri] = String(options.text == null ? '' : options.text);
        if (options.success) options.success({});
      });
    }
  },
  '@system.fetch': {
    fetch(options) {
      fetchCalls.push(options.url);
      fetchHandler(options);
    }
  },
  '@system.router': {
    history: [],
    replace(options) {
      this.history.push(options && options.uri);
    }
  }
};
const cache = {};

function load(file) {
  if (cache[file]) {
    return cache[file];
  }
  let source = fs.readFileSync(file, 'utf8');
  source = source.replace(/\bimport\s+([A-Za-z_$][\w$]*)\s+from\s+(['"])([^'"]+)\2\s*;?/g,
    function (match, name, quote, spec) {
      return 'var ' + name + ' = __require(' + JSON.stringify(spec) + ');';
    });
  source = source.replace(/\bexport\s+default\s+/g, 'module.exports = ');
  const moduleObj = { exports: {} };
  cache[file] = moduleObj.exports;
  const localRequire = function (spec) {
    if (Object.prototype.hasOwnProperty.call(mocks, spec)) {
      return mocks[spec];
    }
    return load(path.resolve(path.dirname(file), spec));
  };
  const result = new Function('module', 'exports', '__require', source + '\n;return module.exports;')(
    moduleObj, moduleObj.exports, localRequire
  );
  cache[file] = result;
  return result;
}

function common(name) {
  return load(path.join(COMMON, name + '.js'));
}

function instantiatePage(relativePath) {
  const def = load(path.join(ROOT, relativePath));
  const vm = Object.create(def);
  const initial = JSON.parse(JSON.stringify(def.data || {}));
  Object.keys(initial).forEach(function (key) { vm[key] = initial[key]; });
  vm.$refs = null;
  return vm;
}

const Weather = common('weather');
const Cities = common('cities');
const fsq = common('fsq');
const Store = common('store');
const Session = common('session');
const Net = common('net');
const Layout = common('layout');
const Nav = common('nav');
const Gesture = common('gesture');
const Screen = common('screen');

let passed = 0;
let failed = 0;

function test(name, condition) {
  if (condition) {
    passed += 1;
    console.log('PASS ' + name);
  } else {
    failed += 1;
    console.error('FAIL ' + name);
  }
}

function equal(name, actual, expected) {
  test(name + ' => ' + JSON.stringify(actual), actual === expected);
}

const openMeteo = fs.readFileSync(path.join(FIXTURES, '_open_meteo_beijing.json'), 'utf8');
const openMeteoV102 = fs.readFileSync(path.join(FIXTURES, '_open_meteo_beijing_v102.json'), 'utf8');
const fixtureData = Weather.parse(openMeteo);

// 模拟 Open-Meteo 多坐标批量 current 响应（数组顺序与坐标一一对应）
function batchFetchHandler(options) {
  const m = options.url.match(/[?&]latitude=([^&]+)/);
  if (m && m[1].indexOf(',') >= 0) {
    const n = m[1].split(',').length;
    const arr = [];
    for (let i = 0; i < n; i += 1) {
      arr.push({ current: { temperature_2m: -1.6, weather_code: 3, is_day: 0 } });
    }
    options.success({ code: 200, data: JSON.stringify(arr) });
  } else {
    options.success({ code: 200, data: openMeteo });
  }
}

// 将持久化到 @system.file 的单城完整预报缓存时间戳改为指定毫秒前，用于验证过期后台刷新
function ageWeatherCache(msAgo, name) {
  const uri = Store.cityFileUri(name || '北京');
  const raw = String(fileData[uri] || '');
  if (!raw) return;
  const parts = raw.split(';');
  const top = parts[0].split('|');
  top[2] = String(new Date().getTime() - msAgo);
  parts[0] = top.join('|');
  fileData[uri] = parts.join(';');
}

/* ============================ 天气数据层 ============================ */
test('fixture parses ok', !!fixtureData && fixtureData.ok === true);
equal('current temp', fixtureData.current.temp, -1.6);
equal('current feels', fixtureData.current.feels, -6.4);
equal('current humidity', fixtureData.current.humidity, 33);
equal('current isDay', fixtureData.current.isDay, false);
equal('current code', fixtureData.current.code, 3);
equal('current text', fixtureData.current.text, '阴');
equal('current icon', fixtureData.current.iconPath, '/common/wx_cloudy.png');
equal('current wind dir name', fixtureData.current.windDirName, '北风');
equal('daily count is 7', fixtureData.days.length, 7);
equal('day0 date', fixtureData.days[0].date, '2026-12-24');
equal('day0 text', fixtureData.days[0].text, '阴');
equal('day0 icon', fixtureData.days[0].iconPath, '/common/wx_cloudy.png');
equal('day0 tmax', fixtureData.days[0].tmax, 0);
equal('day0 tmin', fixtureData.days[0].tmin, -4.7);
equal('day0 feelsMax', fixtureData.days[0].feelsMax, -3.9);
equal('day0 feelsMin', fixtureData.days[0].feelsMin, -8.8);
equal('day0 sunrise', fixtureData.days[0].sunrise, '07:33');
equal('day0 sunset', fixtureData.days[0].sunset, '16:54');
equal('day0 pop', fixtureData.days[0].pop, 0);
equal('day0 uv', fixtureData.days[0].uv, 2.15);
test('day0 humMin <= humMax', fixtureData.days[0].humMin <= fixtureData.days[0].humMax && fixtureData.days[0].humMax <= 100);
test('day0 windAvg computed', fixtureData.days[0].windAvg > 0 && fixtureData.days[0].windAvg <= fixtureData.days[0].windMax);
equal('day0 windDirName', fixtureData.days[0].windDirName, '东南风');
equal('day0 pressure', fixtureData.days[0].pressure, 1026);
equal('day0 hours count', fixtureData.days[0].hours.length, 8);
equal('day0 hour0 time', fixtureData.days[0].hours[0].time, '00:00');
equal('day0 hour1 time', fixtureData.days[0].hours[1].time, '03:00');
equal('day0 hour2 time', fixtureData.days[0].hours[2].time, '06:00');
equal('day0 hour0 temp', fixtureData.days[0].hours[0].temp, -1.6);
equal('day0 hour2 icon is day partly', fixtureData.days[0].hours[2].iconPath, '/common/wx_partly.png');
equal('day0 hour0 icon is cloudy', fixtureData.days[0].hours[0].iconPath, '/common/wx_cloudy.png');
equal('day1 tmax', fixtureData.days[1].tmax, -1.5);
equal('day1 tmin', fixtureData.days[1].tmin, -9.4);
equal('day1 sunrise', fixtureData.days[1].sunrise, '07:34');
test('updatedAt looks like HH:MM', fixtureData.updatedAt.length === 5 && fixtureData.updatedAt.indexOf(':') === 2);

equal('meta 0 day', Weather.metaOf(0, true).text, '晴');
equal('meta 0 day icon', Weather.metaOf(0, true).path, '/common/wx_sun.png');
equal('meta 0 night icon', Weather.metaOf(0, false).path, '/common/wx_moon.png');
equal('meta 1', Weather.metaOf(1, true).text, '晴间多云');
equal('meta 1 night', Weather.metaOf(1, false).path, '/common/wx_partly_night.png');
equal('meta 2', Weather.metaOf(2, true).text, '多云');
equal('meta 3', Weather.metaOf(3).icon, 'cloudy');
equal('meta 45', Weather.metaOf(45).text, '雾');
equal('meta 51', Weather.metaOf(51).text, '毛毛雨');
equal('meta 56', Weather.metaOf(56).icon, 'sleet');
equal('meta 61', Weather.metaOf(61).text, '小雨');
equal('meta 63', Weather.metaOf(63).text, '中雨');
equal('meta 65', Weather.metaOf(65).text, '大雨');
equal('meta 65 icon', Weather.metaOf(65).icon, 'heavy_rain');
equal('meta 71', Weather.metaOf(71).text, '小雪');
equal('meta 73', Weather.metaOf(73).text, '中雪');
equal('meta 75', Weather.metaOf(75).text, '大雪');
equal('meta 77', Weather.metaOf(77).text, '米雪');
equal('meta 80', Weather.metaOf(80).text, '阵雨');
equal('meta 81', Weather.metaOf(81).text, '中阵雨');
equal('meta 82', Weather.metaOf(82).text, '强阵雨');
equal('meta 85', Weather.metaOf(85).text, '阵雪');
equal('meta 95', Weather.metaOf(95).text, '雷阵雨');
equal('meta 96', Weather.metaOf(96).text, '雷雨冰雹');
equal('meta unknown falls back', Weather.metaOf(123).text, '多云');
test('all meta texts <= 4 chars', [0, 1, 2, 3, 45, 51, 56, 61, 65, 71, 73, 75, 77, 80, 82, 85, 95, 96, 99].every(function (c) {
  return Weather.metaOf(c, true).text.length <= 4;
}));

equal('wind 0', Weather.windDirName(0), '北风');
equal('wind 45', Weather.windDirName(45), '东北风');
equal('wind 90', Weather.windDirName(90), '东风');
equal('wind 180', Weather.windDirName(180), '南风');
equal('wind 270', Weather.windDirName(270), '西风');
equal('wind 359 wraps', Weather.windDirName(359), '北风');
equal('uv 2', Weather.uvLevel(2), '低');
equal('uv 5', Weather.uvLevel(5), '中等');
equal('uv 7', Weather.uvLevel(7), '高');
equal('uv 9', Weather.uvLevel(9), '很高');
equal('uv 12', Weather.uvLevel(12), '极高');
equal('weekday 2026-12-24', Weather.weekdayOf('2026-12-24'), '周四');
equal('weekday 2026-12-25', Weather.weekdayOf('2026-12-25'), '周五');
equal('weekday 2026-12-26', Weather.weekdayOf('2026-12-26'), '周六');
equal('dayLabel 0', Weather.dayLabel('2026-12-24', 0), '今天');
equal('dayLabel 1', Weather.dayLabel('2026-12-25', 1), '明天');
equal('dayLabel 2', Weather.dayLabel('2026-12-26', 2), '周六');
equal('dateShort', Weather.dateShort('2026-12-24'), '12/24');
equal('detailTitle', Weather.detailTitle('2026-12-24'), '周四 12/24');
equal('weekday invalid', Weather.weekdayOf(''), '');
equal('fmtTemp c', Weather.fmtTemp(-1.6, 'c'), '-2°');
equal('fmtTemp f', Weather.fmtTemp(0, 'f'), '32°');
equal('fmtTemp f boiling', Weather.fmtTemp(100, 'f'), '212°');
equal('fmtTempRange', Weather.fmtTempRange(0, -4.7, 'c'), '0°/-5°');
equal('fmtPrecip zero', Weather.fmtPrecip(0), '0.0 mm');
equal('fmtPrecip 2.34', Weather.fmtPrecip(2.34), '2.3 mm');
equal('fmtUv 2.15', Weather.fmtUv(2.15), '2.2 低');
equal('fmtUv 5.5', Weather.fmtUv(5.5), '5.5 中等');
equal('fmtUv 6 integer', Weather.fmtUv(6.0), '6 高');

const wxUrl = Weather.buildUrl({ lat: 39.9, lng: 116.41 });
test('weather URL is Open-Meteo', wxUrl.indexOf('https://api.open-meteo.com/v1/forecast?') === 0);
test('weather URL carries coords', wxUrl.indexOf('latitude=39.90&longitude=116.41') > 0);
test('weather URL carries timezone & 7 days', wxUrl.indexOf('timezone=Asia%2FShanghai&forecast_days=7') > 0);
test('weather URL carries current/hourly/daily', wxUrl.indexOf('current=') > 0 && wxUrl.indexOf('hourly=') > 0 && wxUrl.indexOf('daily=') > 0);
equal('parse invalid json is null', Weather.parse('not json'), null);
equal('parse empty object is null', Weather.parse('{}'), null);
equal('parse no daily is null', Weather.parse('{"current":{"temperature_2m":1}}'), null);

/* ---- v1.0.2 低 fetch 性能优化：精简请求 / daily 聚合 / 缓存 / 批量 current ---- */
const fixtureV102 = Weather.parse(openMeteoV102);
test('v102 fixture parses ok', !!fixtureV102 && fixtureV102.ok === true);
equal('v102 current temp', fixtureV102.current.temp, -9.6);
equal('v102 current humidity', fixtureV102.current.humidity, 27);
equal('v102 current text/icon', fixtureV102.current.text + '|' + fixtureV102.current.iconPath, '晴|/common/wx_moon.png');
equal('v102 days count', fixtureV102.days.length, 7);
equal('v102 day0 date/text', fixtureV102.days[0].date + '|' + fixtureV102.days[0].text, '2026-12-25|阴');
equal('v102 day0 tmax/tmin', fixtureV102.days[0].tmax + '|' + fixtureV102.days[0].tmin, '-0.9|-9.7');
equal('v102 day0 daily humidity range', fixtureV102.days[0].humMin + '~' + fixtureV102.days[0].humMax, '19~38');
equal('v102 day0 daily pressure', fixtureV102.days[0].pressure, 1032);
equal('v102 day0 daily wind avg/max/dir', fixtureV102.days[0].windAvg + '|' + fixtureV102.days[0].windMax + '|' + fixtureV102.days[0].windDirName, '15|23|西北风');
equal('v102 day0 uv', fixtureV102.days[0].uv, 2.35);
equal('v102 day0 sunrise/sunset', fixtureV102.days[0].sunrise + '|' + fixtureV102.days[0].sunset, '07:34|16:54');
equal('v102 hourly_3 hours count', fixtureV102.days.every(function (d) { return d.hours.length === 8; }), true);
equal('v102 day0 hour0/7 time', fixtureV102.days[0].hours[0].time + '|' + fixtureV102.days[0].hours[7].time, '00:00|21:00');
equal('v102 day1 hour0 date alignment', fixtureV102.days[1].hours[0].time + '|' + fixtureV102.days[1].hours[0].temp, '00:00|-9.7');
equal('v102 day1 last hour exists', fixtureV102.days[6].hours.length, 8);

const wxUrlV102 = Weather.buildUrl({ lat: 39.9, lng: 116.41 });
test('v102 URL uses hourly_3', wxUrlV102.indexOf('temporal_resolution=hourly_3') > 0);
test('v102 URL hourly has only 3 needed fields', wxUrlV102.indexOf('&hourly=temperature_2m,weather_code,precipitation_probability&') > 0);
test('v102 URL daily requests aggregates', wxUrlV102.indexOf('relative_humidity_2m_max') > 0 &&
  wxUrlV102.indexOf('relative_humidity_2m_min') > 0 && wxUrlV102.indexOf('surface_pressure_mean') > 0 &&
  wxUrlV102.indexOf('wind_speed_10m_mean') > 0 && wxUrlV102.indexOf('wind_direction_10m_dominant') > 0);
test('v102 fixture stays below 7KB single-packet limit', openMeteoV102.length < 7 * 1024);

const cacheRaw = Weather.encodeCache('北京', fixtureData, 1234567890);
test('cache encoded compact (<3KB)', cacheRaw.length > 0 && cacheRaw.length < 3000);
const cacheDecoded = Weather.decodeCache(cacheRaw);
test('cache roundtrip city & ts', !!cacheDecoded && cacheDecoded.city === '北京' && cacheDecoded.ts === 1234567890);
equal('cache roundtrip full data equal', JSON.stringify(cacheDecoded.data),
  JSON.stringify({ ok: true, current: fixtureData.current, days: fixtureData.days, updatedAt: fixtureData.updatedAt }));
test('cache rejects invalid', Weather.decodeCache('') === null && Weather.decodeCache('bad') === null &&
  Weather.decodeCache('2|x|0|00:00|t|1|2|3|1|0|3|1000|1|0') === null);

const shCity = Cities.find('上海');
const gzCity = Cities.find('广州');
const batchUrl = Weather.buildBatchCurrentUrl([shCity, gzCity]);
test('batch current URL joins coords', batchUrl.indexOf('latitude=31.23,23.13') > 0 &&
  batchUrl.indexOf('longitude=121.47,113.28') > 0 && batchUrl.indexOf('current=temperature_2m,weather_code,is_day') > 0 &&
  batchUrl.indexOf('hourly=') < 0 && batchUrl.indexOf('daily=') < 0);
equal('batch single city falls back to current URL', Weather.buildBatchCurrentUrl([shCity]), Weather.buildCurrentUrl(shCity));

const batchText = JSON.stringify([
  { current: { temperature_2m: 5.4, weather_code: 1, is_day: 1 } },
  { current: { temperature_2m: -2, weather_code: 3, is_day: 0 } }
]);
const batchParsed = Weather.parseCurrentBatch(batchText, 2);
test('parseCurrentBatch maps by order', batchParsed.length === 2 && batchParsed[0].temp === 5.4 &&
  batchParsed[0].iconPath === '/common/wx_partly.png' && batchParsed[1].temp === -2 &&
  batchParsed[1].iconPath === '/common/wx_cloudy.png');
const singleParsed = Weather.parseCurrentBatch(openMeteo, 1);
test('parseCurrentBatch accepts single object', singleParsed.length === 1 && singleParsed[0].temp === -1.6);
equal('parseCurrentBatch bad json', Weather.parseCurrentBatch('bad', 2), null);
const shortBatch = Weather.parseCurrentBatch('[{"current":{}}]', 2);
test('parseCurrentBatch short/invalid items safe', shortBatch.length === 1 && shortBatch[0] === null);

/* ============================ 城市数据库 ============================ */
const allCities = Cities.all();
equal('city total 381', allCities.length, 381);
test('city names unique', (function () {
  const seen = {};
  for (let i = 0; i < allCities.length; i += 1) {
    if (seen[allCities[i].name]) return false;
    seen[allCities[i].name] = true;
  }
  return true;
})());
test('all pinyin lowercase letters only', allCities.every(function (c) {
  if (!c.py || c.py.length < 2) return false;
  for (let i = 0; i < c.py.length; i += 1) {
    const ch = c.py.charAt(i);
    if (ch < 'a' || ch > 'z') return false;
  }
  return true;
}));
test('all initials match pinyin first letter', allCities.every(function (c) {
  return c.initial === c.py.charAt(0).toUpperCase();
}));
test('all coords within China bounds', allCities.every(function (c) {
  return isFinite(c.lat) && isFinite(c.lng) && c.lat > 15 && c.lat < 55 && c.lng > 70 && c.lng < 140;
}));
equal('hot cities count', Cities.hot().length, 16);
equal('hot first 北京', Cities.hot()[0].name, '北京');
equal('hot last 郑州', Cities.hot()[15].name, '郑州');
test('hot list all found in database', Cities.hot().every(function (c) { return !!Cities.find(c.name); }));
equal('letter A count', Cities.byLetter('A').length, 12);
equal('letter B count', Cities.byLetter('B').length, 22);
equal('letter E count', Cities.byLetter('E').length, 3);
equal('letter R count', Cities.byLetter('R').length, 2);
equal('letter Z count', Cities.byLetter('Z').length, 22);
test('byLetter all share initial', Cities.byLetter('H').every(function (c) { return c.initial === 'H'; }));
equal('byLetter empty falls back hot', Cities.byLetter('').length, 16);
equal('find 重庆 pinyin', Cities.find('重庆').py, 'chongqing');
equal('find 长春 pinyin', Cities.find('长春').py, 'changchun');
equal('find 长沙 pinyin', Cities.find('长沙').py, 'changsha');
equal('find 厦门 pinyin', Cities.find('厦门').py, 'xiamen');
equal('find 六安 pinyin', Cities.find('六安').py, 'luan');
equal('find 蚌埠 pinyin', Cities.find('蚌埠').py, 'bengbu');
equal('find 亳州 pinyin', Cities.find('亳州').py, 'bozhou');
equal('find 东莞 pinyin', Cities.find('东莞').py, 'dongguan');
equal('find 乐山 pinyin', Cities.find('乐山').py, 'leshan');
equal('find 吐鲁番 pinyin', Cities.find('吐鲁番').py, 'tulufan');
equal('find 喀什 pinyin', Cities.find('喀什').py, 'kashi');
equal('find 拉萨 pinyin', Cities.find('拉萨').py, 'lasa');
equal('find 阿勒泰 pinyin', Cities.find('阿勒泰').py, 'aletai');
equal('find 齐齐哈尔 pinyin', Cities.find('齐齐哈尔').py, 'qiqihaer');
equal('find 巴彦淖尔 pinyin', Cities.find('巴彦淖尔').py, 'bayannaoer');
equal('find 北京 province', Cities.find('北京').prov, '北京');
equal('find 香港 exists', Cities.find('香港') !== null, true);
equal('find 澳门 exists', Cities.find('澳门') !== null, true);
equal('find 台北 exists', Cities.find('台北') !== null, true);
equal('find unknown is null', Cities.find('不存在'), null);

/* ============================ 网络 / 存储 / 会话 / 路由 ============================ */
equal('originOf', Net.originOf('https://api.open-meteo.com/v1/forecast?x=1'), 'https://api.open-meteo.com');
equal('resolveUrl absolute path', Net.resolveUrl('https://a.com/x/y?q=1', '/z'), 'https://a.com/z');
equal('resolveUrl protocol relative', Net.resolveUrl('https://a.com/x', '//cdn.com/a'), 'https://cdn.com/a');
equal('resolveUrl relative', Net.resolveUrl('https://a.com/x/y?q=1', 'b'), 'https://a.com/x/b');
equal('resolveUrl absolute unchanged', Net.resolveUrl('https://a.com/x', 'https://b.com/y'), 'https://b.com/y');
equal('resolveUrl empty', Net.resolveUrl('https://a.com/x', ''), '');
equal('errorText timeout', Net.errorText('timeout'), '请求超时');
equal('errorText empty', Net.errorText('empty'), '返回数据为空');
equal('errorText exception', Net.errorText('exception'), '请求异常');
equal('errorText network', Net.errorText('network'), '网络不可用');
equal('errorText http-500', Net.errorText('http-500'), '服务器 500');
equal('errorText parse', Net.errorText('parse'), '数据格式异常');
equal('errorText unknown', Net.errorText('zzz'), '网络异常');

let netResult = '';
let netFail = '';
let redirectHits = 0;
fetchCalls.length = 0;
fetchHandler = function (options) {
  redirectHits += 1;
  if (redirectHits === 1) {
    options.success({ code: 302, header: { Location: 'https://api.open-meteo.com/v2/forecast' }, data: '' });
  } else {
    options.success({ code: 200, data: '{"ok":1}' });
  }
};
Net.request('https://api.open-meteo.com/v1/forecast', {
  onSuccess: function (text) { netResult = text; },
  onFail: function (code) { netFail = code; }
}, 2000);
equal('redirect followed to success', netResult, '{"ok":1}');
equal('redirect followed once (2 fetches)', fetchCalls.length, 2);
equal('redirect target url', fetchCalls[1], 'https://api.open-meteo.com/v2/forecast');
equal('redirect no failure', netFail, '');
fetchCalls.length = 0;
netResult = '';
netFail = '';
fetchHandler = function (options) { options.success({ code: 503, data: '' }); };
Net.request('https://api.open-meteo.com/v1/forecast', {
  onSuccess: function (text) { netResult = text; },
  onFail: function (code) { netFail = code; }
}, 2000);
equal('http 503 maps to http-503', netFail, 'http-503');
equal('http fail does not call success', netResult, '');

clearStorage();
let loadedState = null;
Store.load(function (state) { loadedState = state; });
equal('default city count', loadedState.cities.length, 3);
equal('default cities order', loadedState.cities.map(function (c) { return c.name; }).join(','), '北京,上海,广州');
equal('default active', loadedState.active, '北京');
equal('default unit', loadedState.unit, 'c');
equal('default keepOn', loadedState.keepOn, true);
const encoded = Store.encodeCities(loadedState.cities);
equal('city encoding roundtrip', Store.parseCities(encoded).map(function (c) { return c.name + ':' + c.py; }).join(','),
  '北京:beijing,上海:shanghai,广州:guangzhou');
equal('parseCities skips bad lines', Store.parseCities('bad;深圳|广东|shenzhen|22.54|114.06').length, 1);
equal('parseCities empty falls back defaults', Store.parseCities('').length, 3);
test('MAX_CITIES is 8', Store.MAX_CITIES === 8);
test('encoded city stays compact', encoded.length < 100);

Session._reset();
clearStorage();
let ensureCold = null;
Session.ensure(function (fromCache) { ensureCold = fromCache; });
equal('first Session.ensure reports cold load', ensureCold, false);
let ensureWarm = null;
Session.ensure(function (fromCache) { ensureWarm = fromCache; });
equal('second Session.ensure is synchronous', ensureWarm, true);
test('Session shares state on globalThis', Session.get() === globalThis.__wxState);
equal('Session current city', Session.currentCity().name, '北京');
Session.setActive('上海');
equal('setActive switches city', Session.get().active, '上海');
equal('setActive persists active', storageData.wx_active_v1, '上海');
equal('setActive rejects unknown', Session.setActive('不存在'), false);
equal('cycleActive wraps forward', Session.cycleActive(1), '广州');
equal('cycleActive wraps back to start', Session.cycleActive(1), '北京');
equal('cycleActive backward wraps', Session.cycleActive(-1), '广州');
Session.cycleActive(1);
const addNew = Session.addCity(Cities.find('深圳'));
equal('addCity new status', addNew.status, 'added');
equal('addCity sets active', Session.get().active, '深圳');
equal('addCity persists cities', Session.get().cities.length, 4);
equal('addCity duplicate status', Session.addCity(Cities.find('北京')).status, 'exists');
equal('addCity duplicate sets active', Session.get().active, '北京');
equal('addCity invalid status', Session.addCity(null).status, 'invalid');
Session.addCity(Cities.find('西安'));
Session.addCity(Cities.find('南京'));
Session.addCity(Cities.find('杭州'));
Session.addCity(Cities.find('成都'));
equal('cities capped at 8', Session.get().cities.length, 8);
equal('addCity over cap returns full', Session.addCity(Cities.find('重庆')).status, 'full');
equal('cities still 8 after full', Session.get().cities.length, 8);
Session.setActive('北京');
equal('removeCity removes non-active', Session.removeCity('深圳'), true);
equal('removeCity persists', Session.get().cities.length, 7);
equal('removeCity keeps active', Session.get().active, '北京');
Session.setActive('北京');
equal('removeCity active switches to first remaining', Session.removeCity('北京'), true);
test('active valid after removing active', Session.get().active !== '北京' && !!Session.findCity(Session.get().active));
Session._reset();
clearStorage();
Session.ensure(function () {});
const names = Session.get().cities.map(function (c) { return c.name; });
Session.removeCity(names[1]);
Session.removeCity(names[2]);
equal('one city remains', Session.get().cities.length, 1);
equal('cannot remove last city', Session.removeCity(Session.get().cities[0].name), false);
equal('last city remains', Session.get().cities.length, 1);

Session._reset();
clearStorage();
Session.ensure(function () {});
const tempWeather = function (tag) {
  return { ok: true, tag: tag, current: { temp: 1, text: '晴', iconPath: '/common/wx_sun.png', feels: 1, humidity: 10 }, days: [], updatedAt: '00:00' };
};
test('setWeather stores current city', (function () {
  Session.setWeather('北京', tempWeather('bj'));
  return Session.weatherOf('北京').tag === 'bj';
})());
Session.setWeatherError('北京', 'network');
equal('setWeatherError recorded', Session.weatherErrorOf('北京'), 'network');
Session.setWeather('北京', tempWeather('bj2'));
equal('setWeather clears error', Session.weatherErrorOf('北京'), '');
Session.setWeather('上海', tempWeather('sh'));
Session.setWeather('广州', tempWeather('gz'));
Session.setWeather('深圳', tempWeather('sz'));
Session.setWeather('杭州', tempWeather('hz'));
equal('weather cache capped at 4', Object.keys(Session.get().weather).length, 4);
test('LRU keeps active city 北京', !!Session.weatherOf('北京'));
test('LRU evicts oldest non-active 上海', !Session.weatherOf('上海'));
Session.openDetail(3);
equal('openDetail day', Session.getDetail().day, 3);
equal('openDetail city', Session.getDetail().city, '北京');
Session.setActive('广州');
Session.openDetail(2);
equal('openDetail follows active city', Session.getDetail().city, '广州');
Session.setUnit('f');
equal('setUnit f', Session.getUnit(), 'f');
equal('setUnit persisted', storageData.wx_unit_v1, 'f');
Session.setUnit('weird');
equal('setUnit normalizes to c', Session.getUnit(), 'c');
Session.setKeepOn(false);
equal('setKeepOn persisted', storageData.wx_keep_on_v1, '0');
equal('setKeepOn false', Session.get().keepOn, false);

/* ---- Layout / Nav ---- */
Layout._reset();
const fitProfile = Layout.classify({ windowWidth: 408, windowHeight: 480, screenShape: 'rect', model: 'FIT 5 Pro' });
test('classify FIT', fitProfile.round === false && fitProfile.w === 408 && fitProfile.h === 480);
const roundProfile = Layout.classify({ windowWidth: 466, windowHeight: 466, screenShape: 'circle', model: 'GT 6' });
test('classify ROUND', roundProfile.round === true && roundProfile.w === 466 && roundProfile.h === 466);
test('classify 1:1 forced round', Layout.classify({ windowWidth: 454, windowHeight: 454, screenShape: 'rect' }).round === true);
test('classify GT model fallback', Layout.classify({ model: 'HUAWEI WATCH GT 7' }).round === true);
test('classify null falls back FIT', Layout.classify(null).round === false);
Layout._reset();
setFIT();
Layout.init(function (p) { fitProfile.last = p; });
test('Layout.init FIT sync', fitProfile.last.round === false && Layout.isRound() === false);
equal('Nav FIT home', Nav.target(Nav.HOME), 'pages/index/index');
equal('Nav FIT detail', Nav.target(Nav.DETAIL), 'pages/detail/detail');
equal('Nav FIT cities', Nav.target(Nav.CITIES), 'pages/cities/cities');
equal('Nav FIT add', Nav.target(Nav.ADD), 'pages/add/add');
equal('Nav FIT settings', Nav.target(Nav.SETTINGS), 'pages/settings/settings');
const fitGeo = Layout.classify({ windowWidth: 408, windowHeight: 480, screenShape: 'rect' });
test('fit classified round=false', fitGeo.round === false);
Layout._reset();
setROUND();
Layout.init(function () {});
equal('Nav ROUND home', Nav.target(Nav.HOME), 'pages/index_r/index_r');
equal('Nav ROUND detail', Nav.target(Nav.DETAIL), 'pages/detail_r/detail_r');
equal('Nav ROUND cities', Nav.target(Nav.CITIES), 'pages/cities_r/cities_r');
equal('Nav ROUND add', Nav.target(Nav.ADD), 'pages/add_r/add_r');
equal('Nav ROUND settings', Nav.target(Nav.SETTINGS), 'pages/settings_r/settings_r');
mocks['@system.router'].history.length = 0;
Nav.go(Nav.SETTINGS);
equal('Nav.go uses router.replace', mocks['@system.router'].history.slice(-1)[0], 'pages/settings_r/settings_r');

Screen.apply(true);
equal('screen keep-on forwards true', brightnessMock.keep, true);
Screen.apply(false);
equal('screen keep-off forwards false', brightnessMock.keep, false);

/* ============================ 页面行为 ============================ */
function seedBeijing(extra) {
  Session._reset();
  Layout._reset();
  clearStorage();
  setFIT();
  fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
  Session.ensure(function () {});
  const seedW = JSON.parse(JSON.stringify(fixtureData));
  seedW.fetchedAt = new Date().getTime();
  Session.setWeather('北京', seedW);
  Session.setActive('北京');
  Session.openDetail(0);
  if (typeof extra === 'function') extra();
}

/* ---- 首页 FIT ---- */
clearStorage();
Session._reset();
Layout._reset();
setFIT();
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
mocks['@system.router'].history.length = 0;
const home = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
home.onInit();
home.onShow();
test('home ready', home.ready === true);
equal('home cityName', home.cityName, '北京');
equal('home tempText', home.tempText, '-2°');
equal('home condText', home.condText, '阴');
equal('home metaText', home.metaText, '体感 -6° · 湿度 33%');
equal('home iconPath', home.iconPath, '/common/wx_cloudy.png');
test('home hasWeather & hasRows', home.hasWeather === true && home.hasRows === true);
equal('home rows count 7', home.rows.length, 7);
equal('home row0 day', home.rows[0].dayText, '今天');
equal('home row0 date', home.rows[0].dateText, '12/24');
equal('home row0 cond', home.rows[0].condText, '阴');
equal('home row0 temp', home.rows[0].tempText, '0°/-5°');
equal('home row1 day', home.rows[1].dayText, '明天');
equal('home row1 temp', home.rows[1].tempText, '-1°/-9°');
equal('home row2 day', home.rows[2].dayText, '周六');
test('home status has 更新', home.statusText.indexOf(' 更新') > 0);
test('home persists full forecast to @system.file', String(fileData[Store.cityFileUri('北京')] || '').indexOf('1|北京|') === 0);
test('home persists summary to sum.txt file', String(fileData[Store.F_SUM] || '').indexOf('北京|') === 0);
test('home never writes weather cache into storage', storageData.wx_wcache_v1 === undefined && storageData.wx_wsum_v1 === undefined);
test('home fetch used beijing coordinates', fetchCalls.some(function (u) {
  return u.indexOf('latitude=39.90&longitude=116.41') > 0;
}));
equal('home registered crown timers are cancelled on hide later', typeof home.applyCrown, 'function');

home.onSwipe({ direction: 'left', distance: 120 });
equal('home swipe left switches to 上海', home.cityName, '上海');
test('home fetch used shanghai coordinates', fetchCalls.some(function (u) {
  return u.indexOf('latitude=31.23&longitude=121.47') > 0;
}));

fetchHandler = function (options) { options.success({ code: 500, data: '' }); };
home.onRefresh();
equal('home cached failure keeps rows', home.hasRows, true);
equal('home cached failure status', home.statusText, '缓存 ' + fixtureData.updatedAt);
home.switchCity(1);
equal('home switched to 广州', home.cityName, '广州');
equal('home empty failure title', home.stateTitle, '获取天气失败');
equal('home empty failure sub', home.stateSub, '广州 · 服务器 500');
test('home empty failure shows retry & hides rows', home.showRetry === true && home.hasRows === false && home.hasWeather === false);
equal('home empty temp placeholder', home.tempText, '--°');

fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
home.onRefresh();
test('home retry success restores weather', home.hasRows === true && home.hasWeather === true && home.rows.length === 7);
equal('home retry clears retry flag', home.showRetry, false);
home.onDayTap(5);
equal('day tap opens detail day 5', Session.getDetail().day, 5);
equal('day tap routes FIT detail', mocks['@system.router'].history.slice(-1)[0], 'pages/detail/detail');
home.onCities();
equal('home cities button routes', mocks['@system.router'].history.slice(-1)[0], 'pages/cities/cities');
home.onSettings();
equal('home settings button routes', mocks['@system.router'].history.slice(-1)[0], 'pages/settings/settings');
equal('home touch swipe left switches city', (function () {
  const before = home.cityName;
  home.onTouchStart({ touches: [{ clientX: 300, clientY: 240 }] });
  home.onTouchEnd({ touches: [{ clientX: 120, clientY: 240 }] });
  return home.cityName !== before;
})(), true);
home.onHide();
test('home hide clears timer & net', home._timer === 0 && Net.isBusy() === false);

/* ---- 圆屏首页 ---- */
Layout._reset();
setROUND();
Session._reset();
clearStorage();
Session.ensure(function () {});
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
mocks['@system.router'].history.length = 0;
const homeR = instantiatePage('entry/src/main/js/MainAbility/pages/index_r/index_r.js');
homeR.onInit();
homeR.onShow();
test('round home ready without redirect', homeR.ready === true && mocks['@system.router'].history.length === 0);
equal('round home renders weather', homeR.cityName + ' ' + homeR.tempText + ' ' + homeR.rows.length, '北京 -2° 7');
homeR.onHide();

/* ---- FIT 首页在圆屏设备上重定向到 index_r ---- */
Layout._reset();
setROUND();
Session._reset();
clearStorage();
mocks['@system.router'].history.length = 0;
const homeRedirect = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
homeRedirect.onInit();
test('FIT index redirects on round device', homeRedirect.ready === false &&
  mocks['@system.router'].history.slice(-1)[0] === 'pages/index_r/index_r');
homeRedirect.onDestroy();

/* ---- 城市管理 FIT ---- */
seedBeijing();
fetchHandler = function (options) { options.success({ code: 500, data: '' }); };
mocks['@system.router'].history.length = 0;
const cities = instantiatePage('entry/src/main/js/MainAbility/pages/cities/cities.js');
cities.onInit();
cities.onShow();
equal('cities rows = 3', cities.cityRows.length, 3);
equal('cities row0 active & sub', cities.cityRows[0].name + '|' + cities.cityRows[0].subText, '北京|当前城市');
equal('cities row0 temp', cities.cityRows[0].tempText, '-2°');
equal('cities row0 hasTemp & icon', cities.cityRows[0].hasTemp + '|' + cities.cityRows[0].iconPath, 'true|/common/wx_cloudy.png');
equal('cities row0 active card bg', cities.cityRows[0].cardBg, '#2C2C2E');
equal('cities row1 no cache temp', cities.cityRows[1].tempText + '|' + cities.cityRows[1].hasTemp, '--°|false');
cities.onCityTap(1);
equal('cities tap switches active', Session.get().active, '上海');
equal('cities tap routes home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
Session.setActive('北京');
cities.rebuild();
cities.onDeleteTap(1);
test('delete tap opens confirm', cities.showConfirm === true && cities.confirmName === '上海');
cities.onConfirmCancel();
test('confirm cancel closes overlay', cities.showConfirm === false && Session.get().cities.length === 3);
cities.onDeleteTap(1);
cities.onConfirmDelete();
equal('confirm delete removes city', Session.get().cities.length, 2);
equal('delete toast', cities.toastText, '已删除');
test('delete closes confirm', cities.showConfirm === false);
cities.onDeleteTap(0);
cities.onConfirmDelete();
equal('delete active city leaves one', Session.get().cities.length, 1);
equal('active switched after deleting active', Session.get().active, '广州');
cities.onDeleteTap(0);
test('cannot delete last city', cities.showConfirm === false && cities.toastText === '至少保留一个城市');
cities.onAdd();
equal('cities add button routes add page', mocks['@system.router'].history.slice(-1)[0], 'pages/add/add');
cities.onBack();
equal('cities back routes home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
cities.onHide();

/* ---- 添加城市 FIT ---- */
seedBeijing();
mocks['@system.router'].history.length = 0;
const add = instantiatePage('entry/src/main/js/MainAbility/pages/add/add.js');
add.onInit();
add.onShow();
equal('add default list = hot 16', add.cityRows.length, 16);
equal('add default section', add.sectionText, '热门城市 · 共 16 个');
equal('add default filter label', add.filterLabel, '全部');
equal('add 北京 status already added', add.cityRows[0].statusText + '|' + add.cityRows[0].statusColor, '已添加|#B3B3B8');
equal('add 深圳 status plus', add.cityRows[3].statusText + '|' + add.cityRows[3].statusColor, '+|#0091FF');
equal('add sub line uses province', add.cityRows[0].subText, '北京');
add.onFilterTap();
test('letters overlay opens with 3 pages', add.showLetters === true &&
  add.letterPage0.length === 9 && add.letterPage1.length === 9 && add.letterPage2.length === 9);
equal('letters page0 first/last', add.letterPage0[0].label + add.letterPage0[8].label, 'AI');
equal('letters page1 first/last', add.letterPage1[0].label + add.letterPage1[8].label, 'JR');
equal('letters page2 last is 全部 selected', add.letterPage2[8].label + '|' + add.letterPage2[8].letter + '|' + add.letterPage2[8].bg, '全部||#0091FF');
test('letters cells positioned on 3x3 grid', add.letterPage0[0].left === 32 && add.letterPage0[1].left === 152 &&
  add.letterPage0[3].left === 32 && add.letterPage0[3].top === 100);
add.onLetterChange({ index: 2 });
test('letter page change updates dots', add.letterPage === 2 && add.ldot3Bg === '#FFFFFF' && add.ldot1Bg === '#4A4A4E');
add.onLetterTap(0, 1);
equal('letter B filter applied', add.filterLetter, 'B');
equal('letter B hides overlay', add.showLetters, false);
equal('letter B label', add.filterLabel, 'B');
equal('letter B section', add.sectionText, '首字母 B · 共 22 个城市');
equal('letter B rows 22', add.cityRows.length, 22);
test('letter B includes 北京 as added', add.cityRows.some(function (r) { return r.name === '北京' && r.statusText === '已添加'; }));
test('letter B all rows have initial B and province sub', add.cityRows.every(function (r) {
  const c = Cities.find(r.name);
  return c && c.initial === 'B' && r.subText === c.prov;
}));
const firstNewIdx = add.cityRows.findIndex(function (r) { return r.statusText === '+'; });
test('letter B has non-added city', firstNewIdx >= 0);
const firstNewName = add.cityRows[firstNewIdx].name;
add.onCityTap(firstNewIdx);
test('adding city persists & sets active', Session.get().cities.length === 4 && Session.get().active === firstNewName);
equal('adding city routes home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
add.onShow();
add.onFilterTap();
add.onLetterTap(2, 8);
equal('全部 cell resets filter', add.filterLetter + '|' + add.filterLabel + '|' + add.cityRows.length, '|全部|16');
const bjIdx = add.cityRows.findIndex(function (r) { return r.name === '北京'; });
add.onCityTap(bjIdx);
equal('tapping existing city sets active', Session.get().active, '北京');
equal('tapping existing city still routes home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
['西安', '南京', '杭州', '成都'].forEach(function (n) { Session.addCity(Cities.find(n)); });
equal('filled to 8 cities', Session.get().cities.length, 8);
add.onFilterTap();
add.onLetterTap(0, 0);
equal('filter A rows 12', add.cityRows.length, 12);
const navCountBefore = mocks['@system.router'].history.length;
add.onCityTap(0);
test('full list rejects new city with toast', add.showToast === true && add.toastText === '最多添加 8 个城市' &&
  Session.get().cities.length === 8 && mocks['@system.router'].history.length === navCountBefore);
add.onHide();
add.onBack();
equal('add back routes home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');

/* ---- 圆屏添加城市 ---- */
Layout._reset();
setROUND();
Session._reset();
clearStorage();
Session.ensure(function () {});
const addR = instantiatePage('entry/src/main/js/MainAbility/pages/add_r/add_r.js');
addR.onInit();
addR.onShow();
addR.onFilterTap();
test('round add letters grid uses round coords', addR.letterPage0[0].left === 73 && addR.letterPage0[1].left === 185 &&
  addR.letterPage0[3].top === 95);
addR.onHide();

/* ---- 设置 FIT ---- */
seedBeijing();
brightnessMock.calls.length = 0;
mocks['@system.router'].history.length = 0;
const settings = instantiatePage('entry/src/main/js/MainAbility/pages/settings/settings.js');
settings.onInit();
settings.onShow();
equal('settings version line', settings.versionText, '轻鸿天气 v1.0.3 (1003)');
equal('settings default unit c selected', settings.cBg + '|' + settings.fBg, '#0091FF|#1C1C1E');
equal('settings default keepOn selected', settings.onBg + '|' + settings.offBg, '#0091FF|#1C1C1E');
test('settings show applies keep-screen-on', brightnessMock.keep === true);
settings.onUnitF();
equal('settings unit F selected', settings.fBg + '|' + settings.fColor, '#0091FF|#FFFFFF');
equal('settings unit F stored', Session.get().unit + '|' + storageData.wx_unit_v1, 'f|f');
settings.onUnitC();
equal('settings unit C selected', settings.cBg, '#0091FF');
settings.onKeepOff();
equal('settings keep-off stored', Session.get().keepOn + '|' + storageData.wx_keep_on_v1, 'false|0');
test('settings keep-off forwards brightness', brightnessMock.keep === false);
equal('settings keep-off selected', settings.offBg + '|' + settings.onBg, '#0091FF|#1C1C1E');
settings.onKeepOn();
test('settings keep-on forwards brightness', brightnessMock.keep === true && Session.get().keepOn === true);
settings.onSwipe({ direction: 'right', distance: 120 });
equal('settings swipe right routes home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
settings.onBack();
equal('settings back routes home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
settings.onHide();

/* ---- 日详情 FIT ---- */
seedBeijing();
mocks['@system.router'].history.length = 0;
const detail = instantiatePage('entry/src/main/js/MainAbility/pages/detail/detail.js');
detail.onInit();
detail.onShow();
equal('detail title', detail.titleText, '周四 12/24');
equal('detail city', detail.cityName, '北京');
equal('detail cond & icon', detail.condText + '|' + detail.iconPath, '阴|/common/wx_cloudy.png');
equal('detail range', detail.rangeText, '最高 0°  最低 -5°');
equal('detail pop', detail.popText, '降水概率 0%');
equal('detail metric count (page 0)', detail.metricRows.length, 4);
equal('detail extra metric count (page 1)', detail.extraRows.length, 3);
equal('detail metric labels page 0', detail.metricRows.map(function (m) { return m.label; }).join(','),
  '体感温度,相对湿度,降水量,紫外线');
equal('detail metric labels page 1', detail.extraRows.map(function (m) { return m.label; }).join(','),
  '风向风速,最大风速,气压');
equal('detail metric feels', detail.metricRows[0].value, '-4° / -9°');
equal('detail metric humidity range', detail.metricRows[1].value, '33% ~ 66%');
equal('detail metric precip', detail.metricRows[2].value, '0.0 mm · 0%');
equal('detail metric uv on page 0', detail.metricRows[3].value, '2.2 低');
test('detail metric wind on extraRows', detail.extraRows[0].value.indexOf('东南风 ') === 0 && detail.extraRows[0].value.indexOf(' km/h') > 0);
equal('detail metric windMax on extraRows', detail.extraRows[1].value, '9 km/h');
equal('detail metric pressure on extraRows', detail.extraRows[2].value, '1026 hPa');
equal('detail metric FIT tops page 0', detail.metricRows[0].top + ',' + detail.metricRows[3].top, '244,370');
equal('detail metric FIT tops page 1', detail.extraRows[0].top + ',' + detail.extraRows[2].top, '136,256');
equal('detail hourly count', detail.hourRows.length, 8);
equal('detail hour0', detail.hourRows[0].time + '|' + detail.hourRows[0].tempText + '|' + detail.hourRows[0].popText, '00:00|-2°|0%');
equal('detail hour0 icon', detail.hourRows[0].iconPath, '/common/wx_cloudy.png');
equal('detail hour FIT tops', detail.hourRows[0].top + ',' + detail.hourRows[7].top, '120,342');
equal('detail hour FIT lefts', detail.hourRows[0].left + ',' + detail.hourRows[1].left, '28,212');
equal('detail sun text', detail.sunText, '日出 07:33 · 日落 16:54');
equal('detail sunrise/sunset split', detail.sunriseText + '|' + detail.sunsetText, '07:33|16:54');
detail.onDetailChange({ index: 1 });
test('detail page 1 dots update', detail.detailPage === 1 && detail.dot2Bg === '#FFFFFF' && detail.dot1Bg === '#4A4A4E' && detail.dot3Bg === '#4A4A4E');
detail.onDetailChange({ index: 2 });
test('detail page 2 dot3 active', detail.detailPage === 2 && detail.dot3Bg === '#FFFFFF' && detail.dot3W === 18);
detail.nextDay();
equal('detail next day title', detail.titleText, '周五 12/25');
equal('detail next day stored', Session.getDetail().day, 1);
equal('detail next day range', detail.rangeText, '最高 -1°  最低 -9°');
equal('detail next day sunrise/sunset', detail.sunText, '日出 07:34 · 日落 16:54');
detail.onSwipe({ direction: 'left', distance: 120 });
equal('detail swipe left goes next day', Session.getDetail().day, 2);
detail.onSwipe({ direction: 'right', distance: 120 });
equal('detail swipe right returns home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
Session.setUnit('f');
Session.openDetail(0);
detail.rebuild();
equal('detail Fahrenheit range', detail.rangeText, '最高 32°  最低 24°');
equal('detail Fahrenheit feels', detail.metricRows[0].value, '25° / 16°');
equal('detail Fahrenheit hour0', detail.hourRows[0].tempText, '29°');
Session.setUnit('c');
detail.onTouchStart({ touches: [{ clientX: 320, clientY: 200 }] });
detail.onTouchEnd({ touches: [{ clientX: 120, clientY: 200 }] });
equal('detail touch right returns home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
detail.onBack();
equal('detail back returns home', mocks['@system.router'].history.slice(-1)[0], 'pages/index/index');
detail.onHide();

/* ---- 日详情 ROUND ---- */
Layout._reset();
setROUND();
Session._reset();
clearStorage();
Session.ensure(function () {});
Session.setWeather('北京', JSON.parse(JSON.stringify(fixtureData)));
Session.setActive('北京');
Session.openDetail(0);
const detailR = instantiatePage('entry/src/main/js/MainAbility/pages/detail_r/detail_r.js');
detailR.onInit();
detailR.onShow();
equal('round detail title', detailR.titleText, '周四 12/24');
equal('round detail metrics page 0 (4 rows)', detailR.metricRows.length, 4);
equal('round detail extra metrics page 1 (3 rows)', detailR.extraRows.length, 3);
equal('round detail metric tops page 0', detailR.metricRows[0].top + ',' + detailR.metricRows[3].top, '228,345');
equal('round detail metric tops page 1', detailR.extraRows[0].top + ',' + detailR.extraRows[2].top, '124,236');
equal('round detail hour tops', detailR.hourRows[0].top + ',' + detailR.hourRows[7].top, '124,316');
equal('round detail hour0 time', detailR.hourRows[0].time, '00:00');
detailR.onHide();

/* ---- 圆屏城市管理 ---- */
Layout._reset();
setROUND();
Session._reset();
clearStorage();
Session.ensure(function () {});
Session.setWeather('北京', JSON.parse(JSON.stringify(fixtureData)));
const citiesR = instantiatePage('entry/src/main/js/MainAbility/pages/cities_r/cities_r.js');
citiesR.onInit();
citiesR.onShow();
equal('round cities rows 3', citiesR.cityRows.length, 3);
equal('round cities temp', citiesR.cityRows[0].tempText, '-2°');
citiesR.onDeleteTap(1);
equal('round cities confirm open', citiesR.showConfirm, true);
citiesR.onConfirmCancel();
citiesR.onHide();

/* ---- 圆屏设置 ---- */
const settingsR = instantiatePage('entry/src/main/js/MainAbility/pages/settings_r/settings_r.js');
settingsR.onInit();
settingsR.onShow();
equal('round settings version', settingsR.versionText, '轻鸿天气 v1.0.3 (1003)');
settingsR.onUnitF();
equal('round settings unit F sync', settingsR.fBg, '#0091FF');
settingsR.onUnitC();
settingsR.onHide();

/* ---- 空数据详情降级与重试 ---- */
Session._reset();
Layout._reset();
setFIT();
clearStorage();
fetchHandler = function (options) { options.success({ code: 500, data: '' }); };
Session.ensure(function () {});
Session.openDetail(0);
const emptyDetail = instantiatePage('entry/src/main/js/MainAbility/pages/detail/detail.js');
emptyDetail.onInit();
emptyDetail.onShow();
equal('detail no data fetch failure title', emptyDetail.titleText, '加载失败');
equal('detail no data failure cond', emptyDetail.condText, '加载失败');
equal('detail no data failure stateSub', emptyDetail.stateSub, '请检查网络后重试');
test('detail no data has retry and no rows', emptyDetail.hasData === false && emptyDetail.showRetry === true &&
  emptyDetail.metricRows.length === 0 && emptyDetail.extraRows.length === 0 && emptyDetail.hourRows.length === 0);
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
emptyDetail.onRetry();
test('detail retry recovers from network failure', emptyDetail.hasData === true && emptyDetail.metricRows.length === 4 &&
  emptyDetail.extraRows.length === 3 && emptyDetail.hourRows.length === 8 && emptyDetail.showRetry === false);
emptyDetail.onHide();

/* ---- v1.0.1 跨页状态交接（LiteWearable 多页运行时内存不共享） ---- */
const curCity = Cities.find('上海');
const curUrl = Weather.buildCurrentUrl(curCity);
test('buildCurrentUrl lightweight current only', curUrl.indexOf('latitude=31.23&longitude=121.47') > 0 &&
  curUrl.indexOf('current=temperature_2m,weather_code,is_day') > 0 && curUrl.indexOf('daily=') < 0 && curUrl.indexOf('hourly=') < 0);
const parsedCur = Weather.parseCurrent(openMeteo);
equal('parseCurrent fixture temp', parsedCur.temp, -1.6);
equal('parseCurrent fixture icon', parsedCur.iconPath, '/common/wx_cloudy.png');
equal('parseCurrent fixture text', parsedCur.text, '阴');
equal('parseCurrent rejects empty json', Weather.parseCurrent('{}'), null);
equal('parseCurrent rejects bad json', Weather.parseCurrent('not-json'), null);

const sumEnc = Store.encodeSummaries({ '北京': { temp: -1.6, iconPath: '/common/wx_cloudy.png', updatedAt: '08:00', ts: 123 } });
equal('encodeSummaries compact', sumEnc, '北京|-1.6|/common/wx_cloudy.png|08:00|123');
const sumParsed = Store.parseSummaries(sumEnc + ';bad;上海|2|/x.png|08:01|456');
test('parseSummaries roundtrip & skips bad', sumParsed['北京'].temp === -1.6 && sumParsed['北京'].iconPath === '/common/wx_cloudy.png' &&
  sumParsed['北京'].ts === 123 && sumParsed['上海'].temp === 2 && !sumParsed['bad']);
equal('parseDetail roundtrip', Store.parseDetail('上海|3').city + '|' + Store.parseDetail('上海|3').day, '上海|3');
equal('parseDetail invalid', Store.parseDetail('bad|'), null);

clearStorage();
Session._reset();
Layout._reset();
setFIT();
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
const homeX = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
homeX.onInit();
homeX.onShow();
test('home refresh persists summary to sum.txt file', String(fileData[Store.F_SUM] || '').indexOf('北京|-1.6|/common/wx_cloudy.png|') === 0);
test('home refresh persists full weather cache to per-city file',
  String(fileData[Store.cityFileUri('北京')] || '').indexOf('1|北京|') === 0 &&
  u8len(fileData[Store.cityFileUri('北京')] || '') < 3600);
homeX.onDayTap(3);
equal('day tap persists detail handoff city|day', storageData.wx_detail_v1, '北京|3');
equal('day tap routes detail after save', mocks['@system.router'].history.slice(-1)[0], 'pages/detail/detail');
homeX.onHide();

// 模拟新页面运行时：清空 globalThis.__wxState 与 Layout/摘要内存缓存，仅保留 @system.storage 与 @system.file
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
fetchCalls.length = 0;
const detailX = instantiatePage('entry/src/main/js/MainAbility/pages/detail/detail.js');
detailX.onInit();
detailX.onShow();
equal('cross-page detail reads handoff city', detailX.cityName, '北京');
equal('cross-page detail reads handoff day', detailX.titleText, '周日 12/27');
equal('cross-page detail rendered metrics from file cache', detailX.metricRows.length + '|' + detailX.extraRows.length + '|' + detailX.hourRows.length, '4|3|8');
equal('cross-page detail cond from fixture', detailX.condText, fixtureData.days[3].text);
test('cross-page detail renders from persisted cache without network', fetchCalls.length === 0 && detailX.hasData === true);
detailX.onHide();

// 详情交接城市与当前 active 城市不同：不得回退到 active 城市
clearStorage();
Session._reset();
Layout._reset();
setFIT();
Session.ensure(function () {});
Session.setActive('北京');
Session.setWeather('北京', JSON.parse(JSON.stringify(fixtureData)));
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
Store.saveDetail('上海', 0);
Session._reset();
Layout._reset();
setFIT();
fetchCalls.length = 0;
const detailOther = instantiatePage('entry/src/main/js/MainAbility/pages/detail/detail.js');
detailOther.onInit();
detailOther.onShow();
equal('detail handoff overrides fallback active city', detailOther.cityName, '上海');
equal('detail handoff city renders title', detailOther.titleText, '周四 12/24');
test('detail handoff city fetch uses shanghai coords', fetchCalls.some(function (u) {
  return u.indexOf('latitude=31.23&longitude=121.47') > 0;
}));
detailOther.onHide();

// 详情页自行拉取失败：显示加载失败，并避免重复请求
clearStorage();
Session._reset();
Layout._reset();
setFIT();
fetchHandler = function (options) { options.success({ code: 500, data: '' }); };
Store.saveDetail('北京', 0);
Session._reset();
Layout._reset();
setFIT();
const detailFail = instantiatePage('entry/src/main/js/MainAbility/pages/detail/detail.js');
detailFail.onInit();
detailFail.onShow();
equal('detail auto fetch failure title', detailFail.titleText, '加载失败');
equal('detail auto fetch failure cond', detailFail.condText, '加载失败');
equal('detail auto fetch failure stateSub', detailFail.stateSub, '请检查网络后重试');
const failUrlsBefore = fetchCalls.length;
detailFail.rebuild();
equal('detail failure does not refetch on rebuild', fetchCalls.length, failUrlsBefore);
detailFail.onHide();

/* ---- 城市页跨页读取摘要 & 增量轻量刷新 ---- */
// sum.txt 文件中已有北京摘要，上海/广州缺失
fetchHandler = batchFetchHandler;
clearStorage();
Session._reset();
Layout._reset();
setFIT();
Store.mergeSummary('北京', -1.6, '/common/wx_cloudy.png', '08:00', new Date().getTime(), function () {});
test('summary merged into sum.txt file', String(fileData[Store.F_SUM] || '').indexOf('北京|-1.6|') >= 0);
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
fetchCalls.length = 0;
const citiesX = instantiatePage('entry/src/main/js/MainAbility/pages/cities/cities.js');
citiesX.onInit();
citiesX.onShow();
equal('cities cross-page rows 3', citiesX.cityRows.length, 3);
equal('cities cross-page summary temp shows without memory weather', citiesX.cityRows[0].tempText + '|' + citiesX.cityRows[0].hasTemp, '-2°|true');
equal('cities cross-page summary icon', citiesX.cityRows[0].iconPath, '/common/wx_cloudy.png');
const curFetches = fetchCalls.filter(function (u) { return u.indexOf('current=temperature_2m,weather_code,is_day') > 0; });
equal('cities merges missing summaries into 1 batch request', curFetches.length, 1);
test('cities batch request includes both missing cities and excludes fresh', curFetches[0].indexOf('latitude=31.23,23.13') > 0 &&
  curFetches[0].indexOf('longitude=121.47,113.28') > 0 && curFetches[0].indexOf('latitude=39.90') < 0 &&
  curFetches[0].indexOf('hourly=') < 0 && curFetches[0].indexOf('daily=') < 0);
equal('cities refreshed missing temps', citiesX.cityRows[1].tempText + '|' + citiesX.cityRows[2].tempText, '-2°|-2°');
test('cities refreshed summaries persisted to sum.txt', String(fileData[Store.F_SUM] || '').indexOf('上海|-1.6|') >= 0 &&
  String(fileData[Store.F_SUM] || '').indexOf('广州|-1.6|') >= 0);
citiesX.onHide();

// 再次进入全新运行时：无内存天气（含摘要内存缓存）且断网，也能从 sum.txt 文件显示温度与图标且不请求网络
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
fetchHandler = function (options) { options.fail({}, 0); };
fetchCalls.length = 0;
const citiesCold = instantiatePage('entry/src/main/js/MainAbility/pages/cities/cities.js');
citiesCold.onInit();
citiesCold.onShow();
equal('cities cold runtime shows persisted temps when offline', citiesCold.cityRows.map(function (r) { return r.tempText; }).join(','), '-2°,-2°,-2°');
test('cities cold runtime persisted icons', citiesCold.cityRows.every(function (r) { return r.hasTemp === true && r.iconPath === '/common/wx_cloudy.png'; }));
equal('cities cold runtime fresh summaries need zero network', fetchCalls.length, 0);
citiesCold.onHide();

// 圆屏城市页同样从持久化摘要显示
Layout._reset();
setROUND();
Session._reset();
Store._resetForTest();
const citiesRoundX = instantiatePage('entry/src/main/js/MainAbility/pages/cities_r/cities_r.js');
citiesRoundX.onInit();
citiesRoundX.onShow();
equal('round cities cold runtime persisted temps', citiesRoundX.cityRows[0].tempText, '-2°');
citiesRoundX.onHide();

// 首页刷新写入的摘要可直接被城市页读取（不经过任何直接 merge）
clearStorage();
Session._reset();
Layout._reset();
setFIT();
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
const homeY = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
homeY.onInit();
homeY.onShow();
homeY.onHide();
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
fetchHandler = batchFetchHandler;
fetchCalls.length = 0;
const citiesY = instantiatePage('entry/src/main/js/MainAbility/pages/cities/cities.js');
citiesY.onInit();
citiesY.onShow();
equal('cities reads summary written by home refresh', citiesY.cityRows[0].tempText, '-2°');
const liteFetchesY = fetchCalls.filter(function (u) { return u.indexOf('current=temperature_2m,weather_code,is_day') > 0; });
test('cities batches fetch for fresh home summary city', liteFetchesY.length === 1 &&
  liteFetchesY[0].indexOf('latitude=31.23,23.13') > 0 && liteFetchesY[0].indexOf('latitude=39.90') < 0);
citiesY.onHide();

/* ---- v1.0.2 低 fetch 性能优化：缓存秒开 / SWR / 并发保护 / 批量写入 ---- */
clearStorage();
let batchMergeOk = false;
Store.mergeSummaries([
  { name: '北京', temp: 1.2, iconPath: '/a.png', updatedAt: '08:00', ts: 100 },
  { name: '上海', temp: 2.3, iconPath: '/b.png', updatedAt: '08:01', ts: 200 }
], function (ok) { batchMergeOk = ok; });
const mergedSum = Store.parseSummaries(fileData[Store.F_SUM]);
test('mergeSummaries writes multiple summaries once', batchMergeOk === true && mergedSum['北京'].temp === 1.2 &&
  mergedSum['上海'].temp === 2.3 && mergedSum['上海'].ts === 200);

const batchCities8 = ['北京', '上海', '广州', '深圳', '成都', '杭州', '西安', '南京'].map(function (n) { return Cities.find(n); });
const batchUrl8 = Weather.buildBatchCurrentUrl(batchCities8);
test('batch current URL supports 8 cities in one query', batchUrl8.split('latitude=')[1].split('&')[0].split(',').length === 8 &&
  batchUrl8.split('longitude=')[1].split('&')[0].split(',').length === 8);

// 首次进入首页仍需请求；成功后持久化完整预报
clearStorage();
Session._reset();
Layout._reset();
setFIT();
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
fetchCalls.length = 0;
const homeWarm = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
homeWarm.onInit();
homeWarm.onShow();
equal('home warm first run fetches once', fetchCalls.length, 1);
const bjFileKey = Store.cityFileUri('北京');
test('home warm stores full cache to @system.file after fetch', String(fileData[bjFileKey] || '').indexOf('1|北京|') === 0);
const cacheBeijingRaw = fileData[bjFileKey];
homeWarm.onHide();

// 全新运行时再次进入首页：15 分钟内直接读持久化完整预报，零网络请求
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
fetchCalls.length = 0;
const homeReenter = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
homeReenter.onInit();
homeReenter.onShow();
test('home reenter fresh cache renders with zero fetch', homeReenter.cityName === '北京' &&
  homeReenter.tempText === '-2°' && homeReenter.rows.length === 7 && fetchCalls.length === 0 && Net.isBusy() === false);
// 页内切到无缓存城市才请求一次；切回仍新鲜的缓存城市不重复请求
homeReenter.switchCity(1);
equal('home switch to uncached city fetches once', fetchCalls.length, 1);
homeReenter.switchCity(-1);
test('home switch back to fresh memory city reuses cache', homeReenter.cityName === '北京' &&
  fetchCalls.length === 1 && homeReenter.tempText === '-2°');
homeReenter.onHide();

// 缓存过期：先秒开旧数据 + 后台刷新；刷新失败保留旧数据并标注「缓存 HH:MM」
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
Store.saveActive('北京');
fileData[bjFileKey] = cacheBeijingRaw;
ageWeatherCache(16 * 60 * 1000);
let pendingStale = null;
fetchHandler = function (options) { pendingStale = options; };
fetchCalls.length = 0;
const homeStale = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
homeStale.onInit();
homeStale.onShow();
test('home stale cache renders immediately while refreshing', homeStale.cityName === '北京' &&
  homeStale.tempText === '-2°' && homeStale.rows.length === 7 && fetchCalls.length === 1 && Net.isBusy() === true);
test('home stale refresh uses slim forecast URL', fetchCalls[0].indexOf('temporal_resolution=hourly_3') > 0 &&
  fetchCalls[0].indexOf('relative_humidity_2m_max') > 0);
fetchCalls.length = 0;
homeStale.onRefresh();
test('home manual refresh while slow fetch in flight does not restart', fetchCalls.length === 0 && Net.isBusy() === true);
pendingStale.success({ code: 500, data: '' });
test('home stale refresh failure keeps cached rows with offline label', homeStale.hasRows === true && homeStale.tempText === '-2°' &&
  homeStale.statusText.indexOf('缓存 ') === 0 && Net.isBusy() === false);
homeStale.onHide();

// 缓存过期后台刷新成功：更新内存/持久化缓存时间戳
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
Store.saveActive('北京');
ageWeatherCache(16 * 60 * 1000);
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
fetchCalls.length = 0;
const homeStaleOk = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
homeStaleOk.onInit();
homeStaleOk.onShow();
const cacheTsAfter = Number(String(fileData[bjFileKey] || '').split('|')[2]);
test('home stale refresh success refreshes cache timestamp', fetchCalls.length === 1 && homeStaleOk.rows.length === 7 &&
  homeStaleOk.statusText.indexOf('更新失败') < 0 && (new Date().getTime() - cacheTsAfter) < 5000);
homeStaleOk.onHide();

// 详情页：过期缓存先渲染 + 后台刷新，失败保留已显示数据
Store.saveDetail('北京', 0);
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
ageWeatherCache(16 * 60 * 1000);
let pendingDetail = null;
fetchHandler = function (options) { pendingDetail = options; };
fetchCalls.length = 0;
const detailStale = instantiatePage('entry/src/main/js/MainAbility/pages/detail/detail.js');
detailStale.onInit();
detailStale.onShow();
test('detail stale cache renders immediately while background refresh', detailStale.hasData === true &&
  detailStale.metricRows.length === 4 && detailStale.extraRows.length === 3 &&
  detailStale.hourRows.length === 8 && fetchCalls.length === 1 && Net.isBusy() === true);
pendingDetail.success({ code: 500, data: '' });
test('detail background refresh failure keeps cached metrics', detailStale.hasData === true &&
  detailStale.metricRows.length === 4 && detailStale.extraRows.length === 3 &&
  detailStale.hourRows.length === 8 && detailStale.titleText === '周四 12/24');
detailStale.onHide();

// 详情页：过期缓存后台刷新成功并更新持久化缓存
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
Store.saveDetail('北京', 0);
ageWeatherCache(16 * 60 * 1000);
fetchHandler = function (options) { options.success({ code: 200, data: openMeteo }); };
fetchCalls.length = 0;
const detailStaleOk = instantiatePage('entry/src/main/js/MainAbility/pages/detail/detail.js');
detailStaleOk.onInit();
detailStaleOk.onShow();
const detailCacheTs = Number(String(fileData[bjFileKey] || '').split('|')[2]);
test('detail background refresh success updates cache', fetchCalls.length === 1 &&
  detailStaleOk.metricRows.length === 4 && detailStaleOk.extraRows.length === 3 && detailStaleOk.hourRows.length === 8 &&
  (new Date().getTime() - detailCacheTs) < 5000);
detailStaleOk.onHide();

/* ============================ 静态结构与配置 ============================ */
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'entry/src/main/config.json'), 'utf8'));
equal('bundleName', config.app.bundleName, 'com.liteharmony.weather');
equal('vendor', config.app.vendor, 'liteharmony');
equal('versionName', config.app.version.name, '1.0.3');
equal('versionCode', config.app.version.code, 1003);
equal('api compatible 10', config.app.apiVersion.compatible, 40000010);
equal('api target 10', config.app.apiVersion.target, 40000010);
equal('deviceType', config.module.deviceType.join(','), 'liteWearable');
test('distroFilter includes rect & circle', config.module.distroFilter.screenShape.value.indexOf('rect') >= 0 &&
  config.module.distroFilter.screenShape.value.indexOf('circle') >= 0);
test('distroFilter includes 408*480 & 466*466', config.module.distroFilter.screenWindow.value.indexOf('408*480') >= 0 &&
  config.module.distroFilter.screenWindow.value.indexOf('466*466') >= 0);
const expectedPages = [
  'pages/index/index', 'pages/index_r/index_r',
  'pages/detail/detail', 'pages/detail_r/detail_r',
  'pages/cities/cities', 'pages/cities_r/cities_r',
  'pages/add/add', 'pages/add_r/add_r',
  'pages/settings/settings', 'pages/settings_r/settings_r'
];
equal('pages list is 10 dual-shape pages', config.module.js[0].pages.join(','), expectedPages.join(','));
test('INTERNET permission declared', config.module.reqPermissions.some(function (p) { return p.name === 'ohos.permission.INTERNET'; }));
test('app.js exists', fs.existsSync(path.join(MAIN, 'app.js')));
const wxIcons = ['sun', 'moon', 'partly', 'partly_night', 'cloudy', 'fog', 'drizzle', 'rain', 'heavy_rain', 'thunder', 'snow', 'sleet'];
const uiIcons = ['ic_back', 'ic_plus', 'ic_minus', 'ic_cities', 'ic_settings', 'ic_chevron_down'];
wxIcons.forEach(function (n) {
  const p = path.join(COMMON, 'wx_' + n + '.png');
  test('weather icon ' + n + '.png exists', fs.existsSync(p));
  if (fs.existsSync(p)) {
    const buf = fs.readFileSync(p);
    test('weather icon ' + n + '.png is 128x128 RGBA non-empty (' + buf.length + ' B)',
      buf.length > 1024 && buf.readUInt32BE(16) === 128 && buf.readUInt32BE(20) === 128 && buf[25] === 6);
  }
});
uiIcons.forEach(function (n) {
  test('ui icon ' + n + '.png exists', fs.existsSync(path.join(COMMON, n + '.png')));
});
test('shader.png exists', fs.existsSync(path.join(COMMON, 'shader.png')));
test('app icon 1024 source exists', fs.existsSync(path.join(ROOT, '应用图标.png')));
test('AppScope media icon exists', fs.existsSync(path.join(ROOT, 'AppScope/res/media/app_icon.png')));
test('entry media icons exist', fs.existsSync(path.join(ROOT, 'entry/src/main/resources/base/media/icon.png')) &&
  fs.existsSync(path.join(ROOT, 'entry/src/main/resources/base/media/icon_small.png')));
const appJson = fs.readFileSync(path.join(ROOT, 'AppScope/app.json5'), 'utf8');
test('AppScope app.json5 declares weather bundle', appJson.indexOf('com.liteharmony.weather') >= 0);
test('AppScope version 1.0.3 (1003)', appJson.indexOf('"versionName": "1.0.3"') >= 0 &&
  appJson.indexOf('"versionCode": 1003') >= 0);
const appStrings = fs.readFileSync(path.join(ROOT, 'AppScope/res/element/string.json'), 'utf8');
test('AppScope app_name is 轻鸿天气', appStrings.indexOf('轻鸿天气') >= 0);
const entryStrings = fs.readFileSync(path.join(ROOT, 'entry/src/main/resources/base/element/string.json'), 'utf8');
test('entry app_name/label is 轻鸿天气', entryStrings.indexOf('轻鸿天气') >= 0);
const colorJson = fs.readFileSync(path.join(ROOT, 'entry/src/main/resources/base/element/color.json'), 'utf8');
test('color.json has required colors', ['start_window_background', 'page_bg', 'page_fg'].every(function (k) {
  return colorJson.indexOf(k) >= 0;
}));
let maxPageSource = 0;
expectedPages.forEach(function (page) {
  const jsPath = path.join(MAIN, page + '.js');
  const hmlPath = path.join(MAIN, page + '.hml');
  const cssPath = path.join(MAIN, page + '.css');
  test('page files exist: ' + page, fs.existsSync(jsPath) && fs.existsSync(hmlPath) && fs.existsSync(cssPath));
  if (fs.existsSync(jsPath)) {
    const size = fs.statSync(jsPath).size;
    if (size > maxPageSource) maxPageSource = size;
    test('page JS source < 48KB: ' + page + ' (' + size + ' B)', size < 48 * 1024);
  }
  if (fs.existsSync(hmlPath)) {
    const hml = fs.readFileSync(hmlPath, 'utf8');
    test('page HML has ready gate & no input: ' + page, hml.indexOf('if="{{ready}}"') >= 0 && hml.indexOf('<input') < 0);
  }
  if (fs.existsSync(cssPath)) {
    const css = fs.readFileSync(cssPath, 'utf8');
    const want = page.indexOf('_r/') >= 0 ? 'width: 466px' : 'width: 408px';
    test('page CSS matches shape: ' + page, css.indexOf(want) >= 0);
  }
});
const profile = fs.readFileSync(path.join(ROOT, 'build-profile.json5'), 'utf8');
test('build-profile targets API 10', profile.indexOf('"4.0.0(10)"') >= 0 &&
  profile.indexOf('"5.0.0(12)"') < 0 &&
  fs.readFileSync(path.join(ROOT, 'build-profile.example.json5'), 'utf8').indexOf('"4.0.0(10)"') >= 0);
const layers = ['fit', 'round'];
test('all styles use static dual-shape directories', layers.every(function (k) {
  return fs.existsSync(path.join(MAIN, 'pages/index' + (k === 'round' ? '_r' : '')));
}));
const forbidden = [
  ['pages/index/index.js', /\binput\b/i],
  ['pages/add/add.js', /\binput\b/i]
];
let forbiddenHits = 0;
forbidden.forEach(function (item) {
  const text = fs.readFileSync(path.join(MAIN, item[0]), 'utf8');
  if (item[1].test(text)) forbiddenHits += 1;
});
equal('no input component usage in page scripts', forbiddenHits, 0);

/* ============================ v1.0.3 新增：UI 可读性 / 居中公式 / 触控与几何静态审计 ============================ */
function parseCss(text) {
  const map = {};
  const re = /\.([a-zA-Z0-9_-]+)\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(text))) {
    const props = {};
    m[2].split(';').forEach(function (pair) {
      const idx = pair.indexOf(':');
      if (idx > 0) props[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    });
    map[m[1]] = Object.assign(map[m[1]] || {}, props);
  }
  return map;
}
function cssBox(map, names) {
  const out = {};
  (Array.isArray(names) ? names : [names]).forEach(function (n) {
    const p = map[n] || {};
    Object.keys(p).forEach(function (k) { out[k] = p[k]; });
  });
  return out;
}
function px(v) {
  return parseFloat(String(v || '0'));
}

const centerPairs = {
  'index/index': [['retry-button', 'retry-text'], ['title-hot', 'city-title']],
  'index_r/index_r': [['retry-button', 'retry-text'], ['title-hot', 'city-title']],
  'detail/detail': [['d-retry', 'd-retry-text']],
  'detail_r/detail_r': [['d-retry', 'd-retry-text']],
  'cities/cities': [['confirm-btn', 'confirm-btn-text'], ['toast', 'toast-text']],
  'cities_r/cities_r': [['confirm-btn', 'confirm-btn-text'], ['toast', 'toast-text']],
  'add/add': [['letter-cell', 'letter-text'], ['toast', 'toast-text']],
  'add_r/add_r': [['letter-cell', 'letter-text'], ['toast', 'toast-text']],
  'settings/settings': [['seg', 'seg-text']],
  'settings_r/settings_r': [['seg', 'seg-text']]
};

expectedPages.forEach(function (page) {
  const shortKey = page.replace(/^pages\//, '');
  const isR = page.indexOf('_r/') >= 0;
  const minFont = isR ? 22 : 24;
  const css = fs.readFileSync(path.join(MAIN, page + '.css'), 'utf8');
  const hml = fs.readFileSync(path.join(MAIN, page + '.hml'), 'utf8');
  const map = parseCss(css);
  const sizes = [];
  const fre = /font-size\s*:\s*(\d+)px/g;
  let fm;
  while ((fm = fre.exec(css))) sizes.push(Number(fm[1]));
  test('UI font floor >= ' + minFont + 'px on all classes: ' + page,
    sizes.length >= 5 && sizes.every(function (s) { return s >= minFont; }));
  test('no font-weight/bold in CSS or HML: ' + page,
    css.indexOf('font-weight') < 0 && hml.indexOf('font-weight') < 0 && hml.toLowerCase().indexOf('bold') < 0);
  test('no bare text inside div (all text via <text>): ' + page, !/<div[^>]*>\s*[^<\s]/.test(hml));

  (centerPairs[shortKey] || []).forEach(function (pair) {
    const p = cssBox(map, pair[0]);
    const t = cssBox(map, pair[1]);
    const pw = px(p.width), ph = px(p.height);
    const th = px(t.height), tlh = px(t['line-height']), tt = px(t.top);
    test('centering formula exact (' + pair[0] + ' -> ' + pair[1] + '): ' + page,
      px(t.left) === 0 && t['text-align'] === 'center' && px(t.width) === pw &&
      th === tlh && Math.abs(tt - (ph - th) / 2) < 0.01);
  });

  // 触控热区
  if (map['corner-hot']) {
    test('corner touch hot >= 84x84: ' + page, px(map['corner-hot'].width) >= 84 && px(map['corner-hot'].height) >= 84);
  }
  if (map['nav-hot']) {
    test('detail back touch hot >= 84x84 & placed after swiper: ' + page,
      px(map['nav-hot'].width) >= 84 && px(map['nav-hot'].height) >= 84 &&
      hml.indexOf('class="nav-hot"') > hml.indexOf('</swiper>'));
  }
  if (map['del-hot']) {
    test('delete touch hot >= 84x84: ' + page, px(map['del-hot'].width) >= 84 && px(map['del-hot'].height) >= 84);
  }
  if (map['filter-hot']) {
    test('filter touch hot >= 84px tall: ' + page, px(map['filter-hot'].height) >= 84);
  }
  if (map['seg-hot']) {
    test('settings seg touch hot size: ' + page, isR
      ? (px(map['seg-hot'].width) >= 88 && px(map['seg-hot'].height) >= 76)
      : (px(map['seg-hot'].width) >= 108 && px(map['seg-hot'].height) >= 84));
  }
  if (map['day-hit']) {
    test('home day row touch hot: ' + page, isR ? px(map['day-hit'].height) >= 74 : px(map['day-hit'].height) >= 84);
  }
  if (map['add-hit']) {
    test('add row touch hot >= 84px tall: ' + page, px(map['add-hit'].height) >= 84);
  }
  if (map['city-main']) {
    test('city main touch hot size: ' + page, isR ? px(map['city-main'].height) >= 88 : px(map['city-main'].height) >= 104);
  }

  if (!isR) {
    // FIT 死区/纵向分区规范
    if (map['nav-title']) {
      test('FIT nav-title inside y24..72 title zone & safe column: ' + page,
        px(map['nav-title'].top) >= 24 && (px(map['nav-title'].top) + px(map['nav-title'].height)) <= 72 &&
        px(map['nav-title'].left) >= 104 && (px(map['nav-title'].left) + px(map['nav-title'].width)) <= 380);
    }
    if (map['corner-disc']) {
      const hmlCornerMatch = hml.match(/class="corner-hot\s+([^"\s]+)"/);
      const cornerCompanion = hmlCornerMatch ? hmlCornerMatch[1] : 'back-button';
      const cornerHotPos = cssBox(map, ['corner-hot', cornerCompanion]);
      test('FIT corner disc lands at (28,22): ' + page,
        (px(cornerHotPos.left) + px(map['corner-disc'].left)) === 28 &&
        (px(cornerHotPos.top) + px(map['corner-disc'].top)) === 22);
    }
    if (map['title-hot'] && map['city-button'] && map['settings-button']) {
      const titleL = px(map['title-hot'].left), titleR = titleL + px(map['title-hot'].width);
      test('FIT title-hot does not overlap left/right corner touch hots: ' + page,
        titleL >= (px(map['city-button'].left) + px(map['city-button'].width)) &&
        titleR <= px(map['settings-button'].left));
    }
    if (map['state-box'] && map['retry-button']) {
      test('FIT home state box & retry inside safe y>=120, bottom<=455: ' + page,
        px(map['state-box'].top) >= 120 &&
        (px(map['state-box'].top) + px(map['retry-button'].top) + px(map['retry-button'].height)) <= 455);
    }
    if (map['confirm-btn']) {
      test('FIT confirm buttons inside x[28,380] and bottom<=455: ' + page,
        px(map['cancel-btn'].left) >= 28 &&
        (px(map['delete-btn'].left) + px(map['delete-btn'].width)) <= 380 &&
        (px(map['confirm-btn'].top) + px(map['confirm-btn'].height)) <= 455);
    }
    if (map['toast']) {
      test('FIT toast above bottom fade band (bottom <= 436): ' + page,
        (px(map['toast'].top) + px(map['toast'].height)) <= 436);
    }
    if (map['day-list'] && map['day-card'] && map['shader']) {
      test('FIT home first day card fully above shader: ' + page,
        (px(map['day-list'].top) + px(map['day-card'].height)) <= px(map['shader'].top));
    }
    if (map['city-list'] && map['city-card'] && map['city-item']) {
      test('FIT cities first 2 cards fully above shader & 3rd peeks: ' + page,
        (px(map['city-list'].top) + px(map['city-item'].height) + px(map['city-card'].height)) <= px(map['shader'].top) &&
        (px(map['city-list'].top) + 2 * px(map['city-item'].height)) < px(map['shader'].top));
    }
    if (map['hour-row']) {
      test('FIT detail hourly grid last row bottom <= 420 (above dots 442): ' + page,
        (120 + 3 * 74 + px(map['hour-row'].height)) <= 442);
    }
  } else {
    // GT 圆屏安全圆检查（圆心 233,233）
    test('GT title horizontally centered on 233: ' + page, (function () {
      const t = map['nav-title'] || cssBox(map, 'city-title');
      const baseL = map['nav-title'] ? px(map['nav-title'].left) : (px(map['title-hot'].left) + px(map['city-title'].left));
      return Math.abs((baseL + px(t.width) / 2) - 233) <= 2;
    })());
    if (map['toast']) {
      test('GT toast above circle bottom fade: ' + page, (px(map['toast'].top) + px(map['toast'].height)) <= 430);
    }
  }
});

// FIT 死区圆抽检：首页 hero 图标右上角不在右上 r=64 死区圆内
const fitHomeCss = parseCss(fs.readFileSync(path.join(MAIN, 'pages/index/index.css'), 'utf8'));
const fitHeroIcon = cssBox(fitHomeCss, 'hero-icon');
const iconR = px(fitHeroIcon.left) + px(fitHeroIcon.width), iconT = px(fitHeroIcon.top);
test('FIT home hero-icon top-right corner outside r=64 dead-zone circle',
  Math.hypot(iconR - 344, iconT - 64) >= 64);

// GT 圆屏详情卡片外角距圆心 <222px（使用真实 detailR 计算出的网格坐标 + CSS 尺寸）
const gtDetailCss = parseCss(fs.readFileSync(path.join(MAIN, 'pages/detail_r/detail_r.css'), 'utf8'));
test('GT detail 8 hourly cards outer corners all inside r=222 safe circle', detailR.hourRows.length === 8 &&
  detailR.hourRows.every(function (h) {
    const r = gtDetailCss['hour-row'];
    const right = h.left + px(r.width), bottom = h.top + px(r.height);
    return Math.hypot(h.left - 233, h.top - 233) < 222 && Math.hypot(right - 233, bottom - 233) < 222 &&
      Math.hypot(right - 233, h.top - 233) < 222 && Math.hypot(h.left - 233, bottom - 233) < 222;
  }));
test('GT detail metric value right edge (incl 16px right-align overshoot) inside r=222 circle', (function () {
  const rowL = px(gtDetailCss['metric-row'].left);
  const vL = px(gtDetailCss['metric-value'].left), vW = px(gtDetailCss['metric-value'].width), vH = px(gtDetailCss['metric-value'].height);
  const allRows = detailR.metricRows.concat(detailR.extraRows);
  const rightEdge = rowL + vL + vW + 16;
  return allRows.length === 7 && allRows.every(function (m) {
    const relTop = m.top + 2;
    return Math.hypot(rightEdge - 233, relTop - 233) < 222 && Math.hypot(rightEdge - 233, (relTop + vH) - 233) < 222;
  });
})());

// 详情 HML 去除小字堆叠、3 分页与圆点齐全
expectedPages.filter(function (p) { return p.indexOf('detail') >= 0; }).forEach(function (page) {
  const hml = fs.readFileSync(path.join(MAIN, page + '.hml'), 'utf8');
  test('detail HML has 3 pages (metric/extra/hour) & 3 dots, no tiny sub-lines: ' + page,
    hml.indexOf('item) in metricRows') >= 0 && hml.indexOf('item) in extraRows') >= 0 &&
    hml.indexOf('item) in hourRows') >= 0 && hml.indexOf('dot3Bg') >= 0 &&
    hml.indexOf('sunriseText') >= 0 && hml.indexOf('sunsetText') >= 0 &&
    hml.indexOf('hour-cond') < 0 && hml.indexOf('hour-pop') < 0 && hml.indexOf('nav-city') < 0);
});
expectedPages.filter(function (p) { return p.indexOf('index') >= 0; }).forEach(function (page) {
  const hml = fs.readFileSync(path.join(MAIN, page + '.hml'), 'utf8');
  test('home HML omits tiny day-cond & status not clickable text link: ' + page,
    hml.indexOf('day-cond') < 0 && hml.indexOf('class="status-text"') >= 0);
});

// for 循环数据源与 item 字段绑定审计（防 'in rows' vs 'cityRows' 静默空白回归）
expectedPages.forEach(function (page) {
  const hml = fs.readFileSync(path.join(MAIN, page + '.hml'), 'utf8');
  const js = fs.readFileSync(path.join(MAIN, page + '.js'), 'utf8');
  const re = /for="\{\{\s*\(\s*([A-Za-z_$][\w$]*)\s*,\s*([A-Za-z_$][\w$]*)\s*\)\s+in\s+([A-Za-z_$][\w$]*)\s*\}\}"/g;
  let m;
  let checked = 0;
  let allOk = true;
  while ((m = re.exec(hml))) {
    checked += 1;
    const itVar = m[2], arr = m[3];
    const hasArr = new RegExp('\\b' + arr + '\\s*:\\s*\\[').test(js) || js.indexOf('this.' + arr + ' =') >= 0;
    const start = m.index;
    const nextFor = hml.indexOf('for="{{', start + 5);
    const seg = hml.slice(start, nextFor > 0 ? nextFor : start + 1600);
    const reP = new RegExp('\\b' + itVar + '\\.([A-Za-z_$][\\w$]*)', 'g');
    let mp;
    while ((mp = reP.exec(seg))) {
      if (js.indexOf(mp[1] + ':') < 0) allOk = false;
    }
    if (!hasArr) allOk = false;
  }
  test('HML for-loop array and item props all exist in page JS: ' + page, allOk && (checked > 0 || page.indexOf('settings') >= 0));
});
test('cities/add list loops bind cityRows not missing rows', ['cities/cities', 'cities_r/cities_r', 'add/add', 'add_r/add_r'].every(function (p) {
  const hml = fs.readFileSync(path.join(MAIN, 'pages/' + p + '.hml'), 'utf8');
  return hml.indexOf('item) in cityRows') >= 0 && hml.indexOf('item) in rows') < 0;
}));
test('home hero-temp and hero-cond hidden when no weather (empty/error state clean)', ['index/index', 'index_r/index_r'].every(function (p) {
  const hml = fs.readFileSync(path.join(MAIN, 'pages/' + p + '.hml'), 'utf8');
  const tLine = hml.split('\n').filter(function (l) { return l.indexOf('class="hero-temp"') >= 0; })[0] || '';
  const cLine = hml.split('\n').filter(function (l) { return l.indexOf('class="hero-cond"') >= 0; })[0] || '';
  return tLine.indexOf('if="{{hasWeather}}"') >= 0 && cLine.indexOf('if="{{hasWeather}}"') >= 0;
}));
test('GT hourly grid starts below nav-hot touch area (39+84=123)', detailR.hourRows.length === 8 && detailR.hourRows[0].top >= 124);


/* ============================ v1.0.3 新增：文件缓存 / storage <128B 守卫 / 多城隔离与离线冷启动 ============================ */
setFIT();
equal('fsq DIR is internal app sandbox', fsq.DIR, 'internal://app/wx');
equal('fsq read length limit is 3600', fsq.READ_LEN, 3600);
equal('fsq write budget is 3600 bytes', fsq.BUDGET, 3600);
test('fsq.u8 matches Buffer.byteLength for mixed unicode', fsq.u8('aé中🌧') === u8len('aé中🌧') && fsq.u8('🌧') === 4);
equal('fsq.u8 ascii', fsq.u8('abc'), 3);
equal('fsq.u8 2-byte char', fsq.u8('é'), 2);
equal('fsq.u8 3-byte CJK', fsq.u8('天'), 3);

// 多城完整预报持久化（8 城各自不同温度/高低温，验证分城文件隔离与容量）
clearStorage();
const multiNames = ['北京', '上海', '广州', '深圳', '成都', '杭州', '西安', '南京'];
const multiCities = multiNames.map(function (n) { return Cities.find(n); });
const expectedTemps = {};
const nowSeedTs = new Date().getTime();
multiNames.forEach(function (name, i) {
  const w = JSON.parse(JSON.stringify(fixtureData));
  w.current.temp = 10 + i * 3;         // 10,13,16,19,22,25,28,31
  w.current.feels = 8 + i * 3;
  w.days[0].tmax = 14 + i * 2;
  w.days[0].tmin = 4 + i * 2;
  w.updatedAt = '0' + (8 + (i % 10)) + ':15';
  expectedTemps[name] = w.current.temp;
  Store.saveCityWeather(name, w, nowSeedTs, function () {});
});
Store.saveCities(multiCities);
Store.saveActive('成都');
const cityFiles = multiNames.map(function (n) { return String(fileData[Store.cityFileUri(n)] || ''); });
test('8 city forecast files all exist and distinct', cityFiles.every(function (s) { return s.length > 500; }) &&
  (new Set(cityFiles)).size === 8);
test('every city forecast file < 3600B UTF-8 budget', cityFiles.every(function (s) { return u8len(s) <= 3600; }));
test('8 distinct hash filenames have zero collision',
  (new Set(multiNames.map(function (n) { return Store.cityFileUri(n); }))).size === 8);
test('sum.txt summary file stores all 8 cities compactly',
  u8len(fileData[Store.F_SUM] || '') > 50 && u8len(fileData[Store.F_SUM] || '') < 1200 &&
  Object.keys(Store.parseSummaries(fileData[Store.F_SUM] || '')).length === 8);
test('cities.txt stores 8-city list (exceeds storage 128B so must live in file)',
  u8len(fileData[Store.F_CITIES] || '') > 128 && Store.parseCities(fileData[Store.F_CITIES]).length === 8);
test('storage never holds weather or city list blobs',
  storageData.wx_wcache_v1 === undefined && storageData.wx_wsum_v1 === undefined && storageData.wx_cities_v1 === undefined);
test('all storage writes during 8-city seeding <= 110B and zero silent-drop attempts',
  storageAllWrites.length > 0 && storageAllWrites.every(function (w) { return w.bytes <= 110; }) && storageOversizeAttempts.length === 0);

// Store 自身 storage 写入硬守卫：>110B 直接拒绝且不调用原生 storage.set
let guardOk = true;
const stWritesBefore = storageAllWrites.length;
Store.saveDetail(new Array(40).join('长'), 1, function (ok) { guardOk = ok; });
equal('Store rejects storage write >110B with done(false)', guardOk, false);
equal('Store >110B rejection never calls native storage.set', storageAllWrites.length, stWritesBefore);

// 断网 / 未连手机冷启动：fresh 文件缓存零网络直接显示
const offlineFail = function (options) { options.fail({}, 0); };
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
Net.cancel();
fetchHandler = offlineFail;
fetchCalls.length = 0;
const offHome = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
offHome.onInit();
offHome.onShow();
equal('offline cold-start home loads persisted 8-city list', Session.get().cities.length, 8);
equal('offline cold-start home restores persisted active city 成都', offHome.cityName, '成都');
equal('offline cold-start home shows cached 成都 temperature from file', offHome.tempText, Weather.fmtTemp(expectedTemps['成都'], 'c'));
equal('offline cold-start home shows all 7 cached day rows', offHome.rows.length, 7);
equal('offline fresh file cache makes zero network requests', fetchCalls.length, 0);
offHome.switchCity(1);
equal('offline home switch to 杭州 reads its own cached file', offHome.cityName + '|' + offHome.tempText,
  '杭州|' + Weather.fmtTemp(expectedTemps['杭州'], 'c'));
equal('offline switch between cached cities still zero fetch', fetchCalls.length, 0);

// 离线跨页进入详情（独立页面运行时，仅靠 storage 小键交接 + @system.file 城市缓存）
offHome.onDayTap(2);
equal('offline day tap writes tiny handoff key to storage', storageData.wx_detail_v1, '杭州|2');
offHome.onHide();
Session._reset();
Store._resetForTest();
Layout._reset();
setFIT();
fetchCalls.length = 0;
const offDetail = instantiatePage('entry/src/main/js/MainAbility/pages/detail/detail.js');
offDetail.onInit();
offDetail.onShow();
const hzDay2 = Weather.decodeCache(cityFiles[5]).data.days[2];
equal('offline cross-page detail shows handoff city 杭州', offDetail.cityName, '杭州');
test('offline cross-page detail renders 4+3 metrics and 8 hourly from file', offDetail.hasData === true &&
  offDetail.metricRows.length === 4 && offDetail.extraRows.length === 3 && offDetail.hourRows.length === 8);
equal('offline cross-page detail renders target day 2 range of 杭州', offDetail.rangeText,
  '最高 ' + Weather.fmtTemp(hzDay2.tmax, 'c') + '  最低 ' + Weather.fmtTemp(hzDay2.tmin, 'c'));
equal('offline cross-page detail from fresh file cache makes zero fetch', fetchCalls.length, 0);
offDetail.onHide();

// 圆屏首页/详情离线读缓存
setROUND();
Session._reset();
Layout._reset();
Store._resetForTest();
fetchCalls.length = 0;
const offHomeR = instantiatePage('entry/src/main/js/MainAbility/pages/index_r/index_r.js');
offHomeR.onInit();
offHomeR.onShow();
equal('offline round home renders persisted 杭州 cache', offHomeR.cityName + '|' + offHomeR.tempText + '|' + offHomeR.rows.length,
  '杭州|' + Weather.fmtTemp(expectedTemps['杭州'], 'c') + '|7');
equal('offline round home zero fetch', fetchCalls.length, 0);
offHomeR.onHide();

// 缓存超过 15 分钟 + 断网：先渲染缓存，后台刷新失败后保留缓存并标注「缓存 HH:MM」
setFIT();
Store.saveActive('杭州');
ageWeatherCache(20 * 60 * 1000, '杭州');
Session._reset();
Layout._reset();
Store._resetForTest();
fetchHandler = offlineFail;
fetchCalls.length = 0;
const offStaleHome = instantiatePage('entry/src/main/js/MainAbility/pages/index/index.js');
offStaleHome.onInit();
offStaleHome.onShow();
equal('offline stale file cache attempted 1 background refresh', fetchCalls.length, 1);
test('offline stale refresh failure keeps cached weather visible', offStaleHome.hasRows === true &&
  offStaleHome.rows.length === 7 && offStaleHome.tempText === Weather.fmtTemp(expectedTemps['杭州'], 'c') &&
  offStaleHome.statusText.indexOf('缓存 ') === 0);
offStaleHome.onHide();

// 城市页离线（含过期 sum.txt 摘要刷新失败）仍显示全部 8 城缓存温度
const staleSum = Store.parseSummaries(fileData[Store.F_SUM]);
Object.keys(staleSum).forEach(function (k) { staleSum[k].ts = nowSeedTs - 60 * 60 * 1000; });
fileData[Store.F_SUM] = Store.encodeSummaries(staleSum);
Session._reset();
Layout._reset();
Store._resetForTest();
fetchHandler = offlineFail;
fetchCalls.length = 0;
const offCities = instantiatePage('entry/src/main/js/MainAbility/pages/cities/cities.js');
offCities.onInit();
offCities.onShow();
equal('offline cities shows all 8 persisted cities', offCities.cityRows.length, 8);
test('offline cities with stale summaries still shows all 8 cached temps after failed refresh',
  offCities.cityRows.every(function (r) { return r.hasTemp === true && r.tempText !== '--°' && !!r.iconPath; }));
test('offline cities attempted at most one merged batch refresh', fetchCalls.length <= 1);
offCities.onHide();

// 删城同步清理该城缓存文件（覆盖写空串，不依赖原生 delete）与 sum.txt 摘要
let rmFileOk = false;
Store.removeCityData('杭州', function (ok) { rmFileOk = ok; });
equal('removeCityData completes ok in serial queue', rmFileOk, true);
equal('removeCityData overwrites city file with empty string (no native delete)', fileData[Store.cityFileUri('杭州')], '');
test('removeCityData removes city from sum.txt but keeps others',
  Store.parseSummaries(fileData[Store.F_SUM])['杭州'] === undefined &&
  !!Store.parseSummaries(fileData[Store.F_SUM])['成都']);
let rmReload = 'unset';
Store.loadCityWeather('杭州', function (d) { rmReload = d; });
equal('removed city cache can no longer be loaded', rmReload, null);

test('read length passed to native @system.file always <= 3600', readOptionLengths.length > 0 &&
  readOptionLengths.every(function (n) { return n === 3600; }));
test('all native @system.file write payloads stay within 3600B budget', writePayloadBytes.length > 0 &&
  writePayloadBytes.every(function (n) { return n <= 3600; }));

// 旧版 storage 短数据只读回退（不写回 storage、不回写大对象）
clearStorage();
storageData.wx_cities_v1 = '西安|陕西|xian|34.34|108.94';
storageData.wx_wsum_v1 = '西安|5.5|/common/wx_sun.png|09:30|123';
let legacyLoaded = null;
Store.load(function (s) { legacyLoaded = s; });
equal('legacy short storage cities fallback loads', legacyLoaded && legacyLoaded.cities.map(function (c) { return c.name; }).join(','), '西安');
let legacySum = null;
Store.loadSummaries(function (m) { legacySum = m; });
equal('legacy short storage summary fallback loads', legacySum && legacySum['西安'] && legacySum['西安'].temp, 5.5);
equal('legacy fallback never writes back to storage', storageAllWrites.length, 0);

/* ============================ v1.0.3 新增：fsq 异步严格串行 / 合并 / 看门狗 / 预算边界 ============================ */
function fsqWrP(uri, text) {
  return new Promise(function (resolve) { fsq.wr(uri, text, resolve); });
}
function fsqRdP(uri) {
  return new Promise(function (resolve) { fsq.rd(uri, resolve); });
}
function sleepP(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}
async function waitFsqIdle() {
  for (let i = 0; i < 400; i += 1) {
    const s = fsq.stats();
    if (!s.busy && s.queued === 0 && s.inFlight === 0) return true;
    await sleepP(15);
  }
  return false;
}

async function runExtraAsyncTests() {
  fileControl.async = true;
  fileControl.delay = 4;
  clearPersisted();
  fsq._reset();
  fsq.setGap(8);

  // 1) 预算精确边界：3600B（1200 个中文×3B）允许写入，3601B 直接拒绝且不触碰原生 writeText
  const exact3600 = new Array(1201).join('天');
  const bUri = fsq.DIR + '/boundary.txt';
  const ok3600 = await fsqWrP(bUri, exact3600);
  equal('fsq allows exact 3600B UTF-8 write', ok3600, true);
  equal('fsq boundary file landed with exact 3600 bytes', u8len(fileData[bUri] || ''), 3600);
  const back3600 = await fsqRdP(bUri);
  equal('fsq readText length=3600 reads back full 3600B file', u8len(back3600), 3600);
  const wCountBeforeOversize = fileCounters.write;
  let overCalled = 0;
  const ok3601 = await new Promise(function (resolve) {
    fsq.wr(bUri, exact3600 + 'a', function (ok) { overCalled += 1; resolve(ok); });
  });
  equal('fsq rejects 3601B write with false', ok3601, false);
  equal('fsq oversize rejection does not call native writeText', fileCounters.write, wCountBeforeOversize);
  equal('fsq oversize rejection still calls business callback exactly once', overCalled, 1);
  equal('fsq oversize rejection leaves existing file content intact', u8len(fileData[bUri] || ''), 3600);
  await waitFsqIdle();

  // 2) 混合并发读写 + 业务回调内立即再读写（重入）：原生调用零并发、严格 S/E 交替
  const mergeUri = fsq.DIR + '/merge.txt';
  fileData[fsq.DIR + '/seed.txt'] = 'seed-content';
  fileData[fsq.DIR + '/seed2.txt'] = 'seed-two';
  fsq._reset();
  fileCounters.write = 0;
  nativeTimeline = [];
  mockNativeActive = 0;
  mockNativeMaxConcurrent = 0;
  let coalesceCbs = 0;
  const coalesceAllTrue = [];
  // 先排一个耗时读占住队列首项
  const blockerRead = fsqRdP(fsq.DIR + '/seed.txt');
  // 同步连发同 URI 三次写（此刻 busy=true，全部在 q 中排队）
  const cw1 = new Promise(function (r) { fsq.wr(mergeUri, 'coalesce-1', function (ok) { coalesceCbs += 1; coalesceAllTrue.push(ok); r(ok); }); });
  const cw2 = new Promise(function (r) { fsq.wr(mergeUri, 'coalesce-2', function (ok) { coalesceCbs += 1; coalesceAllTrue.push(ok); r(ok); }); });
  const cw3 = new Promise(function (r) { fsq.wr(mergeUri, 'coalesce-3', function (ok) { coalesceCbs += 1; coalesceAllTrue.push(ok); r(ok); }); });
  // 同时并发丢入多组互不相同的读写，且在业务回调里立刻继续读写制造嵌套
  const otherOps = [];
  for (let i = 0; i < 6; i += 1) {
    otherOps.push(fsqWrP(fsq.DIR + '/p' + i + '.txt', 'val-' + i));
    otherOps.push(fsqRdP(i % 2 === 0 ? (fsq.DIR + '/seed2.txt') : (fsq.DIR + '/missing-' + i + '.txt')));
  }
  let nestedBusySeen = null;
  let nestedInFlightSeen = null;
  const nestedDone = new Promise(function (resolve) {
    let left = 2;
    function oneDone() { left -= 1; if (left === 0) resolve(); }
    otherOps.push(new Promise(function (r) {
      fsq.wr(fsq.DIR + '/reenter-src.txt', 'src-v1', function (ok) {
        if (nestedBusySeen === null) {
          nestedBusySeen = fsq.stats().busy;
          nestedInFlightSeen = fsq.stats().inFlight;
          fsq.wr(fsq.DIR + '/reenter-dst.txt', 'from-business-cb', function (ok2) { oneDone(); r(ok2); });
          fsq.rd(fsq.DIR + '/reenter-src.txt', function (txt) { oneDone(); r(txt); });
        } else {
          oneDone();
          r(ok);
        }
      });
    }));
  });

  await Promise.all([blockerRead, cw1, cw2, cw3].concat(otherOps, [nestedDone]));
  await waitFsqIdle();

  test('fsq async mixed burst never exceeds 1 native I/O in flight (mock max=' + mockNativeMaxConcurrent + ')',
    mockNativeMaxConcurrent === 1);
  test('fsq.stats maxInFlight is 1 under concurrent load', fsq.stats().maxInFlight === 1);
  test('fsq business callbacks run before queue release (busy=true, inFlight=0)',
    nestedBusySeen === true && nestedInFlightSeen === 0);
  test('fsq nested business callbacks completed without deadlock', nestedBusySeen === true &&
    fileData[fsq.DIR + '/reenter-dst.txt'] === 'from-business-cb');
  test('fsq pending writes to same URI coalesce into 1 native writeText',
    coalesceCbs === 3 && coalesceAllTrue.length === 3 && coalesceAllTrue.every(Boolean) &&
    fileData[mergeUri] === 'coalesce-3' &&
    nativeTimeline.filter(function (s) { return s === 'S:write:' + mergeUri; }).length === 1);
  let alternationOk = nativeTimeline.length > 20 && nativeTimeline.length % 2 === 0;
  if (alternationOk) {
    for (let k = 0; k < nativeTimeline.length; k += 2) {
      const a = nativeTimeline[k], b = nativeTimeline[k + 1];
      if (a.indexOf('S:') !== 0 || b !== 'E:' + a.substring(2)) {
        alternationOk = false;
        break;
      }
    }
  }
  test('fsq native timeline strictly alternates S(op,uri)->E(op,uri) with zero callback-stack overlap', alternationOk);

  // 3) 目录已存在 mkdir fail 仍继续写；写失败后 dirOk 复位下次先重建目录
  await waitFsqIdle();
  fsq._reset(); // dirOk=false，而 fileDirs[DIR] 已为 true -> mock mkdir 走 fail 分支
  nativeTimeline = [];
  const okMkdirFail = await fsqWrP(fsq.DIR + '/after-mkdir-fail.txt', 'hello-dir');
  equal('write succeeds even when native mkdir fails because dir exists', okMkdirFail, true);
  equal('after-mkdir-fail file content correct', fileData[fsq.DIR + '/after-mkdir-fail.txt'], 'hello-dir');
  await waitFsqIdle();

  const mkdirBeforeFail = fileCounters.mkdir;
  fileControl.failNextWrite = true;
  const okFailWrite = await fsqWrP(fsq.DIR + '/will-fail.txt', 'bad');
  equal('failed native writeText reports false to business callback', okFailWrite, false);
  const okAfterFail = await fsqWrP(fsq.DIR + '/will-fail.txt', 'recovered');
  equal('write retry after failure succeeds and re-mkdirs directory', okAfterFail === true &&
    fileData[fsq.DIR + '/will-fail.txt'] === 'recovered' && fileCounters.mkdir > mkdirBeforeFail, true);
  await waitFsqIdle();

  // 4) 看门狗兜底：原生 readText 回调丢失时 1500ms 后放行队列且不永久卡死、回调只触发一次
  fsq._reset();
  nativeTimeline = [];
  mockNativeActive = 0;
  fileControl.dropNextRead = true;
  let wdReadCalls = 0;
  const wdReadP = new Promise(function (r) {
    fsq.rd(fsq.DIR + '/seed.txt', function (t) { wdReadCalls += 1; r(t); });
  });
  const wdWriteP = fsqWrP(fsq.DIR + '/after-watchdog.txt', 'after-timeout');
  const wdResults = await Promise.all([wdReadP, wdWriteP]);
  test('watchdog releases stuck read with empty string after 1500ms', wdResults[0] === '');
  test('watchdog read business callback fired exactly once', wdReadCalls === 1);
  test('queue continues writes after watchdog timeout (no deadlock)', wdResults[1] === true &&
    fileData[fsq.DIR + '/after-watchdog.txt'] === 'after-timeout');
  await sleepP(40); // 等 mock 清理模拟挂起操作计数的小定时器结束
  await waitFsqIdle();

  // 恢复同步 mock 默认配置，避免影响后续清理/退出
  fileControl.async = false;
  fileControl.delay = 2;
  fileControl.failNextWrite = false;
  fileControl.dropNextRead = false;
  fsq.setGap(16);
  fsq._reset();
  clearStorage();
}

function finish() {
  console.log('');
  console.log('max page source size: ' + maxPageSource + ' B');
  console.log('');
  if (failed) {
    console.error('FAILED ' + failed + ' / ' + (passed + failed));
    process.exit(1);
  } else {
    console.log('ALL PASSED ' + passed + ' / ' + (passed + failed));
    process.exit(0);
  }
}

runExtraAsyncTests().then(finish, function (err) {
  console.error('UNCAUGHT async smoke error: ' + (err && err.stack ? err.stack : err));
  failed += 1;
  finish();
});