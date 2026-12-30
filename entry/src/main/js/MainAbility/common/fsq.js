import file from '@system.file';

/**
 * @system.file 全局严格串行队列（轻鸿天气 v1.0.3，纯 ES5、零正则）。
 *
 * 平台与稳定性约束（FIT 5 Pro / LiteWearable 真机结论）：
 * 1. 任何时刻只允许 1 个原生 @system.file 调用在飞（并发 read/write/mkdir 有系统崩溃风险）；
 *    所有读写共用同一条 FIFO，业务回调先执行完、隔 16ms 再派发下一个原生调用，绝不原生回调栈内重入。
 * 2. readText 单次上限 4096 字节（超限报 302）→ 读取固定 length=3600，写前强制 u8(text) <= BUDGET(3600)，
 *    超预算直接拒绝写入并回调 false，绝不把超大文件交给原生层。
 * 3. 首次写前必须 mkdir（recursive:true；目录已存在走 fail 也继续写）；写失败后 dirOk 复位，下次写先重建目录。
 * 4. 每个原生调用带看门狗（读 1500ms / 写 2000ms / mkdir 800ms）：回调丢失按期放行队列，绝不永久卡死；
 *    end() 有 fin 单次锁，迟到的原生回调不会二次释放或重复触发业务回调。
 * 5. 同一 URI 未执行的写请求自动合并为最新文本，防止频繁刷新堆积磁盘写任务。
 * 6. epoch 代次保护：_reset 清空全部未触发定时器并递增 epoch，旧会话迟到的回调直接忽略。
 */

var DIR = 'internal://app/wx';
var BUDGET = 3600;
var READ_LEN = 3600;
var GAP_MS = 16;
var READ_GUARD = 1500;
var WRITE_GUARD = 2000;
var MKDIR_GUARD = 800;
var MAX_QUEUE = 32;

var q = [];
var busy = false;
var dirOk = false;
var depth = 0;
var epoch = 1;
var inFlight = 0;
var maxInFlight = 0;
var totalOps = 0;
var timers = [];
var F = file;

function later(fn, ms) {
  var id = setTimeout(function () {
    for (var i = 0; i < timers.length; i += 1) {
      if (timers[i] === id) {
        timers.splice(i, 1);
        break;
      }
    }
    fn();
  }, ms);
  timers.push(id);
  return id;
}

function clearTimer(id) {
  if (!id) {
    return;
  }
  clearTimeout(id);
  for (var i = 0; i < timers.length; i += 1) {
    if (timers[i] === id) {
      timers.splice(i, 1);
      break;
    }
  }
}

function u8(s) {
  var str = String(s || '');
  var n = 0;
  for (var i = 0; i < str.length; i += 1) {
    var c = str.charCodeAt(i);
    if (c < 128) {
      n += 1;
    } else if (c < 2048) {
      n += 2;
    } else if (c >= 55296 && c <= 56319 && i + 1 < str.length) {
      n += 4;
      i += 1;
    } else {
      n += 3;
    }
  }
  return n;
}

function pump() {
  if (busy || q.length < 1) {
    return;
  }
  busy = true;
  var item = q.shift();
  var released = false;
  var ep = epoch;

  function rel() {
    if (released) {
      return;
    }
    released = true;
    if (ep !== epoch) {
      return;
    }
    if (depth > 0 || GAP_MS <= 0) {
      busy = false;
      pump();
    } else {
      later(function () {
        if (ep !== epoch) {
          return;
        }
        busy = false;
        pump();
      }, GAP_MS);
    }
  }

  depth += 1;
  try {
    item.run(rel);
  } catch (err) {
    rel();
  }
  depth -= 1;
}

function put(item) {
  if (q.length >= MAX_QUEUE) {
    return false;
  }
  q.push(item);
  pump();
  return true;
}

/** 带单次锁、代次保护与看门狗的原生调用包装：业务 done 先跑（busy 仍为 true），随后释放。 */
function runNative(rel, ms, dop, done) {
  var fin = false;
  var gt = 0;
  var ep = epoch;
  inFlight += 1;
  totalOps += 1;
  if (inFlight > maxInFlight) {
    maxInFlight = inFlight;
  }

  function end(ok, data) {
    if (fin || ep !== epoch) {
      return;
    }
    fin = true;
    inFlight -= 1;
    if (gt) {
      clearTimer(gt);
      gt = 0;
    }
    if (done) {
      try {
        done(ok, data);
      } catch (err) {
        /* 业务回调异常不阻断队列释放 */
      }
    }
    rel();
  }

  gt = later(function () {
    gt = 0;
    end(false, null);
  }, ms);
  try {
    dop(end);
  } catch (err) {
    end(false, null);
  }
}

function enqueueRead(uri, done) {
  var okPush = put({
    run: function (rel) {
      runNative(rel, READ_GUARD, function (end) {
        F.readText({
          uri: uri,
          encoding: 'UTF-8',
          length: READ_LEN,
          success: function (d) {
            var t = d && typeof d.text === 'string' ? d.text : '';
            if (t.length > READ_LEN) {
              t = t.substring(0, READ_LEN);
            }
            end(1, t);
          },
          fail: function () {
            end(0, '');
          }
        });
      }, function (ok, text) {
        if (typeof done === 'function') {
          done(ok && typeof text === 'string' ? text : '');
        }
      });
    }
  });
  if (!okPush && typeof done === 'function') {
    done('');
  }
}

function enqueueMkdir() {
  put({
    run: function (rel) {
      runNative(rel, MKDIR_GUARD, function (end) {
        F.mkdir({
          uri: DIR,
          recursive: true,
          success: function () {
            end(true, null);
          },
          fail: function () {
            /* 目录已存在时 fail 属正常，继续执行写 */
            end(true, null);
          }
        });
      }, null);
    }
  });
}

function enqueueWrite(uri, text, cbList) {
  var item = {
    uri: uri,
    text: text,
    cbs: cbList,
    run: function (rel) {
      runNative(rel, WRITE_GUARD, function (end) {
        F.writeText({
          uri: uri,
          text: item.text,
          encoding: 'UTF-8',
          append: false,
          success: function () {
            end(true, null);
          },
          fail: function () {
            end(false, null);
          }
        });
      }, function (ok) {
        if (!ok) {
          dirOk = false;
        }
        for (var i = 0; i < item.cbs.length; i += 1) {
          if (typeof item.cbs[i] === 'function') {
            try {
              item.cbs[i](ok);
            } catch (err) {
              /* ignore */
            }
          }
        }
      });
    }
  };
  var okPush = put(item);
  if (!okPush) {
    for (var j = 0; j < cbList.length; j += 1) {
      if (typeof cbList[j] === 'function') {
        cbList[j](false);
      }
    }
  }
}

/** 读小文件：done(text)，失败/超时/不存在返回空串 ''。 */
function rd(uri, done) {
  enqueueRead(uri, done);
}

/** 覆盖写小文件（强制 u8 <= BUDGET，同 URI 未执行写合并，写前确保目录）。done(ok)。 */
function wr(uri, text, done) {
  var s = typeof text === 'string' ? text : '';
  if (u8(s) > BUDGET) {
    if (typeof done === 'function') {
      done(false);
    }
    return;
  }
  // 合并队列中尚未开始执行的同 URI 写任务
  for (var i = 0; i < q.length; i += 1) {
    var it = q[i];
    if (it && it.cbs && it.uri === uri) {
      it.text = s;
      if (typeof done === 'function') {
        it.cbs.push(done);
      }
      pump();
      return;
    }
  }
  var cbList = typeof done === 'function' ? [done] : [];
  if (!dirOk) {
    dirOk = true;
    enqueueMkdir();
  }
  enqueueWrite(uri, s, cbList);
}

function stats() {
  return {
    queued: q.length,
    busy: busy,
    inFlight: inFlight,
    maxInFlight: maxInFlight,
    totalOps: totalOps
  };
}

export default {
  DIR: DIR,
  BUDGET: BUDGET,
  READ_LEN: READ_LEN,
  rd: rd,
  wr: wr,
  u8: u8,
  stats: stats,
  setGap: function (ms) {
    GAP_MS = typeof ms === 'number' && ms >= 0 ? ms : 16;
  },
  _reset: function () {
    q = [];
    busy = false;
    dirOk = false;
    depth = 0;
    epoch += 1;
    for (var i = 0; i < timers.length; i += 1) {
      clearTimeout(timers[i]);
    }
    timers = [];
    inFlight = 0;
    maxInFlight = 0;
    totalOps = 0;
  }
};
