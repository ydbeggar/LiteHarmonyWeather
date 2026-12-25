import Session from '../../common/session.js';
import Layout from '../../common/layout.js';
import Screen from '../../common/screen.js';
import Nav from '../../common/nav.js';
import Gesture from '../../common/gesture.js';

export default {
  data: {
    ready: false,
    versionText: '轻鸿天气 v1.0.2 (1002)',
    cBg: '#0091FF',
    cColor: '#FFFFFF',
    fBg: '#1C1C1E',
    fColor: '#B3B3B8',
    onBg: '#0091FF',
    onColor: '#FFFFFF',
    offBg: '#1C1C1E',
    offColor: '#B3B3B8'
  },

  onInit() {
    var that = this;
    this._active = false;
    this._state = Session.get();
    Layout.init(function () {
      that.ready = true;
      that.sync();
    });
    Session.ensure(function () {
      that.sync();
    });
  },

  onShow() {
    this._active = true;
    this.sync();
    Screen.apply(this._state.keepOn === true);
  },

  onHide() {
    this._active = false;
  },

  onDestroy() {
    this._active = false;
  },

  sync() {
    var st = this._state;
    var isC = st.unit !== 'f';
    this.cBg = isC ? '#0091FF' : '#1C1C1E';
    this.cColor = isC ? '#FFFFFF' : '#B3B3B8';
    this.fBg = isC ? '#1C1C1E' : '#0091FF';
    this.fColor = isC ? '#B3B3B8' : '#FFFFFF';
    var on = st.keepOn === true;
    this.onBg = on ? '#0091FF' : '#1C1C1E';
    this.onColor = on ? '#FFFFFF' : '#B3B3B8';
    this.offBg = on ? '#1C1C1E' : '#0091FF';
    this.offColor = on ? '#B3B3B8' : '#FFFFFF';
  },

  onUnitC() {
    Session.setUnit('c');
    this.sync();
  },

  onUnitF() {
    Session.setUnit('f');
    this.sync();
  },

  onKeepOn() {
    Session.setKeepOn(true);
    Screen.apply(true);
    this.sync();
  },

  onKeepOff() {
    Session.setKeepOn(false);
    Screen.apply(false);
    this.sync();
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