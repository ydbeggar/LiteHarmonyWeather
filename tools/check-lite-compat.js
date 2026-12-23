'use strict';

/**
 * ArkUI.Lite（FIT 5 Pro / liteWearable）JS 引擎兼容性检查。
 *
 * 平台硬限制（已在 SDK Simulator + ACELite "JS parser mode" 复现）：
 * - 页面/公共模块只要出现正则字面量（如 /abc/g），整页 eval 失败：
 *   `Eval JS file failed` -> `TypeError: wrong type of argument` -> 黑屏；
 * - 因此源码与最终 HAP 里的 JS 必须是纯 ES5：var/function，无箭头函数、
 *   无模板字符串、无 const/let/class、无 Promise/async。
 *
 * 用法：
 *   node tools/check-lite-compat.js                    # 检查源码目录
 *   node tools/check-lite-compat.js <文件或目录> ...   # 检查指定 JS
 * 退出码 0 = 通过，1 = 发现不兼容语法。
 */

const fs = require('fs');
const path = require('path');

const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[A-Za-z0-9_$]/;
const DIGIT = /[0-9]/;

// 这些关键字后面出现的 `/` 是正则字面量，不是除号。
const REGEX_KEYWORDS = {
  'return': true, 'typeof': true, 'instanceof': true, 'in': true, 'of': true,
  'new': true, 'delete': true, 'void': true, 'throw': true, 'case': true,
  'do': true, 'else': true, 'yield': true, 'await': true
};

// 这些 ES6+ 关键字/写法允许出现在 ES5 里作为普通标识符属性名，但作为声明要报错。
function scanText(text) {
  const issues = [];
  const len = text.length;
  let i = 0;
  let line = 1;
  let col = 1;
  // prev: 'value' 表示前一个记号是值（标识符/数字/字符串/)/]），此时 `/` 是除号；
  //       其它（开头、运算符、分隔符）时 `/` 是正则字面量。
  let prev = 'op';
  let lastIdent = '';

  function advance(count) {
    for (let k = 0; k < count && i < len; k += 1) {
      if (text.charCodeAt(i) === 10) {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
      i += 1;
    }
  }

  function report(message) {
    issues.push({ line: line, col: col, message: message });
  }

  function skipString(quote) {
    advance(1);
    while (i < len) {
      const ch = text.charAt(i);
      if (ch === '\\') {
        advance(2);
        continue;
      }
      if (ch === quote) {
        advance(1);
        return;
      }
      if (ch === '\n') {
        return;
      }
      advance(1);
    }
  }

  function skipLineComment() {
    while (i < len && text.charCodeAt(i) !== 10) {
      advance(1);
    }
  }

  function skipBlockComment() {
    advance(2);
    while (i < len) {
      if (text.charAt(i) === '*' && text.charAt(i + 1) === '/') {
        advance(2);
        return;
      }
      advance(1);
    }
  }

  function skipRegex() {
    advance(1);
    let inClass = false;
    while (i < len) {
      const ch = text.charAt(i);
      if (ch === '\\') {
        advance(2);
        continue;
      }
      if (ch === '[') {
        inClass = true;
      } else if (ch === ']') {
        inClass = false;
      } else if (ch === '/' && !inClass) {
        advance(1);
        while (i < len && /[a-z]/i.test(text.charAt(i))) {
          advance(1);
        }
        return;
      } else if (ch === '\n') {
        return;
      }
      advance(1);
    }
  }

  while (i < len) {
    const ch = text.charAt(i);
    const next = text.charAt(i + 1);

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance(1);
      continue;
    }
    if (ch === '/' && next === '/') {
      skipLineComment();
      continue;
    }
    if (ch === '/' && next === '*') {
      skipBlockComment();
      continue;
    }
    if (ch === '\'' || ch === '"') {
      skipString(ch);
      prev = 'value';
      lastIdent = '';
      continue;
    }
    if (ch === '`') {
      report('模板字符串（反引号）不受支持');
      skipString('`');
      prev = 'value';
      lastIdent = '';
      continue;
    }
    if (ch === '/') {
      if (prev !== 'value') {
        report('正则字面量不受支持（会导致整页 JS 解析失败/黑屏）');
        skipRegex();
        prev = 'value';
      } else {
        advance(1);
        prev = 'op';
      }
      lastIdent = '';
      continue;
    }
    if (IDENT_START.test(ch)) {
      const start = i;
      while (i < len && IDENT_PART.test(text.charAt(i))) {
        advance(1);
      }
      const word = text.substring(start, i);
      const after = text.charAt(i);
      const afterSpace = text.charAt(i + 1);
      if (word === 'const' || word === 'let') {
        // `obj.const` / 对象字面量 `{ let: 1 }` 不算声明：声明后必须跟标识符、[ 或 {
        if (lastIdent !== '.' && (IDENT_START.test(after) || after === '[' || after === '{' ||
            (after === ' ' && IDENT_START.test(afterSpace)))) {
          report('ES6 声明 `' + word + '` 不受支持（请用 var）');
        }
      } else if (word === 'class') {
        if (lastIdent !== '.' && IDENT_START.test(afterSpace)) {
          report('ES6 `class` 不受支持');
        }
      } else if (word === 'async' || word === 'await') {
        if (lastIdent !== '.') {
          report('`' + word + '` 不受支持');
        }
      } else if (word === 'Promise') {
        if (lastIdent !== '.') {
          report('Promise 不受支持');
        }
      }
      lastIdent = word;
      prev = REGEX_KEYWORDS[word] ? 'op' : 'value';
      continue;
    }
    if (DIGIT.test(ch)) {
      while (i < len && /[0-9a-fA-FxX._]/.test(text.charAt(i))) {
        advance(1);
      }
      prev = 'value';
      lastIdent = '';
      continue;
    }
    if (ch === '=' && next === '>') {
      report('箭头函数 `=>` 不受支持');
      advance(2);
      prev = 'op';
      lastIdent = '';
      continue;
    }
    if (ch === ')' || ch === ']') {
      prev = 'value';
    } else if (ch === '.') {
      // 属性访问：保留 lastIdent 为 '.' 供关键字判定使用
      prev = 'op';
      lastIdent = '.';
      advance(1);
      continue;
    } else {
      prev = 'op';
    }
    lastIdent = '';
    advance(1);
  }
  return issues;
}

function scanFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  return scanText(text).map(function (item) {
    return { file: file, line: item.line, col: item.col, message: item.message };
  });
}

function collectJsFiles(target) {
  const stat = fs.statSync(target);
  if (stat.isFile()) {
    return /\.js$/i.test(target) ? [target] : [];
  }
  const output = [];
  fs.readdirSync(target).sort().forEach(function (name) {
    const full = path.join(target, name);
    const child = fs.statSync(full);
    if (child.isDirectory()) {
      collectJsFiles(full).forEach(function (file) { output.push(file); });
    } else if (/\.js$/i.test(name)) {
      output.push(full);
    }
  });
  return output;
}

function scanTargets(targets) {
  let files = [];
  targets.forEach(function (target) {
    collectJsFiles(target).forEach(function (file) { files.push(file); });
  });
  let issues = [];
  files.forEach(function (file) {
    scanFile(file).forEach(function (item) { issues.push(item); });
  });
  return { files: files, issues: issues };
}

module.exports = {
  scanText: scanText,
  scanFile: scanFile,
  collectJsFiles: collectJsFiles,
  scanTargets: scanTargets
};

if (require.main === module) {
  const args = process.argv.slice(2);
  const defaults = [path.resolve(__dirname, '..', 'entry', 'src', 'main', 'js', 'MainAbility')];
  const targets = args.length ? args.map(function (p) { return path.resolve(p); }) : defaults;
  const result = scanTargets(targets);
  if (!result.files.length) {
    console.error('check-lite-compat: 没有找到 JS 文件：' + targets.join(', '));
    process.exit(1);
  }
  if (result.issues.length) {
    result.issues.forEach(function (item) {
      console.error('FAIL ' + item.file + ':' + item.line + ':' + item.col + ' ' + item.message);
    });
    console.error('Lite 兼容性检查失败：' + result.issues.length + ' 处（共检查 ' + result.files.length + ' 个 JS 文件）');
    process.exit(1);
  }
  console.log('Lite 兼容性检查通过：' + result.files.length + ' 个 JS 文件无正则字面量 / 无 ES6+ 语法');
}