// キーごとの判定. 連携ツールの ClassifyApplied を同じ順で書き直したもの. 件数は 模擬の中で実物の ClassifyApplied を呼んだ結果 (CLS) と突き合わせる
const c = require('./common.js'),
  { fs } = c;
// X: {out: 模擬の出力フォルダ, modlist: MODの一覧, pack: 訳フォルダ, ids: 調べるMODの番号}
module.exports = (X) => {
  const OUT = X.out;
  const mods = fs
    .readFileSync(X.modlist, 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split('\t'));
  const mo = c.modOf(mods);
  const PK = X.pack;
  const nameOf = {};
  for (const m of mods) nameOf[m[1].split('/').pop()] = m[2];
  const who = (f) => {
    if (f.startsWith(PK)) {
      const i = f.slice(PK.length).split('/')[0];
      return '2game導入 ' + (nameOf[i] || i) + ' (' + i + ')';
    }
    const m = mo(f);
    return m ? m[2] : f;
  };
  const inj = {},
    byOld = {},
    types = {},
    items = {};
  for (const r of c.rows(OUT + '/inj.tsv')) {
    const o = { t: r[1], k: r[2], nb: r[3], np: r[4], sg: r[5], ok: r[6] == '1', fs: r[7], kind: r[8], v: r[9] || '', old: r[10] || '' };
    (inj[o.t] = inj[o.t] || {})[o.k] = o;
    const b = (byOld[o.t] = byOld[o.t] || {});
    if (o.nb && !(o.nb in b)) b[o.nb] = o;
    const s = o.t.split('.').pop();
    (types[s] = types[s] || new Set()).add(o.t);
  }
  const JP = {},
    EN = {};
  for (const r of c.rows(OUT + '/keyed.tsv')) (r[0] == 'JP' ? JP : EN)[r[1]] = { v: r[2] || '', f: r[3] || '' };
  const eng = {},
    defs = {},
    defPk = {};
  for (const r of c.rows(OUT + '/eng.tsv')) {
    if (r[0] == 'DEF') {
      (defs[r[1]] = defs[r[1]] || {})[r[2]] = 1;
      defPk[r[1] + '|' + r[2]] = r[3];
      const s = r[1].split('.').pop();
      (types[s] = types[s] || new Set()).add(r[1]);
      continue;
    }
    const e = { norm: r[2], sug: r[3], full: r[5] == '1', field: r[6], list: r[8] != 's', v: r[9] || '' };
    const m = (eng[r[1]] = eng[r[1]] || {});
    m[r[2]] = e;
    if (!(r[3] in m)) m[r[3]] = e;
    if (e.list)
      e.v.split('\u0001').forEach((x, i) => {
        for (const p of [r[2], r[3]])
          if (!(p + '.' + i in m)) m[p + '.' + i] = { norm: r[2] + '.' + i, sug: r[3] + '.' + i, list: false, v: x, field: r[6] };
      });
  }
  const errs = {};
  for (const l of c.rows(OUT + '/log2.tsv')) if (l[0] == 'INJERR' && l[1] == 'all') (errs[l[2]] = errs[l[2]] || []).push(l[3]);
  const fullT = (n) => {
    for (const q of [n, n.replace(/s$/, '')]) {
      if (inj[q] || defs[q]) return q;
      const s = types[q.split('.').pop()];
      if (s) {
        const a = [...s];
        const b = a.filter(
          (x) => x == q || x == 'Verse.' + q || x == 'RimWorld.' + q || (/^(Verse|RimWorld)\./.test(x) && x.endsWith('.' + q)),
        );
        if (b.length) return b[0];
      }
    }
    return null;
  };
  const read = {};
  const files = fs
    .readFileSync(OUT + '/files.tsv', 'utf8')
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/);
  const get = (f) => {
    if (!(f in read)) {
      try {
        read[f] = c.parseLang(c.readLangFile(f));
      } catch (e) {
        read[f] = null;
      }
    }
    return read[f];
  };
  // 勝った訳がどのファイルか: 読んだ順の全ファイルから 同じ型・同じキー・同じファイル名・同じ訳文を探す
  const idx = {};
  for (const f of files) {
    const m = f.match(/\/DefInjected\/([^\/]+)\/.*?([^\/]+)$/i);
    if (!m) continue;
    const T = fullT(m[1]);
    const x = get(f);
    if (!T || !x) continue;
    for (const e of x) {
      if (e.k == 'rep') continue;
      const q = (idx[T + '|' + e.k] = idx[T + '|' + e.k] || []);
      q.push([f, m[2], e]);
    }
  }
  const src = (o) => {
    const l = [...(idx[o.t + '|' + o.k] || []), ...(o.nb && o.nb != o.k ? idx[o.t + '|' + o.nb] || [] : [])];
    const v = o.v;
    return (l.find((x) => x[1] == o.fs && (x[2].li ? x[2].li.join('\u0001') : x[2].v) == v) || l.find((x) => x[1] == o.fs) || [o.fs])[0];
  };
  const loadedDirs = new Set();
  for (const r of c.rows(OUT + (fs.existsSync(OUT + '/log1b.tsv') ? '/log1b.tsv' : '/log1.tsv')))
    if (r[0] == 'PACK' && /2game_jp_local/.test(r[2] || '')) r[2].split(' | ').forEach((x) => loadedDirs.add(x.replace(/\\/g, '/')));
  const walk = (d) => {
    let l;
    try {
      l = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return [];
    }
    return l.flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : /\.xml$/i.test(e.name) ? [d + '/' + e.name] : []));
  };
  const same = (e, o) => (e.li ? o.kind == 'l' && o.v == e.li.join('\u0001') : o.kind == 's' && o.v == e.v);
  const tx = (e) => (e.li ? e.li.join('\u0001') : e.v);
  function why(T, k, o) {
    // injected=false の理由 (ゲームが残したエラー文から)
    const L = errs[T] || [];
    const dn = k.split('.')[0];
    const h = (s) => s.includes(' ' + k + ' ') || s.includes(' ' + o.k + ' ');
    const d = L.find((s) => /^Duplicate/.test(s) && h(s));
    if (d) {
      const m = d.match(/Both (\S+) and (\S+) refer/);
      const oth = m ? (m[1] == o.k ? m[2] : m[1]) : '';
      const w = inj[T][oth];
      return ['同じ場所を別の書き方で二重に訳している', w, d];
    }
    const e = L.find((s) => h(s) && !/^Duplicate/.test(s));
    if (e) {
      if (/^Found no/.test(e))
        return [
          (defs[T] || {})[dn] ? 'Defはあるが見つからない扱い' : '訳の先のDefが無い (必要MODが無い、またはパッチで消えた・改名された)',
          null,
          e,
        ];
      if (/does not exist/.test(e)) return ['欄が無い (部品の番号ずれ、または別の部品)', null, e];
      if (/out of|index|bounds|range/i.test(e)) return ['番号が範囲外 (要素の数が違う)', null, e];
      if (/handle/.test(e)) return ['名前で指した要素が無い', null, e];
      if (/null/i.test(e)) return ['途中の欄が空 (null)', null, e];
      if (/untranslat|NoTranslate|not allowed|MustTranslate/i.test(e)) return ['翻訳できない欄', null, e];
      return ['その他', null, e];
    }
    return [(defs[T] || {})[dn] ? 'ゲームのエラー文なし (Defはある)' : '訳の先のDefが無い', null, ''];
  }
  const packDirs = {};
  for (const r of c.rows(OUT + '/log1.tsv')) if (r[0] == 'PACK') packDirs[r[1]] = r[2].split(' | ').map((x) => x.replace(/\\/g, '/'));
  // ツールの EnglishKeyedKeys と同じく MODの英語Keyedをファイルから直接読む (ゲームが英語として読めなかったファイルも含む)
  function ownEnglish(pid) {
    const r = {};
    for (const d of packDirs[pid] || [])
      for (const f of walk(d + '/Languages/English/Keyed'))
        try {
          for (const e of c.parseLang(c.readLangFile(f))) r[e.k] = e.v;
        } catch {}
    return r;
  }
  const res = [],
    cnt = {};
  const man = fs
    .readFileSync(PK + '2game_jp_manifest.tsv', 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^\d+\t/.test(l))
    .map((l) => l.split('\t'));
  for (const id of X.ids) {
    const M = man.find((m) => m[0] == id);
    const n = (cnt[id] = { KOk: 0, KAll: 0, DOk: 0, DAll: 0, Lost: 0, LostSame: 0, NotInMod: 0, NotRead: 0, Broken: 0 });
    const nm = nameOf[id] || id;
    const mine = mods.find((m) => m[0] == M[5].toLowerCase());
    const enOwn = ownEnglish(M[5].toLowerCase());
    const push = (ty, k, j, why, opp, ours, theirs, en, f, note) =>
      res.push([id, nm, ty, k, j, why, opp, ours, theirs, en, f.slice(PK.length), note || '']);
    const fl = [
      id,
      ...fs
        .readdirSync(PK + id)
        .filter((x) => /^c\d|^f\d/.test(x) || (/^c/.test(x) && fs.statSync(PK + id + '/' + x).isDirectory()))
        .map((x) => id + '/' + x),
    ]
      .filter((d) => [...loadedDirs].some((x) => x.toLowerCase() == (PK + d).toLowerCase()) || d == id)
      .flatMap((d) => walk(PK + d + '/Languages/Japanese'));
    for (const f of fl) {
      const x = get(f) || c.parseLang(c.readLangFile(f));
      const m = f.match(/\/(Keyed|DefInjected)\/(?:([^\/]+)\/)?/i);
      if (!m) continue;
      const base = f.split('/').pop();
      if (/keyed/i.test(m[1])) {
        for (const e of x) {
          if (e.v == 'TODO') continue;
          n.KAll++;
          const r = JP[e.k],
            en = (EN[e.k] || {}).v || enOwn[e.k] || '';
          if (!r) {
            n.NotRead++;
            push('Keyed', e.k, 'NotRead', '読まれていない', '', tx(e), '', en, f);
            continue;
          }
          if (r.f.toLowerCase() != f.toLowerCase()) {
            n.Lost++;
            const s = r.v == e.v;
            if (s) n.LostSame++;
            push(
              'Keyed',
              e.k,
              s ? 'LostSame' : 'Lost',
              s ? 'ほかの訳が勝った (訳文は同じ)' : 'ほかの訳が勝った',
              who(r.f) + ' / ' + r.f.split('/Languages/').pop(),
              e.v,
              r.v,
              en,
              f,
            );
            continue;
          }
          if (!EN[e.k] && !(e.k in enOwn)) {
            n.NotInMod++;
            push('Keyed', e.k, 'NotInMod', '英語のKeyedに無いキー', '', e.v, '', '', f);
            continue;
          }
          n.KOk++;
        }
        continue;
      }
      const T = fullT(m[2]);
      if (!T) {
        n.DAll += x.length;
        n.Broken += x.length;
        for (const e of x) push(m[2], e.k, 'Broken', '型が見つからない', '', tx(e), '', '', f);
        continue;
      }
      for (const e of x) {
        let k = e.k;
        if (e.v == 'TODO') continue;
        n.DAll++;
        const P = inj[T] || {};
        const o = P[k] || (byOld[T] || {})[k];
        const E = (eng[T] || {})[k] || (o && (eng[T] || {})[o.np]);
        const en = o && o.ok ? o.old : E ? E.v : '';
        if (k.indexOf('.') < 0) {
          n.Broken++;
          push(m[2], k, 'Broken', 'キーの形が不正', '', tx(e), '', '', f);
          continue;
        }
        if (!o) {
          const keys = Object.keys(P);
          const cf = e.li
            ? keys.find((q) => q.startsWith(k + '.') && /^\d+$/.test(q.slice(k.length + 1)))
            : P[k.replace(/\.\d+$/, '')] && P[k.replace(/\.\d+$/, '')].kind == 'l'
              ? k.replace(/\.\d+$/, '')
              : null;
          if (cf) {
            n.Lost++;
            const w = P[cf];
            const s = src(w);
            let th = w.v;
            if (!e.li && w.kind == 'l') {
              th = w.v.split('\u0001')[+k.match(/(\d+)$/)[1]] || '';
            }
            push(m[2], k, 'Lost', 'リスト丸ごとと1行ずつの衝突', who(s) + ' / ' + s.split('/Languages/').pop(), tx(e), th, en, f, cf);
          } else {
            n.NotRead++;
            push(m[2], k, 'NotRead', '読まれていない (同じキーのエラーなど)', '', tx(e), '', en, f);
          }
          continue;
        }
        const sv = /\.slateRef$/.test(k) || same(e, o),
          sf = o.fs.toLowerCase() == base.toLowerCase();
        if (!sv || !sf) {
          n.Lost++;
          const s = src(o);
          if (sv) n.LostSame++;
          push(
            m[2],
            k,
            sv ? 'LostSame' : 'Lost',
            (sv ? 'ほかの訳が勝った (訳文は同じ)' : 'ほかの訳が勝った') +
              (o.ok ? '' : '。ただし勝った訳も差し込まれていない: ' + why(T, k, o)[0]),
            who(s) + ' / ' + s.split('/Languages/').pop(),
            tx(e),
            o.ok ? o.v : '(英語のまま、または欄が無い)',
            en,
            f,
          );
          continue;
        }
        if (!o.ok) {
          n.NotInMod++;
          const w = why(T, k, o);
          let opp = '',
            th = '';
          if (w[1]) {
            const s = src(w[1]);
            opp = who(s) + ' / ' + s.split('/Languages/').pop() + ' / キー ' + w[1].k;
            th = w[1].v;
          } else th = E ? '(英語のまま)' : '(欄が無い)';
          push(m[2], k, 'NotInMod', w[0], opp, tx(e), th, w[1] && w[1].ok ? w[1].old : en, f, w[2]);
          continue;
        }
        n.DOk++;
      }
    }
  }
  return { res, cnt, inj, byOld, JP, EN, eng, defs, errs, idx, files, get, who, src, fullT, PK, OUT, nameOf, tx, why, mods, man };
};
