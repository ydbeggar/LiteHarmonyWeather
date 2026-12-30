import Weather from '../../common/weather.js';
import Session from '../../common/session.js';
import Store from '../../common/store.js';
import Layout from '../../common/layout.js';
import Crown from '../../common/crown.js';
import Net from '../../common/net.js';
import Nav from '../../common/nav.js';
import Gesture from '../../common/gesture.js';

var TOAST_MS = 1800;
var REFRESH_FRESH_MS = 900000;
var BATCH_TIMEOUT = 15000;

function nowMs() {
  return new Date().getTime();
}

export default {
  data: {
    ready: false,
    cityRows: [],
    hasRows: false,
    showConfirm: false,
    confirmName: '',
    showToast: false,
    toastText: ''
  },

  onInit() {
    var that = this;
    this._active = false;
    this._state = Session.get();
    this._pendingDelete = '';
    this._toastTimer = 0;
    this._summaries = {};
    this._summaryReady = false;
    this._fetching = false;
    this._fetchQueue = [];
    Layout.init(function () {
      that.ready = true;
      that.rebuild();
      that.applyCrown();
    });
    Session.ensure(function () {
      that.rebuild();
      that.applyCrown();
      that.startRefresh();
    });
    Store.loadSummaries(function (map) {
      that._summaries = map || {};
      that._summaryReady = true;
      that.rebuild();
      that.applyCrown();
      that.startRefresh();
    });
  },

  onShow() {
    this._active = true;
    this.rebuild();
    this.applyCrown();
    this.startRefresh();
  },

  onHide() {
    this._active = false;
    this.stopRefresh();
    this.clearToast();
    Crown.cancel(this);
  },

  onDestroy() {
    this._active = false;
    this.stopRefresh();
    this.clearToast();
    Crown.cancel(this);
  },

  stopRefresh() {
    this._fetching = false;
    this._fetchQueue = [];
    Net.cancel();
  },

  applyCrown() {
    Crown.applyLater(this, [
      ['citiesList', this.hasRows && !this.showConfirm]
    ]);
  },

  rebuild() {
    var st = this._state;
    var unit = st.unit;
    var rows = [];
    for (var i = 0; i < st.cities.length; i += 1) {
      var c = st.cities[i];
      var w = st.weather[c.name] || null;
      var s = this._summaries[c.name] || null;
      var hasTemp = false;
      var tempText = '--°';
      var iconPath = '';
      if (w && w.current) {
        hasTemp = true;
        tempText = Weather.fmtTemp(w.current.temp, unit);
        iconPath = w.current.iconPath || '';
      } else if (s && isFinite(Number(s.temp))) {
        hasTemp = true;
        tempText = Weather.fmtTemp(s.temp, unit);
        iconPath = s.iconPath || '';
      }
      var active = c.name === st.active;
      rows.push({
        index: i,
        name: c.name,
        subText: active ? '当前城市' : c.prov,
        tempText: tempText,
        iconPath: iconPath,
        hasTemp: hasTemp,
        active: active,
        cardBg: active ? '#2C2C2E' : '#1C1C1E',
        nameColor: active ? '#0091FF' : '#FFFFFF'
      });
    }
    this.cityRows = rows;
    this.hasRows = rows.length > 0;
  },

  /* 缺少摘要或摘要过期的城市合并为一次轻量多坐标 current 请求（最多 8 城 1 次往返）。 */
  startRefresh() {
    if (!this._active || !this._summaryReady || !this._state.loaded || this._fetching) {
      return;
    }
    var now = nowMs();
    var queue = [];
    for (var i = 0; i < this._state.cities.length; i += 1) {
      var c = this._state.cities[i];
      if (this._state.weather[c.name] && this._state.weather[c.name].current) {
        continue;
      }
      var s = this._summaries[c.name];
      var fresh = s && s.ts && (now - s.ts) < REFRESH_FRESH_MS && s.iconPath;
      if (!fresh) {
        queue.push(c);
      }
    }
    if (!queue.length) {
      return;
    }
    this._fetchBatch(queue);
  },

  _fetchBatch(queue) {
    var that = this;
    this._fetching = true;
    this._fetchQueue = queue;
    Net.request(Weather.buildBatchCurrentUrl(queue), {
      onSuccess: function (text) {
        if (!that._fetching) {
          return;
        }
        that._fetching = false;
        that._fetchQueue = [];
        var list = Weather.parseCurrentBatch(text, queue.length);
        if (!list || !list.length) {
          return;
        }
        var ts = nowMs();
        var at = Weather.hmNow();
        var updates = [];
        var changed = false;
        for (var i = 0; i < queue.length && i < list.length; i += 1) {
          var cur = list[i];
          var name = queue[i].name;
          if (!cur || !Session.findCity(name)) {
            continue;
          }
          that._summaries[name] = {
            temp: cur.temp,
            iconPath: cur.iconPath,
            updatedAt: at,
            ts: ts
          };
          updates.push({
            name: name,
            temp: cur.temp,
            iconPath: cur.iconPath,
            updatedAt: at,
            ts: ts
          });
          changed = true;
        }
        if (changed) {
          // 一次写入 sum.txt 持久化全部摘要，减少低速设备上的文件读写往返
          Store.mergeSummaries(updates, function () {});
          if (that._active) {
            that.rebuild();
            that.applyCrown();
          }
        }
      },
      onFail: function () {
        if (!that._fetching) {
          return;
        }
        that._fetching = false;
        that._fetchQueue = [];
      }
    }, BATCH_TIMEOUT);
  },

  clearToast() {
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = 0;
    }
    this.showToast = false;
  },

  showToastMsg(text) {
    var that = this;
    this.clearToast();
    this.toastText = text;
    this.showToast = true;
    this._toastTimer = setTimeout(function () {
      that._toastTimer = 0;
      that.showToast = false;
    }, TOAST_MS);
  },

  onCityTap(index) {
    var c = this._state.cities[Number(index)];
    if (!c) {
      return;
    }
    Session.setActive(c.name);
    Nav.go(Nav.HOME);
  },

  onDeleteTap(index) {
    var c = this._state.cities[Number(index)];
    if (!c) {
      return;
    }
    if (this._state.cities.length <= 1) {
      this.showToastMsg('至少保留一个城市');
      return;
    }
    this._pendingDelete = c.name;
    this.confirmName = c.name;
    this.showConfirm = true;
    this.applyCrown();
  },

  onConfirmCancel() {
    this._pendingDelete = '';
    this.showConfirm = false;
    this.applyCrown();
  },

  onConfirmDelete() {
    var name = this._pendingDelete;
    this._pendingDelete = '';
    this.showConfirm = false;
    if (name) {
      Session.removeCity(name);
      delete this._summaries[name];
      // 同步清理该城的本地缓存文件与 sum.txt 摘要，避免重启后残留
      Store.removeCityData(name);
    }
    this.rebuild();
    this.applyCrown();
    this.showToastMsg('已删除');
  },

  onAdd() {
    if (this._state.cities.length >= 8) {
      this.showToastMsg('最多添加 8 个城市');
      return;
    }
    Nav.go(Nav.ADD);
  },

  onBack() {
    Nav.go(Nav.HOME);
  },

  onSwipe(event) {
    if (Gesture.swipeDir(event) === 'right') {
      this.onBack();
    }
  },

  onTouchStart(event) {
    Gesture.remember(this, event);
  },

  onTouchEnd(event) {
    if (Gesture.take(this, event) === 'right') {
      this.onBack();
    }
  }
};