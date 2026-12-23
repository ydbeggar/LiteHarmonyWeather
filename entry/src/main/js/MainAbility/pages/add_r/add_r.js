import Cities from '../../common/cities.js';
import Session from '../../common/session.js';
import Layout from '../../common/layout.js';
import Crown from '../../common/crown.js';
import Nav from '../../common/nav.js';
import Gesture from '../../common/gesture.js';

var TOAST_MS = 1800;
var LETTER_GROUPS = [
  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'],
  ['J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R'],
  ['S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', '']
];

export default {
  data: {
    ready: false,
    filterLetter: '',
    filterLabel: '全部',
    sectionText: '',
    cityRows: [],
    hasRows: false,
    showLetters: false,
    letterPage: 0,
    letterPage0: [],
    letterPage1: [],
    letterPage2: [],
    ldot1Bg: '#FFFFFF',
    ldot2Bg: '#4A4A4E',
    ldot3Bg: '#4A4A4E',
    showToast: false,
    toastText: ''
  },

  onInit() {
    var that = this;
    this._active = false;
    this._state = Session.get();
    this._toastTimer = 0;
    this._round = false;
    Layout.init(function (profile) {
      that._round = !!(profile && profile.round);
      that.ready = true;
      that.buildLetterPages();
      that.rebuildList();
      that.applyCrown();
    });
    Session.ensure(function () {
      that.rebuildList();
      that.applyCrown();
    });
  },

  onShow() {
    this._active = true;
    this.rebuildList();
    this.applyCrown();
  },

  onHide() {
    this._active = false;
    this.clearToast();
    Crown.cancel(this);
  },

  onDestroy() {
    this._active = false;
    this.clearToast();
    Crown.cancel(this);
  },

  applyCrown() {
    Crown.applyLater(this, [
      ['addList', this.hasRows && !this.showLetters]
    ]);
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

  buildLetterPages() {
    var round = !!this._round || Layout.isRound();
    var cols = round ? [73, 185, 297] : [32, 152, 272];
    var rows = round ? [28, 120, 212] : [8, 108, 208];
    var pages = [];
    for (var p = 0; p < 3; p += 1) {
      var group = LETTER_GROUPS[p];
      var cells = [];
      for (var i = 0; i < group.length; i += 1) {
        var letter = group[i];
        var selected = this.filterLetter === letter;
        cells.push({
          label: letter ? letter : '全部',
          letter: letter,
          left: cols[i % 3],
          top: rows[Math.floor(i / 3)],
          bg: selected ? '#0091FF' : '#1C1C1E'
        });
      }
      pages.push(cells);
    }
    this.letterPage0 = pages[0];
    this.letterPage1 = pages[1];
    this.letterPage2 = pages[2];
  },

  rebuildList() {
    var letter = this.filterLetter;
    var list = letter ? Cities.byLetter(letter) : Cities.hot();
    var st = this._state;
    var addedMap = {};
    for (var i = 0; i < st.cities.length; i += 1) {
      addedMap[st.cities[i].name] = true;
    }
    var rows = [];
    for (var j = 0; j < list.length; j += 1) {
      var c = list[j];
      var added = addedMap[c.name] === true;
      rows.push({
        index: j,
        name: c.name,
        subText: c.py + ' · ' + c.prov,
        statusText: added ? '已添加' : '+',
        statusColor: added ? '#8C8C8C' : '#0091FF'
      });
    }
    this.cityRows = rows;
    this.hasRows = rows.length > 0;
    if (letter) {
      this.sectionText = '首字母 ' + letter + ' · 共 ' + rows.length + ' 个城市';
    } else {
      this.sectionText = '热门城市 · 共 ' + rows.length + ' 个';
    }
  },

  setFilter(letter) {
    this.filterLetter = letter || '';
    this.filterLabel = this.filterLetter ? this.filterLetter : '全部';
    this.buildLetterPages();
    this.rebuildList();
  },

  onFilterTap() {
    this.showLetters = true;
    this.buildLetterPages();
    this.applyCrown();
  },

  onLettersClose() {
    this.showLetters = false;
    this.applyCrown();
  },

  onLetterChange(event) {
    var page = event && event.index !== undefined ? Number(event.index) : 0;
    if (isNaN(page) || page < 0 || page > 2) {
      page = 0;
    }
    this.letterPage = page;
    this.ldot1Bg = page === 0 ? '#FFFFFF' : '#4A4A4E';
    this.ldot2Bg = page === 1 ? '#FFFFFF' : '#4A4A4E';
    this.ldot3Bg = page === 2 ? '#FFFFFF' : '#4A4A4E';
  },

  onLetterTap(pageIndex, cellIndex) {
    var arr = pageIndex === 0 ? this.letterPage0 : (pageIndex === 1 ? this.letterPage1 : this.letterPage2);
    var cell = arr ? arr[Number(cellIndex)] : null;
    if (!cell) {
      return;
    }
    this.setFilter(cell.letter);
    this.showLetters = false;
    this.applyCrown();
  },

  onCityTap(index) {
    var row = this.cityRows[Number(index)];
    if (!row) {
      return;
    }
    var city = Cities.find(row.name);
    if (!city) {
      return;
    }
    var res = Session.addCity(city);
    if (res.status === 'full') {
      this.showToastMsg('最多添加 8 个城市');
      return;
    }
    Nav.go(Nav.HOME);
  },

  onBack() {
    Nav.go(Nav.HOME);
  },

  onSwipe(event) {
    if (this.showLetters) {
      return;
    }
    if (Gesture.swipeDir(event) === 'right') {
      this.onBack();
    }
  },

  onTouchStart(event) {
    if (this.showLetters) {
      return;
    }
    Gesture.remember(this, event);
  },

  onTouchEnd(event) {
    if (this.showLetters) {
      return;
    }
    if (Gesture.take(this, event) === 'right') {
      this.onBack();
    }
  }
};