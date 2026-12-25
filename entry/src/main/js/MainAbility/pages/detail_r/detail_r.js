import Net from '../../common/net.js';
import Weather from '../../common/weather.js';
import Session from '../../common/session.js';
import Store from '../../common/store.js';
import Layout from '../../common/layout.js';
import Nav from '../../common/nav.js';
import Gesture from '../../common/gesture.js';

var FETCH_TIMEOUT = 20000;
var FRESH_MS = 900000;

function nowMs() {
  return new Date().getTime();
}

export default {
  data: {
    ready: false,
    detailPage: 0,
    hasData: true,
    titleText: '',
    cityName: '',
    condText: '',
    iconPath: '',
    rangeText: '',
    popText: '',
    metricRows: [],
    hourRows: [],
    sunText: '',
    dot1Bg: '#FFFFFF',
    dot2Bg: '#4A4A4E'
  },

  onInit() {
    var that = this;
    this._active = false;
    this._layoutReady = false;
    this._stateReady = false;
    this._detailReady = false;
    this._cacheReady = false;
    this._cacheDecoded = null;
    this._pendingCity = '';
    this._failed = {};
    this._state = Session.get();
    // 同一运行时（或测试注入）内存中已有详情目标时立即使用；否则从 @system.storage 读取首页交接值
    if (this._state.detail && this._state.detail.city) {
      this._detailReady = true;
    }
    Layout.init(function () {
      that._layoutReady = true;
      that.ready = true;
      that.trySync();
    });
    Session.ensure(function () {
      that._stateReady = true;
      that.trySync();
    });
    if (!this._detailReady) {
      Store.loadDetail(function (info) {
        if (info && info.city) {
          Session.setDetail(info.city, info.day);
        }
        that._detailReady = true;
        that.trySync();
      });
    }
    Store.loadWeatherCache(function (raw) {
      that._cacheDecoded = Weather.decodeCache(raw);
      that._cacheReady = true;
      that.trySync();
    });
  },

  onShow() {
    this._active = true;
    this.trySync();
  },

  onHide() {
    this._active = false;
    Net.cancel();
    this._pendingCity = '';
  },

  onDestroy() {
    this._active = false;
    Net.cancel();
    this._pendingCity = '';
  },

  trySync() {
    if (!this._layoutReady || !this._stateReady || !this._detailReady || !this._cacheReady) {
      return;
    }
    this.rebuild();
  },

  showBlank() {
    this.hasData = false;
    this.iconPath = '';
    this.rangeText = '';
    this.popText = '';
    this.metricRows = [];
    this.hourRows = [];
    this.sunText = '';
  },

  showLoading(city) {
    this.showBlank();
    this.titleText = '加载中…';
    this.cityName = city ? city.name : '';
    this.condText = '正在获取天气';
  },

  showFail(city) {
    this.showBlank();
    this.titleText = '加载失败';
    this.cityName = city ? city.name : '';
    this.condText = '请返回首页重试';
  },

  fetchWeather(city) {
    var that = this;
    var name = city.name;
    this._pendingCity = name;
    Net.request(Weather.buildUrl(city), {
      onSuccess: function (text) {
        if (that._pendingCity === name) {
          that._pendingCity = '';
        }
        var parsed = Weather.parse(text);
        if (!parsed) {
          that._failed[name] = 'parse';
          if (that._active) {
            that.rebuild();
          }
          return;
        }
        delete that._failed[name];
        var ts = nowMs();
        parsed.fetchedAt = ts;
        Session.setWeather(name, parsed);
        if (parsed.current) {
          Store.mergeSummary(name, parsed.current.temp, parsed.current.iconPath, parsed.updatedAt, ts, function () {});
        }
        Store.saveWeatherCache(Weather.encodeCache(name, parsed, ts), function () {});
        if (that._active) {
          that.rebuild();
        }
      },
      onFail: function (code) {
        if (that._pendingCity === name) {
          that._pendingCity = '';
        }
        that._failed[name] = code || 'network';
        if (that._active) {
          that.rebuild();
        }
      }
    }, FETCH_TIMEOUT);
  },

  rebuild() {
    var info = Session.getDetail();
    var city = Session.findCity(info.city) || Session.currentCity();
    if (!city) {
      this.showBlank();
      this.titleText = '暂无数据';
      this.cityName = '';
      this.condText = '请返回首页刷新';
      return;
    }
    // 独立页面运行时优先用持久化完整预报秒开详情，不必每次等慢网络
    if (!Session.weatherOf(city.name) && this._cacheDecoded &&
        this._cacheDecoded.city === city.name && Session.findCity(city.name)) {
      var cached = this._cacheDecoded.data;
      if (cached && cached.days && cached.days.length) {
        cached.fetchedAt = this._cacheDecoded.ts || 0;
        Session.setWeather(city.name, cached);
      }
    }
    var data = Session.weatherOf(city.name);
    if (!data || !data.days || !data.days.length) {
      if (this._failed[city.name]) {
        this.showFail(city);
        return;
      }
      this.showLoading(city);
      if (this._pendingCity !== city.name) {
        this.fetchWeather(city);
      }
      return;
    }
    // 已有缓存先渲染（stale-while-revalidate）：超过 15 分钟才后台刷新，失败保留旧数据
    var fetchedAt = Number(data.fetchedAt) || 0;
    if (fetchedAt && (nowMs() - fetchedAt) >= FRESH_MS &&
        !this._failed[city.name] && this._pendingCity !== city.name) {
      this.fetchWeather(city);
    }
    var round = Layout.isRound();
    var unit = this._state.unit;
    var idx = Number(info.day) || 0;
    if (idx < 0) {
      idx = 0;
    }
    if (idx >= data.days.length) {
      idx = data.days.length - 1;
    }
    var day = data.days[idx];
    this.hasData = true;
    this.titleText = Weather.detailTitle(day.date);
    this.cityName = city.name;
    this.condText = day.text;
    this.iconPath = day.iconPath;
    this.rangeText = '最高 ' + Weather.fmtTemp(day.tmax, unit) + '  最低 ' + Weather.fmtTemp(day.tmin, unit);
    this.popText = '降水概率 ' + day.pop + '%';

    var rawMetrics = [
      ['体感温度', Weather.fmtTemp(day.feelsMax, unit) + ' / ' + Weather.fmtTemp(day.feelsMin, unit)],
      ['相对湿度', day.humMin + '% ~ ' + day.humMax + '%'],
      ['降水量', Weather.fmtPrecip(day.precip) + ' · ' + day.pop + '%'],
      ['风向风速', day.windDirName + ' ' + day.windAvg + ' km/h'],
      ['最大风速', day.windMax + ' km/h'],
      ['气压', day.pressure + ' hPa'],
      ['紫外线', Weather.fmtUv(day.uv)]
    ];
    var mTop = round ? 230 : 198;
    var mStep = round ? 25 : 34;
    var metrics = [];
    for (var i = 0; i < rawMetrics.length; i += 1) {
      metrics.push({
        top: mTop + i * mStep,
        label: rawMetrics[i][0],
        value: rawMetrics[i][1]
      });
    }
    this.metricRows = metrics;

    var hTop = round ? 150 : 132;
    var hStep = round ? 30 : 34;
    var hours = [];
    for (var j = 0; j < day.hours.length; j += 1) {
      var h = day.hours[j];
      hours.push({
        top: hTop + j * hStep,
        time: h.time,
        iconPath: h.iconPath,
        text: h.text,
        popText: h.pop + '%',
        tempText: Weather.fmtTemp(h.temp, unit)
      });
    }
    this.hourRows = hours;
    this.sunText = '日出 ' + day.sunrise + ' · 日落 ' + day.sunset;
  },

  onDetailChange(event) {
    var index = event && event.index !== undefined ? Number(event.index) : 0;
    if (isNaN(index) || index < 0 || index > 1) {
      index = 0;
    }
    this.detailPage = index;
    this.dot1Bg = index === 0 ? '#FFFFFF' : '#4A4A4E';
    this.dot2Bg = index === 1 ? '#FFFFFF' : '#4A4A4E';
  },

  nextDay() {
    var info = Session.getDetail();
    var city = Session.findCity(info.city) || Session.currentCity();
    var data = city ? Session.weatherOf(city.name) : null;
    if (!data || !data.days) {
      return;
    }
    var next = (Number(info.day) || 0) + 1;
    if (next >= data.days.length) {
      return;
    }
    Session.setDetail(city.name, next);
    Store.saveDetail(city.name, next, function () {});
    this.rebuild();
  },

  onBack() {
    Nav.go(Nav.HOME);
  },

  onSwipe(event) {
    var dir = Gesture.swipeDir(event);
    if (dir === 'right') {
      this.onBack();
    } else if (dir === 'left') {
      this.nextDay();
    }
  },

  onTouchStart(event) {
    Gesture.remember(this, event);
  },

  onTouchEnd(event) {
    var dir = Gesture.take(this, event);
    if (dir === 'right') {
      this.onBack();
    } else if (dir === 'left') {
      this.nextDay();
    }
  }
};