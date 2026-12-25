/**
 * HTTP 文本请求（@system.fetch）。
 * - 手动跟随 3xx（最多 2 跳）：@system.fetch 在部分固件不自动跟随重定向；
 * - 超时统一返回 'timeout'；HTTP >= 400 返回 'http-<code>'；
 * - 同一时刻只保留一个请求（sequence 取消旧回调）。
 * - 低 fetch 性能设备默认超时放宽到 20s（v1.0.2），轻量请求由调用方指定较短超时。
 */
import fetch from '@system.fetch';

var sequence = 0;
var busy = false;
var currentTimer = 0;
var TIMEOUT_MS = 20000;

function originOf(url) {
  var idx = String(url).indexOf('://');
  if (idx < 0) {
    return '';
  }
  var start = idx + 3;
  var slash = String(url).indexOf('/', start);
  if (slash < 0) {
    return String(url);
  }
  return String(url).substring(0, slash);
}

function resolveUrl(currentUrl, location) {
  var loc = String(location || '');
  if (!loc) {
    return '';
  }
  if (loc.indexOf('http://') === 0 || loc.indexOf('https://') === 0) {
    return loc;
  }
  if (loc.indexOf('//') === 0) {
    return 'https:' + loc;
  }
  var origin = originOf(currentUrl);
  if (loc.charAt(0) === '/') {
    return origin + loc;
  }
  var base = String(currentUrl);
  var q = base.indexOf('?');
  if (q >= 0) {
    base = base.substring(0, q);
  }
  var hash = base.indexOf('#');
  if (hash >= 0) {
    base = base.substring(0, hash);
  }
  var slash = base.lastIndexOf('/');
  if (slash > 8) {
    base = base.substring(0, slash + 1);
  }
  return base + loc;
}

function headerOf(response, name) {
  var h = response ? (response.header || response.headers) : null;
  if (!h) {
    return '';
  }
  var want = String(name).toLowerCase();
  for (var k in h) {
    if (Object.prototype.hasOwnProperty.call(h, k) && String(k).toLowerCase() === want) {
      return String(h[k]);
    }
  }
  return '';
}

function request(url, callbacks, timeoutMs) {
  var cb = callbacks || {};
  var done = false;
  var limit = (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : TIMEOUT_MS;
  sequence += 1;
  var own = sequence;
  busy = true;

  function finish(ok, value) {
    if (done || own !== sequence) {
      return;
    }
    done = true;
    busy = false;
    if (currentTimer) {
      clearTimeout(currentTimer);
      currentTimer = 0;
    }
    if (ok) {
      if (typeof cb.onSuccess === 'function') {
        cb.onSuccess(value);
      }
    } else if (typeof cb.onFail === 'function') {
      cb.onFail(value);
    }
  }

  if (currentTimer) {
    clearTimeout(currentTimer);
  }
  currentTimer = setTimeout(function () {
    finish(false, 'timeout');
  }, limit);

  function attempt(target, depth) {
    if (done || own !== sequence) {
      return;
    }
    try {
      fetch.fetch({
        url: target,
        method: 'GET',
        responseType: 'text',
        header: {
          'Accept': 'application/json,text/plain,*/*',
          'Accept-Encoding': 'gzip, deflate'
        },
        success: function (response) {
          if (done || own !== sequence) {
            return;
          }
          var code = response && response.code ? Number(response.code) : 200;
          if (code >= 300 && code < 400) {
            var location = headerOf(response, 'location');
            var next = resolveUrl(target, location);
            if (next && depth < 2) {
              attempt(next, depth + 1);
            } else {
              finish(false, 'http-' + code);
            }
            return;
          }
          if (code >= 400) {
            finish(false, 'http-' + code);
            return;
          }
          var data = response ? response.data : '';
          if (typeof data !== 'string') {
            try {
              data = JSON.stringify(data);
            } catch (err) {
              data = '';
            }
          }
          if (!data) {
            finish(false, 'empty');
            return;
          }
          finish(true, data);
        },
        fail: function (data, code) {
          finish(false, Number(code) === 28 ? 'timeout' : 'network');
        }
      });
    } catch (err) {
      finish(false, 'exception');
    }
  }

  attempt(url, 0);
  return own;
}

function errorText(code) {
  var s = String(code || '');
  if (s === 'timeout') {
    return '请求超时';
  }
  if (s === 'empty') {
    return '返回数据为空';
  }
  if (s === 'exception') {
    return '请求异常';
  }
  if (s === 'network') {
    return '网络不可用';
  }
  if (s.indexOf('http-') === 0) {
    return '服务器 ' + s.substring(5);
  }
  if (s === 'parse') {
    return '数据格式异常';
  }
  return '网络异常';
}

export default {
  request: request,
  cancel: function () {
    sequence += 1;
    busy = false;
    if (currentTimer) {
      clearTimeout(currentTimer);
      currentTimer = 0;
    }
  },
  isBusy: function () {
    return busy;
  },
  resolveUrl: resolveUrl,
  originOf: originOf,
  errorText: errorText
};