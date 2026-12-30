import Net from '../../common/net.js';
import Weather from '../../common/weather.js';
import Session from '../../common/session.js';
import Layout from '../../common/layout.js';
import Crown from '../../common/crown.js';
import Screen from '../../common/screen.js';
import Nav from '../../common/nav.js';
import Store from '../../common/store.js';
import Gesture from '../../common/gesture.js';

var REFRESH_MS = 900000;
var FETCH_TIMEOUT = 20000;

function nowMs() {
  return new Date().getTime();
}

function isFresh(data) {
  var at = Number(data && data.fetchedAt);
  return !!(at && (nowMs() - at) < REFRESH_MS);
}

export default {
  data: {
    ready: false,
    cityName: '',
    tempText: '--°',
    condText: '正在获取',
    metaText: '',
    iconPath: '',
    rows: [],
    hasRows: false,
    hasWeather: false,
    stateTitle: '正在获取天气',
    stateSub: '',
    showRetry: false,
    statusText: ''
  },

  onInit() {
    var that = this;
    this._active = false;
    this._timer = 0;
    this._state = Session.get();
    this._pendingCity = '';
    this._shownCity = '';
    this._stateReady = false;
    this._fileChecked = {};
    this._readingCity = '';
    Layout.init(function (profile) {
      if (profile.round) {
        // 圆屏设备：FIT 入口页立即替换到圆屏专用首页
        Nav.go(Nav.HOME);
        return;
      }
      that.ready = true;
      that.applyCrown();
    });
    Session.ensure(function () {
      that._stateReady = true;
      that.kick();
    });
  },

  onShow() {
    var that = this;
    this._active = true;
    this._state = Session.get();
    Session.ensure(function () {
      that._stateReady = true;
      that.kick();
    });
    if (this._state.loaded) {
      this.kick();
    }
    this.applyCrown();
  },

  onHide() {
    this._active = false;
    this.stopAuto();
    Net.cancel();
    this._pendingCity = '';
    Crown.cancel(this);
  },

  onDestroy() {
    this.onHide();
  },

  kick() {
    if (!this._stateReady || !this._state.loaded) {
      return;
    }
    this.syncFromState();
    if (this._active) {
      Screen.apply(this._state.keepOn);
      this.startAuto();
      this.ensureCityLoaded();
    }
    this.applyCrown();
  },

  /**
   * 打开软件优先读 @system.file 本地缓存，不再每次冷启动都拉天气：
   * 1. 内存已有该城天气 → 直接复用并按新鲜度判断；
   * 2. 内存没有 → 先读 internal://app/wx/w_<hash>.txt（一次只读一城小文件），读完立即渲染；
   * 3. 缓存 <15 分钟 refresh(false) 直接跳过网络；过期才后台刷新；断网失败保留缓存并显示「缓存 HH:MM」。
   */
  ensureCityLoaded() {
    var that = this;
    var city = Session.currentCity();
    if (!city || !this._state.loaded) {
      return;
    }
    var name = city.name;
    if (Session.weatherOf(name)) {
      this._fileChecked[name] = true;
      if (this._active) {
        this.refresh(false);
      }
      return;
    }
    if (this._fileChecked[name]) {
      if (this._active) {
        this.refresh(false);
      }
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
      if (dec && dec.data && dec.data.days && dec.data.days.length &&
          !Session.weatherOf(name) && Session.findCity(name)) {
        Session.setWeather(name, dec.data);
      }
      if (that._state.active === name) {
        that.syncFromState();
        if (that._active) {
          that.refresh(false);
        }
      }
      that.applyCrown();
    });
  },

  startAuto() {
    var that = this;
    if (this._timer) {
      return;
    }
    this._timer = setInterval(function () {
      that.refresh(false);
    }, REFRESH_MS);
  },

  stopAuto() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = 0;
    }
  },

  applyCrown() {
    Crown.applyLater(this, [
      ['homeList', this.hasRows]
    ]);
  },

  syncFromState() {
    var st = this._state;
    var city = Session.currentCity();
    if (!city) {
      return;
    }
    var name = city.name;
    this._shownCity = name;
    this.cityName = name;
    var data = st.weather[name] || null;
    if (data) {
      this._weather = data;
      this.applyWeather(city, data, st.weatherErr[name] || '');
    } else {
      this._weather = null;
      this.applyEmptyState(city, st.weatherErr[name] || '');
    }
  },

  applyWeather(city, data, errCode) {
    var unit = this._state.unit;
    var cur = data.current;
    var rows = [];
    for (var i = 0; i < data.days.length; i += 1) {
      var day = data.days[i];
      rows.push({
        index: i,
        dayText: Weather.dayLabel(day.date, i),
        dateText: Weather.dateShort(day.date),
        iconPath: day.iconPath,
        condText: day.text,
        tempText: Weather.fmtTempRange(day.tmax, day.tmin, unit)
      });
    }
    this.cityName = city.name;
    this.tempText = Weather.fmtTemp(cur.temp, unit);
    this.condText = cur.text;
    this.metaText = '体感 ' + Weather.fmtTemp(cur.feels, unit) + ' · 湿度 ' + cur.humidity + '%';
    this.iconPath = cur.iconPath;
    this.statusText = errCode ? ('缓存 ' + (data.updatedAt || '')) : (data.updatedAt + ' 更新');
    this.rows = rows;
    this.hasRows = rows.length > 0;
    this.hasWeather = true;
  },

  applyEmptyState(city, errCode) {
    this.cityName = city.name;
    this.iconPath = '';
    this.tempText = '--°';
    this.condText = errCode ? '加载失败' : '正在获取';
    this.metaText = '';
    this.statusText = '';
    this.rows = [];
    this.hasRows = false;
    this.hasWeather = false;
    this.stateTitle = errCode ? '获取天气失败' : '正在获取天气';
    this.stateSub = errCode ? (city.name + ' · ' + Net.errorText(errCode)) : (city.name + ' · 请稍候');
    this.showRetry = !!errCode;
  },

  refresh(force) {
    if (!this._active || !this._state.loaded) {
      return;
    }
    var c = Session.currentCity();
    var name = c ? c.name : '';
    // 未检查本地文件缓存前不抢先发网络请求，避免有新鲜本地缓存仍每次打开都拉取
    if (name && !this._fileChecked[name] && !Session.weatherOf(name) && !force) {
      this.ensureCityLoaded();
      return;
    }
    this._refreshNow(force);
  },

  _refreshNow(force) {
    if (!this._active || !this._state.loaded) {
      return;
    }
    var city = Session.currentCity();
    if (!city) {
      return;
    }
    var name = city.name;
    if (this._pendingCity === name && Net.isBusy()) {
      return;
    }
    if (this._pendingCity && this._pendingCity !== name && Net.isBusy()) {
      Net.cancel();
      this._pendingCity = '';
    }
    var existing = this._state.weather[name];
    if (!force && existing && isFresh(existing)) {
      return;
    }
    if (!force) {
      if (!this._autoTryAt) {
        this._autoTryAt = {};
      }
      var lastAuto = Number(this._autoTryAt[name] || 0);
      if (lastAuto && nowMs() - lastAuto < 60000) {
        return;
      }
      this._autoTryAt[name] = nowMs();
    }
    if (!existing) {
      this.condText = '正在获取';
      this.stateTitle = '正在获取天气';
      this.stateSub = name + ' · 请稍候';
      this.showRetry = false;
      this.hasWeather = false;
      this.hasRows = false;
    }
    this._pendingCity = name;
    var that = this;
    Net.request(Weather.buildUrl(city), {
      onSuccess: function (text) {
        if (that._pendingCity === name) {
          that._pendingCity = '';
        }
        var parsed = Weather.parse(text);
        if (!parsed) {
          that.handleFail(name, 'parse');
          return;
        }
        var ts = nowMs();
        parsed.fetchedAt = ts;
        Session.setWeather(name, parsed);
        // 落盘到 @system.file（该城独立预报文件 + sum.txt 摘要，统一走 fsq 串行队列）
        Store.saveCityWeather(name, parsed, ts, function () {});
        if (that._state.active === name && that._active) {
          that.applyWeather(Session.currentCity(), parsed, '');
          that.applyCrown();
        }
      },
      onFail: function (code) {
        if (that._pendingCity === name) {
          that._pendingCity = '';
        }
        that.handleFail(name, code);
      }
    }, FETCH_TIMEOUT);
  },

  handleFail(name, code) {
    Session.setWeatherError(name, code);
    if (!this._active || this._state.active !== name) {
      return;
    }
    var city = Session.currentCity();
    var cached = this._state.weather[name];
    if (cached) {
      this.applyWeather(city, cached, code);
    } else {
      this.applyEmptyState(city, code);
    }
  },

  onRefresh() {
    this.refresh(true);
  },

  onDayTap(index) {
    var idx = Number(index);
    if (isNaN(idx) || idx < 0) {
      idx = 0;
    }
    if (!this.hasRows) {
      return;
    }
    var city = Session.currentCity();
    if (!city) {
      return;
    }
    Session.openDetail(idx);
    var went = false;
    var timer = 0;
    function go() {
      if (went) {
        return;
      }
      went = true;
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      Nav.go(Nav.DETAIL);
    }
    timer = setTimeout(go, 200);
    Store.saveDetail(city.name, idx, go);
  },

  switchCity(step) {
    var name = Session.cycleActive(step);
    if (!name) {
      return;
    }
    this.syncFromState();
    this.applyCrown();
    this.ensureCityLoaded();
  },

  onCities() {
    Nav.go(Nav.CITIES);
  },

  onSettings() {
    Nav.go(Nav.SETTINGS);
  },

  onSwipe(event) {
    var dir = Gesture.swipeDir(event);
    if (dir === 'left') {
      this.switchCity(1);
    } else if (dir === 'right') {
      this.switchCity(-1);
    }
  },

  onTouchStart(event) {
    Gesture.remember(this, event);
  },

  onTouchEnd(event) {
    var dir = Gesture.take(this, event);
    if (dir === 'left') {
      this.switchCity(1);
    } else if (dir === 'right') {
      this.switchCity(-1);
    }
  }
};
