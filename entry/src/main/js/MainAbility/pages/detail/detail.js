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
    hasData: false,
    titleText: '',
    cityName: '',
    condText: '',
    iconPath: '',
    rangeText: '',
    popText: '',
    metricRows: [],
    extraRows: [],
    hourRows: [],
    sunText: '',
    sunriseText: '',
    sunsetText: '',
    stateSub: '',
    showRetry: false,
    dot1Bg: '#FFFFFF',
    dot1Left: 179,
    dot1W: 18,
    dot2Bg: '#4A4A4E',
    dot2Left: 200,
    dot2W: 8,
    dot3Bg: '#4A4A4E',
    dot3Left: 216,
    dot3W: 8
  },

  onInit() {
    var that = this;
    this._active = false;
    this._layoutReady = false;
    this._stateReady = false;
    this._detailReady = false;
    this._fileChecked = {};
    this._readingCity = '';
    this._pendingCity = '';
    this._failed = {};
    this._state = Session.get();
    this.detailPage = 0;
    this.updateDots(0);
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
    this.trySync();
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
    if (!this._layoutReady || !this._stateReady || !this._detailReady) {
      return;
    }
    if (this._active) {
      this.ensureCityData();
    }
    this.rebuild();
  },

  targetCity() {
    var info = Session.getDetail();
    return Session.findCity(info.city) || Session.currentCity();
  },

  /**
   * 详情页按「目标城市」读取对应的本地缓存文件（不是只读 active 城市）：
   * 跨页独立运行、断网/未连手机时也能立即显示该城已缓存的指标与逐时预报。
   */
  ensureCityData() {
    var that = this;
    var city = this.targetCity();
    if (!city) {
      return;
    }
    var name = city.name;
    if (Session.weatherOf(name) || this._fileChecked[name]) {
      this._fileChecked[name] = true;
      return;
    }
    if (this._readingCity === name) {
      return;
    }
    this._readingCity = name;
    Store.loadCityWeather(name, function (dec) {
      if (that._readingCity === name) {
        that._readingCity = '';
      }
      that._fileChecked[name] = true;
      if (dec && dec.data && dec.data.days && dec.data.days.length && !Session.weatherOf(name)) {
        Session.setWeather(name, dec.data);
      }
      if (that._active) {
        that.rebuild();
      }
    });
  },

  updateDots(index) {
    var centers = Layout.isRound() ? [217, 233, 249] : [188, 204, 220];
    for (var i = 0; i < 3; i += 1) {
      var active = i === index;
      var left = centers[i] - (active ? 9 : 4);
      var w = active ? 18 : 8;
      var bg = active ? '#FFFFFF' : '#4A4A4E';
      if (i === 0) {
        this.dot1Left = left; this.dot1W = w; this.dot1Bg = bg;
      } else if (i === 1) {
        this.dot2Left = left; this.dot2W = w; this.dot2Bg = bg;
      } else {
        this.dot3Left = left; this.dot3W = w; this.dot3Bg = bg;
      }
    }
  },

  showBlank() {
    this.hasData = false;
    this.iconPath = '';
    this.rangeText = '';
    this.popText = '';
    this.metricRows = [];
    this.extraRows = [];
    this.hourRows = [];
    this.sunText = '';
    this.sunriseText = '';
    this.sunsetText = '';
  },

  showLoading(city) {
    this.showBlank();
    this.titleText = '加载中';
    this.cityName = city ? city.name : '';
    this.condText = '正在获取天气';
    this.stateSub = city ? (city.name + ' · 请稍候') : '请稍候';
    this.showRetry = false;
  },

  showFail(city) {
    this.showBlank();
    this.titleText = '加载失败';
    this.cityName = city ? city.name : '';
    this.condText = '加载失败';
    this.stateSub = '请检查网络后重试';
    this.showRetry = true;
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
        Store.saveCityWeather(name, parsed, ts, function () {});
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
    var city = this.targetCity();
    if (!city) {
      this.showBlank();
      this.titleText = '暂无数据';
      this.cityName = '';
      this.condText = '暂无数据';
      this.stateSub = '请返回首页刷新';
      this.showRetry = false;
      return;
    }
    this.cityName = city.name;
    var data = Session.weatherOf(city.name);
    if (!data || !data.days || !data.days.length) {
      if (this._failed[city.name]) {
        this.showFail(city);
        return;
      }
      this.showLoading(city);
      // 确认本地无缓存（_fileChecked）后才发起网络拉取；有本地缓存时零网络直接渲染
      if (this._fileChecked[city.name] && this._active && this._pendingCity !== city.name) {
        this.fetchWeather(city);
      }
      return;
    }
    var fetchedAt = Number(data.fetchedAt) || 0;
    var stale = !fetchedAt || (nowMs() - fetchedAt) >= FRESH_MS;
    if (stale && !this._failed[city.name] && this._fileChecked[city.name] &&
        this._active && this._pendingCity !== city.name) {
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
    this.showRetry = false;
    this.titleText = Weather.detailTitle(day.date);
    this.condText = day.text;
    this.iconPath = day.iconPath;
    this.rangeText = '最高 ' + Weather.fmtTemp(day.tmax, unit) + '  最低 ' + Weather.fmtTemp(day.tmin, unit);
    this.popText = '降水概率 ' + day.pop + '%';

    var vals = [
      Weather.fmtTemp(day.feelsMax, unit) + ' / ' + Weather.fmtTemp(day.feelsMin, unit),
      day.humMin + '% ~ ' + day.humMax + '%',
      Weather.fmtPrecip(day.precip) + ' · ' + day.pop + '%',
      day.windDirName + ' ' + day.windAvg + ' km/h',
      day.windMax + ' km/h',
      day.pressure + ' hPa',
      Weather.fmtUv(day.uv)
    ];
    var idx0 = [0, 1, 2, 6];
    var idx1 = [3, 4, 5];
    var mTop = round ? 228 : 244;
    var mStep = round ? 39 : 42;
    var metrics = [];
    for (var i = 0; i < idx0.length; i += 1) {
      metrics.push({
        top: mTop + i * mStep,
        label: ['体感温度', '相对湿度', '降水量', '紫外线'][i],
        value: vals[idx0[i]]
      });
    }
    this.metricRows = metrics;

    var eTop = round ? 124 : 136;
    var eStep = round ? 56 : 60;
    var extra = [];
    for (var k = 0; k < idx1.length; k += 1) {
      extra.push({
        top: eTop + k * eStep,
        label: ['风向风速', '最大风速', '气压'][k],
        value: vals[idx1[k]]
      });
    }
    this.extraRows = extra;

    var col0 = round ? 69 : 28;
    var colStep = round ? 172 : 184;
    var hTop = round ? 124 : 120;
    var hStep = round ? 64 : 74;
    var hours = [];
    for (var j = 0; j < day.hours.length; j += 1) {
      var h = day.hours[j];
      hours.push({
        left: col0 + (j % 2) * colStep,
        top: hTop + Math.floor(j / 2) * hStep,
        time: h.time,
        iconPath: h.iconPath,
        text: h.text,
        popText: h.pop + '%',
        tempText: Weather.fmtTemp(h.temp, unit)
      });
    }
    this.hourRows = hours;
    this.sunriseText = day.sunrise;
    this.sunsetText = day.sunset;
    this.sunText = '日出 ' + day.sunrise + ' · 日落 ' + day.sunset;
  },

  onDetailChange(event) {
    var index = event && event.index !== undefined ? Number(event.index) : 0;
    if (isNaN(index) || index < 0 || index > 2) {
      index = 0;
    }
    this.detailPage = index;
    this.updateDots(index);
  },

  onRetry() {
    var city = this.targetCity();
    if (!city) {
      return;
    }
    delete this._failed[city.name];
    if (this._pendingCity !== city.name) {
      this.fetchWeather(city);
    }
  },

  nextDay() {
    var info = Session.getDetail();
    var city = this.targetCity();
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
