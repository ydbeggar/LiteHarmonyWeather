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

function nowMs() {
  return new Date().getTime();
}

export default {
  data: {
    ready: false,
    cityName: '',
    tempText: '--°',
    condText: '正在获取…',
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
    Layout.init(function (profile) {
      if (profile.round) {
        // 圆屏设备：首启进入 FIT 首页静态页，立即替换到圆屏专用首页目录
        Nav.go(Nav.HOME);
        return;
      }
      that.ready = true;
      that.applyCrown();
    });
    Session.ensure(function () {
      that.syncFromState();
      if (that._active) {
        Screen.apply(that._state.keepOn);
        that.startAuto();
        that.refresh(false);
      }
      that.applyCrown();
    });
  },

  onShow() {
    var that = this;
    this._active = true;
    if (this._state.loaded) {
      this.syncFromState();
    }
    Session.ensure(function () {
      that.syncFromState();
      if (that._active) {
        Screen.apply(that._state.keepOn);
        that.startAuto();
        that.refresh(false);
      }
      that.applyCrown();
    });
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

  startAuto() {
    var that = this;
    if (this._timer) {
      return;
    }
    this._timer = setInterval(function () {
      that.refresh(true);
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
    this.statusText = errCode ? '更新失败' : (data.updatedAt + ' 更新');
    this.rows = rows;
    this.hasRows = rows.length > 0;
    this.hasWeather = true;
  },

  applyEmptyState(city, errCode) {
    this.cityName = city.name;
    this.iconPath = '';
    this.tempText = '--°';
    this.condText = errCode ? '加载失败' : '正在获取…';
    this.metaText = '';
    this.statusText = '';
    this.rows = [];
    this.hasRows = false;
    this.hasWeather = false;
    this.stateTitle = errCode ? '暂无法获取天气' : '正在获取天气';
    this.stateSub = errCode ? (city.name + ' · ' + Net.errorText(errCode)) : (city.name + ' · 全国 7 日预报');
    this.showRetry = !!errCode;
  },

  refresh(force) {
    if (!this._active || !this._state.loaded) {
      return;
    }
    var city = Session.currentCity();
    if (!city) {
      return;
    }
    var name = city.name;
    if (!force && this._pendingCity === name) {
      return;
    }
    if (this._hasPendingOther(name)) {
      Net.cancel();
    }
    if (!this._state.weather[name]) {
      this.condText = '正在获取…';
      this.stateTitle = '正在获取天气';
      this.stateSub = name + ' · 全国 7 日预报';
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
        Session.setWeather(name, parsed);
        // 持久化当前温度摘要：城市页在独立页面运行时也能显示温度
        if (parsed.current) {
          Store.mergeSummary(name, parsed.current.temp, parsed.current.iconPath, parsed.updatedAt, nowMs(), function () {});
        }
        if (that._state.active === name && that._active) {
          that.applyWeather(Session.currentCity(), parsed, '');
        }
      },
      onFail: function (code) {
        if (that._pendingCity === name) {
          that._pendingCity = '';
        }
        that.handleFail(name, code);
      }
    }, 12000);
  },

  _hasPendingOther: function (name) {
    return !!this._pendingCity && this._pendingCity !== name && Net.isBusy();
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
    // 多页各自独立运行：先把「城市 + 日索引」写入 @system.storage，再跳转详情页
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
    this._pendingCity = '';
    this.syncFromState();
    this.applyCrown();
    this.refresh(true);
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