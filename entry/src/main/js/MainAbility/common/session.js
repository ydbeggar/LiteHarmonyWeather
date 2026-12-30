/**
 * 跨页会话状态：LiteWearable 每个页面打成独立 bundle，模块级变量不跨页共享；
 * 同一 VM 内的 globalThis 可跨页共享。城市/单位/常亮持久化由 common/store.js 负责，
 * 天气结果（最多 4 个城市）只放内存缓存。
 */
import Store from './sstore.js';

var fallback = null;
var waiters = [];
var MAX_CACHE = 4;

function blank() {
  return {
    cities: Store.defaultCities(),
    active: Store.defaultCities()[0].name,
    unit: 'c',
    keepOn: true,
    loaded: false,
    weather: {},
    weatherOrder: [],
    weatherErr: {},
    detail: { city: '', day: 0 }
  };
}

function root() {
  try {
    if (typeof globalThis === 'object' && globalThis) {
      return globalThis;
    }
  } catch (err) {
    /* ignore */
  }
  return null;
}

function get() {
  var g = root();
  if (g) {
    if (!g.__wxState) {
      g.__wxState = blank();
    }
    return g.__wxState;
  }
  if (!fallback) {
    fallback = blank();
  }
  return fallback;
}

function ensure(cb) {
  var st = get();
  if (st.loaded) {
    if (typeof cb === 'function') {
      cb(true);
    }
    return;
  }
  if (typeof cb === 'function') {
    waiters.push(cb);
  }
  if (st.loading) {
    return;
  }
  st.loading = true;
  Store.load(function (state) {
    st.cities = state.cities;
    st.active = state.active;
    st.unit = state.unit;
    st.keepOn = state.keepOn;
    st.loaded = true;
    st.loading = false;
    var queue = waiters;
    waiters = [];
    for (var i = 0; i < queue.length; i += 1) {
      try {
        queue[i](false);
      } catch (err) {
        /* ignore */
      }
    }
  });
}

function cityByName(name) {
  var st = get();
  for (var i = 0; i < st.cities.length; i += 1) {
    if (st.cities[i].name === name) {
      return st.cities[i];
    }
  }
  return null;
}

function currentCity() {
  var st = get();
  var c = cityByName(st.active);
  if (c) {
    return c;
  }
  c = st.cities[0];
  st.active = c ? c.name : '';
  return c || null;
}

function findCity(name) {
  return cityByName(name || get().active);
}

function setActive(name) {
  var st = get();
  if (!cityByName(name)) {
    return false;
  }
  if (st.active !== name) {
    st.active = name;
    Store.saveActive(name);
  }
  return true;
}

/** 首页左右滑动：在当前城市列表内循环切换。 */
function cycleActive(step) {
  var st = get();
  if (!st.cities.length) {
    return '';
  }
  var index = 0;
  for (var i = 0; i < st.cities.length; i += 1) {
    if (st.cities[i].name === st.active) {
      index = i;
      break;
    }
  }
  var next = (index + step + st.cities.length) % st.cities.length;
  st.active = st.cities[next].name;
  Store.saveActive(st.active);
  return st.active;
}

/** 添加或选中城市；已存在时不重复添加。返回 { status: 'added'|'exists'|'full'|'invalid', city } */
function addCity(city) {
  var st = get();
  if (!city || !city.name) {
    return { status: 'invalid', city: null };
  }
  if (cityByName(city.name)) {
    st.active = city.name;
    Store.saveActive(st.active);
    return { status: 'exists', city: cityByName(city.name) };
  }
  if (st.cities.length >= Store.MAX_CITIES) {
    return { status: 'full', city: null };
  }
  var record = {
    name: city.name,
    prov: city.prov || '',
    py: city.py || '',
    lat: Number(city.lat),
    lng: Number(city.lng),
    key: city.name
  };
  st.cities.push(record);
  st.active = record.name;
  Store.saveCities(st.cities);
  Store.saveActive(record.name);
  return { status: 'added', city: record };
}

function removeCity(name) {
  var st = get();
  if (st.cities.length <= 1) {
    return false;
  }
  var out = [];
  for (var i = 0; i < st.cities.length; i += 1) {
    if (st.cities[i].name !== name) {
      out.push(st.cities[i]);
    }
  }
  if (out.length === st.cities.length) {
    return false;
  }
  st.cities = out;
  delete st.weather[name];
  delete st.weatherErr[name];
  var order = [];
  for (var j = 0; j < st.weatherOrder.length; j += 1) {
    if (st.weatherOrder[j] !== name) {
      order.push(st.weatherOrder[j]);
    }
  }
  st.weatherOrder = order;
  if (st.active === name) {
    st.active = out[0].name;
    Store.saveActive(st.active);
  }
  Store.saveCities(st.cities);
  return true;
}

function getUnit() {
  return get().unit;
}

function setUnit(unit) {
  var st = get();
  st.unit = unit === 'f' ? 'f' : 'c';
  Store.saveUnit(st.unit);
}

function setKeepOn(on) {
  var st = get();
  st.keepOn = on === true;
  Store.saveKeepOn(st.keepOn);
}

function weatherOf(name) {
  return get().weather[name] || null;
}

function weatherErrorOf(name) {
  return get().weatherErr[name] || '';
}

function setWeather(name, data) {
  var st = get();
  st.weather[name] = data;
  delete st.weatherErr[name];
  // LRU：最多缓存 4 个城市，移除最旧且非当前城市
  var order = [];
  for (var i = 0; i < st.weatherOrder.length; i += 1) {
    if (st.weatherOrder[i] !== name) {
      order.push(st.weatherOrder[i]);
    }
  }
  order.push(name);
  while (order.length > MAX_CACHE) {
    var victim = '';
    for (var j = 0; j < order.length; j += 1) {
      if (order[j] !== st.active) {
        victim = order[j];
        break;
      }
    }
    if (!victim) {
      break;
    }
    delete st.weather[victim];
    var rest = [];
    for (var k = 0; k < order.length; k += 1) {
      if (order[k] !== victim) {
        rest.push(order[k]);
      }
    }
    order = rest;
  }
  st.weatherOrder = order;
}

function setWeatherError(name, message) {
  get().weatherErr[name] = message || '网络异常';
}

function openDetail(day) {
  var st = get();
  var d = Number(day) || 0;
  if (d < 0) {
    d = 0;
  }
  st.detail = { city: st.active, day: d };
  // 多页各自独立运行时，跨页交接必须落到 @system.storage
  Store.saveDetail(st.active, d);
}

function setDetail(city, day) {
  var st = get();
  var d = Number(day) || 0;
  if (d < 0) {
    d = 0;
  }
  st.detail = { city: city || st.active, day: d };
  return st.detail;
}

function getDetail() {
  var st = get();
  return { city: st.detail.city || st.active, day: st.detail.day || 0 };
}

function resetForTest() {
  waiters = [];
  fallback = null;
  var g = root();
  if (g) {
    g.__wxState = null;
  }
}

export default {
  get: get,
  ensure: ensure,
  currentCity: currentCity,
  findCity: findCity,
  setActive: setActive,
  cycleActive: cycleActive,
  addCity: addCity,
  removeCity: removeCity,
  getUnit: getUnit,
  setUnit: setUnit,
  setKeepOn: setKeepOn,
  weatherOf: weatherOf,
  weatherErrorOf: weatherErrorOf,
  setWeather: setWeather,
  setWeatherError: setWeatherError,
  openDetail: openDetail,
  setDetail: setDetail,
  getDetail: getDetail,
  _reset: resetForTest
};