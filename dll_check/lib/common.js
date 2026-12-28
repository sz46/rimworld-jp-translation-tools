// 共通: 模擬の出力 (t/out) と日本語ファイルの読み込み. ゲームの読み方 (DefInjectionPackage / LoadedLanguage) と ツールの ClassifyApplied に合わせる
const fs = require('fs'),
  path = require('path');
const ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const dec = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] == '#' ? String.fromCodePoint(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ent[e] !== undefined ? ent[e] : m,
  );
// 小さなXML読み取り: ルート直下の要素を [名前, 文字 or {li:[...]} , 直前のコメント] で返す
function parseLang(txt) {
  txt = txt.replace(/^\uFEFF/, '').replace(/\r/g, '');
  const re =
    /<!--([^]*?)-->|<!\[CDATA\[([^]*?)\]\]>|<\?[^]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s\/>!?]+)((?:\s+[^\s=>\/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const st = [];
  let last = 0,
    m,
    root = null,
    cm = '';
  const add = (t) => {
    if (st.length) st[st.length - 1].t += t;
  };
  while ((m = re.exec(txt))) {
    add(dec(txt.slice(last, m.index)));
    last = re.lastIndex;
    if (m[1] !== undefined) {
      if (st.length == 1) cm = m[1].trim();
      continue;
    }
    if (m[2] !== undefined) {
      add(m[2]);
      continue;
    }
    if (m[3] !== undefined) {
      const e = st.pop();
      if (!e || e.n != m[3]) throw Error('XML ' + m[3]);
      if (st.length) {
        st[st.length - 1].c.push(e);
      } else root = e;
      continue;
    }
    if (m[4] !== undefined) {
      const e = { n: m[4], t: '', c: [], cm: st.length == 1 ? cm : '' };
      if (st.length == 1) cm = '';
      if (m[6]) {
        if (st.length) st[st.length - 1].c.push(e);
        else root = e;
      } else st.push(e);
    }
  }
  if (st.length) throw Error('XML 閉じていない');
  return root
    ? root.c.map((e) => ({
        k: e.n,
        cm: e.cm,
        li: e.c.length ? e.c.filter((x) => x.n == 'li').map((x) => x.t.replace(/\\n/g, '\n')) : null,
        v: e.c.length ? null : e.t.replace(/\\n/g, '\n'),
        rep: e.n == 'rep' ? e.c : null,
      }))
    : [];
}
const tars = {};
function tar(f) {
  if (tars[f]) return tars[f];
  const b = fs.readFileSync(f),
    r = {};
  let p = 0,
    long = null;
  while (p + 512 <= b.length) {
    const h = b.subarray(p, p + 512);
    if (h[0] == 0) break;
    let n = h.toString('utf8', 0, 100).replace(/\0.*$/s, '');
    const pre = h.toString('latin1', 257, 262) == 'ustar' ? h.toString('utf8', 345, 500).replace(/\0.*$/s, '') : '';
    const sz = parseInt(h.toString('latin1', 124, 136).replace(/\0.*$/s, '').trim() || '0', 8),
      ty = String.fromCharCode(h[156]);
    p += 512;
    const d = b.subarray(p, p + sz);
    p += Math.ceil(sz / 512) * 512;
    if (ty == 'L') {
      long = d.toString('utf8').replace(/\0.*$/s, '');
      continue;
    }
    if (ty == 'x') {
      const q = d.toString('utf8').match(/ path=([^\n]*)\n/);
      if (q) long = q[1];
      continue;
    }
    if (long) {
      n = long;
      long = null;
    } else if (pre) n = pre + '/' + n;
    r[n.replace(/^\.\//, '')] = d;
  }
  return (tars[f] = r);
}
const readText = (b) => (b[0] == 0xff && b[1] == 0xfe ? b.toString('utf16le') : b.toString('utf8'));
function readLangFile(f) {
  const m = f.match(/^(.*\.tar)\/(.*)$/);
  if (m) {
    const t = tar(m[1]);
    const k = Object.keys(t).find((x) => x == m[2] || x.endsWith('/' + m[2]));
    if (!k) throw Error('tar ' + f);
    return readText(t[k]);
  }
  return readText(fs.readFileSync(f));
}
const un = (s) => s.replace(/\u0003/g, '\t').replace(/\u0002/g, '\n');
function* rows(f) {
  const b = fs.readFileSync(f);
  let p = 0;
  while (p < b.length) {
    let q = b.indexOf(10, p);
    if (q < 0) q = b.length;
    let l = b.toString('utf8', p, q);
    if (p == 0) l = l.replace(/^\uFEFF/, '');
    l = l.replace(/\r$/, '');
    p = q + 1;
    if (l) yield l.split('\t').map(un);
  }
}
const tsv = (f, h, r) =>
  fs.writeFileSync(
    f,
    '\uFEFF' +
      [h, ...r]
        .map((x) =>
          x
            .map((v) =>
              String(v == null ? '' : v)
                .replace(/\r/g, '')
                .replace(/\t/g, '\\t')
                .replace(/\n/g, '\\n')
                .replace(/\u0001/g, ' ⏎ '),
            )
            .join('\t'),
        )
        .join('\r\n') +
      '\r\n',
  );
function modOf(mods) {
  const l = mods.map((m) => [m[1].toLowerCase() + '/', m]);
  return (f) => {
    f = f.replace(/\\/g, '/').toLowerCase();
    const r = l.find((x) => f.startsWith(x[0]));
    return r ? r[1] : null;
  };
}
const shortT = (t) =>
  t.replace(/^(Verse|RimWorld|Verse\.AI|Verse\.AI\.Group|RimWorld\.Planet|RimWorld\.QuestGen|Verse\.Sound|Verse\.Grammar)\.(?=\w+$)/, '');
module.exports = { fs, path, parseLang, readLangFile, rows, tsv, modOf, un, shortT, tar };
