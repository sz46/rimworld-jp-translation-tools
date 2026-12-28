// 翻訳ZIPを配布する前に, 連携ツールとゲーム本体の DLL を使って, 使う人の環境でどの訳が効くかを調べる.
// ゲーム本体, Mods, Workshop, 設定は読むだけで, 書くのは結果のフォルダの中だけ. 使い方は README.md
const fs = require('fs'),
  path = require('path'),
  cp = require('child_process'),
  crypto = require('crypto');
const HERE = __dirname.replace(/\\/g, '/');
const c = require('./lib/common.js');
const A = process.argv.slice(2);
const opt = (n) => {
  const i = A.indexOf(n);
  if (i < 0) return null;
  return A.splice(i, 2)[1];
};
const oldArg = opt('--old'),
  known = opt('--known'),
  outArg = opt('--out'),
  gameArg = opt('--game'),
  wsArg = opt('--workshop'),
  cfgArg = opt('--config');
const pairs = [];
for (let i = 0; i < A.length; i += 2) pairs.push([A[i], A[i + 1]]);
const die = (m) => {
  console.error('中止: ' + m);
  process.exit(2);
};
if (
  !pairs.length ||
  pairs.some((x) => !/^\d+$/.test(x[1] || '')) ||
  new Set(pairs.map((x) => x[1])).size < pairs.length ||
  (oldArg && pairs.length > 1)
)
  die(
    '使い方: precheck <ZIP> <WorkshopID> [<ZIP> <WorkshopID> ...] [--old 番号かZIP,...] [--known 既知.tsv] [--out フォルダ] [--game ゲームのフォルダ] [--workshop Workshopのフォルダ] [--config 設定のフォルダ]',
  );
const P = require('./lib/paths.js')({ game: gameArg, workshop: wsArg, config: cfgArg }, die);
const CACHE = P.config + '2game_jp_cache/',
  REAL = P.game + 'Mods/2game_jp_local/';
const abs = (x) => path.resolve(x).replace(/\\/g, '/');
for (const x of pairs) {
  x[0] = abs(x[0]);
  if (!fs.existsSync(x[0])) die('ZIPが無い ' + x[0]);
}
const t0 = Date.now();
const say = (s) => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(4) + '秒 ' + s);
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const stamp = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_');
const W = outArg
  ? path.resolve(outArg).replace(/\\/g, '/')
  : path.resolve('precheck_out').replace(/\\/g, '/') +
    '/' +
    pairs[0][1] +
    (pairs.length > 1 ? 'ほか' + (pairs.length - 1) + '件' : '') +
    '_' +
    stamp;
const w = W + '/work';
if (fs.existsSync(w)) die('作業フォルダが既にある ' + w);
fs.mkdirSync(w, { recursive: true });
// --- MODの並び
const MODS = require('./lib/mods.js')(P.game, P.workshop, P.config);
const ml = MODS.list;
if (MODS.missing.length) say('有効だがフォルダの見つからないMOD: ' + MODS.missing.join(', '));
const EXE = require('./lib/build.js')(HERE, die);
const about = (d, id) => {
  const f = fs.readdirSync(d + '/About').find((x) => /^about\.xml$/i.test(x));
  const a = c
    .readLangFile(d + '/About/' + f)
    .replace(/<!--[^]*?-->/g, '')
    .replace(/<(modDependencies\w*|loadAfter|loadBefore|forceLoad\w+|incompatibleWith\w*|descriptionsByVersion)>[^]*?<\/\1>/gi, '');
  return [((a.match(/<packageId>\s*([^<\s]+)/i) || [])[1] || '').toLowerCase(), ((a.match(/<name>([^<]*)</i) || [])[1] || id).trim()];
};
const man = fs.readFileSync(REAL + '2game_jp_manifest.tsv', 'utf8').split(/\r?\n/);
const cache = fs.existsSync(CACHE) ? fs.readdirSync(CACHE) : [];
const TS = [];
for (const [zip, id] of pairs) {
  const notes = [];
  const M = (man.find((l) => l.startsWith(id + '\t')) || '').split('\t');
  let me = ml.find((m) => m[1].split('/').pop() == id);
  if (!me) {
    const d = P.workshop + id;
    if (!fs.existsSync(d + '/About')) die('MOD ' + id + ' がこのPCに無い (Workshopのフォルダが無い)');
    const [p, n] = about(d, id);
    const dup = ml.find((m) => m[0] == p);
    if (dup) die('同じ packageId の別のMODが有効: ' + dup[1]);
    me = [p, d, n];
    const at = ml.findIndex((m) => m[0] == 'twogameinfo.jplocal');
    ml.splice(at < 0 ? ml.length : at, 0, me);
    notes.push('このMODは今は無効。模擬では有効なMODの最後に足して調べた (並び順の影響は実際と違うことがある)');
  }
  const pkg = me[0];
  // --- 旧訳
  const zsha = sha(zip);
  const olds = [],
    lack = [];
  let list;
  if (oldArg) list = oldArg.split(',').filter((x) => x);
  else {
    list = (M[7] || '')
      .split('|')
      .map((x) => x.split(':')[0])
      .filter((x) => x);
    if (M[10] && /^\d+$/.test(M[10]) && !list.includes(M[10]) && +M[10] > +list[0]) list.unshift(M[10]);
  }
  const find = (x) => {
    if (/^\d+$/.test(x)) {
      const f = cache.find((a) => a.replace(/\..*/, '') == x && !/keys$/.test(a));
      return f ? CACHE + f : null;
    }
    const p = path.resolve(x).replace(/\\/g, '/');
    return fs.existsSync(p) ? p : null;
  };
  if (!oldArg) {
    const i = list.findIndex((x) => {
      const f = find(x);
      return f && sha(f) == zsha;
    });
    if (i >= 0) {
      if (i == 0 && list[0] == M[2] && M[9])
        notes.push('このZIPは今入っている版と同じ。ゲーム内での実測は ' + M[9].replace(/^(\S+ \S+)/, '$1 (UTC)'));
      notes.push('渡されたZIPは #' + list[i] + ' と同じ中身。旧訳はそれより古い版だけを使う');
      list = list.slice(i + 1);
    }
  }
  let n9 = 900000;
  const zh = [];
  for (const x of list) {
    const f = find(x);
    const num = /^\d+$/.test(x) ? +x : /^\d+$/.test(path.parse(x).name) ? +path.parse(x).name : n9++;
    zh.push([num, f]);
    if (!f) lack.push(x);
  }
  const LIM = 2;
  const use = zh.filter((x) => x[1]).slice(0, LIM);
  if (zh.slice(0, LIM).some((x) => !x[1])) notes.push('旧訳が足りないので 補完の予測は不完全');
  const dropped = zh.filter((x) => x[1]).slice(LIM);
  if (!M[0] && !oldArg)
    notes.push(
      'この MOD の訳は連携ツールの manifest に記録が無い。公開済みの旧版があっても分からないので 補完は調べていない (分かるなら --old で渡す)',
    );
  say(
    (M[0] ? '' : '(導入なし) ') +
      me[2] +
      ' / 旧訳 ' +
      (use.map((x) => '#' + x[0]).join(', ') || 'なし') +
      (lack.length ? ' / 不足 ' + lack.map((x) => '#' + x).join(', ') : ''),
  );
  const bi = M[0]
    ? M[13] !== '-1'
      ? 1
      : 0
    : fs.existsSync(me[1] + '/Languages') && fs.readdirSync(me[1] + '/Languages').some((x) => /^Japanese/i.test(x))
      ? 1
      : 0;
  TS.push({
    zip,
    id,
    notes,
    M,
    me,
    pkg,
    use,
    lack,
    dropped,
    job: [id, M[5] || pkg, bi, [[999999, zip], ...use].map((x) => x[0] + '>' + x[1]).join('|')].join('\t'),
  });
}
fs.writeFileSync(w + '/modlist.tsv', ml.map((m) => m.join('\t')).join('\n') + '\n');
fs.writeFileSync(w + '/jobs.tsv', TS.map((t) => t.job).join('\n'));
// --- 1回目: 今の状態を読んで 実物の統合処理. 2回目: 導入後の姿で起動を模擬
const run = (out, env) =>
  new Promise((res) => {
    const so = [];
    const r = cp.spawn(
      'dotnet',
      ['exec', '--runtimeconfig', HERE + '/host.runtimeconfig.json', EXE, path.resolve(w), out == 'r2' ? 'modlist2.tsv' : 'modlist.tsv'],
      {
        cwd: w,
        env: {
          ...process.env,
          CHECK_GAME: P.game,
          CHECK_WORKSHOP: P.workshop,
          CHECK_HARMONY: P.harmony,
          CHECK_TOOL: P.tool,
          CHECK_OUT: out,
          ...env,
        },
      },
    );
    r.stdout.on('data', (x) => so.push(x));
    r.stderr.on('data', (x) => so.push(x));
    r.on('error', (e) => so.push(Buffer.from('dotnet を起動できない: ' + e.message)));
    r.on('close', () => {
      const s = Buffer.concat(so).toString('utf8');
      fs.writeFileSync(w + '/' + out + '.log', s);
      if (!/done\s*$/.test(s)) return res(null);
      res([...c.rows(w + '/' + out + '/log2.tsv')]);
    });
  });
const GO = w + '/go.txt';
const stop = (m) => {
  fs.writeFileSync(GO, 'stop');
  die(m);
}; // 2回目は 訳を読む手前まで先に進めておき go.txt を待つ
const PK = w + '/2game_jp_local/';
fs.cpSync(REAL, PK, { recursive: true });
const ml2 = ml.map((m) => (m[0] == 'twogameinfo.jplocal' ? [m[0], PK.slice(0, -1), m[2]] : m));
if (!ml.some((m) => m[0] == 'twogameinfo.jplocal')) die('連携ツールの訳フォルダ (twogameinfo.jplocal) が有効なMODに無い');
fs.writeFileSync(w + '/modlist2.tsv', ml2.map((m) => m.join('\t')).join('\n') + '\n');
(async () => {
  const P2 = run('r2', { CHECK_PACK: PK.slice(0, -1), CHECK_JOBS: '', CHECK_WAIT: path.resolve(GO) });
  const L1 = await run('r1', { CHECK_PACK: '', CHECK_JOBS: path.resolve(w + '/jobs.tsv') });
  if (!L1) stop('1回目の模擬が最後まで進まなかった (' + w + '/r1.log)');
  const mgf = L1.find((r) => r[0] == 'MGFAIL' || (r[0] == 'STEPFAIL' && /^(merge|Merge|fix|Note|Classify|Load|WaitPack)/.test(r[1])));
  if (mgf || L1.filter((r) => r[0] == 'MGOK').length < TS.length) stop('統合処理が失敗: ' + (mgf || []).join(' ').slice(0, 600));
  say('統合処理 (実物の Merge) 済み');
  // --- 導入した後の姿を作る
  for (const t of TS) {
    const { id, notes, M, me, pkg, use } = t;
    for (const r of L1)
      if (r[0] == 'MGSRC' && r[1] == id && r[4] == '使えない') notes.push('旧訳 #' + r[3] + ' は読めず 使えない: ' + r[5]);
    fs.rmSync(PK + id, { recursive: true, force: true });
    if (fs.existsSync(w + '/r1/mg/' + id)) fs.cpSync(w + '/r1/mg/' + id, PK + id, { recursive: true });
    else fs.mkdirSync(PK + id);
    const conds = (t.conds = L1.filter((r) => r[0] == 'MGCOND' && r[1] == id));
    const on = (t.on = conds.filter((r) => r[4] == '1').map((r) => r[2]));
    const lis = [
      '    <li IfModActive="' + pkg + '">' + id + '</li>',
      ...on.map((x) => '    <li IfModActive="' + pkg + '">' + id + '/' + x + '</li>'),
    ];
    {
      const ord = (p) => ml.findIndex((m) => m[0] == p.toLowerCase());
      let lf = fs.readFileSync(PK + 'LoadFolders.xml', 'utf8');
      lf = lf.replace(/(<v[\d.]+>)([^]*?)(\s*<\/v[\d.]+>)/g, (m, a, b, e) => {
        let L = b.split(/\r?\n/).filter((x) => x.trim());
        let at = L.findIndex((x) => new RegExp('>' + id + '(/[^<]*)?</li>').test(x));
        L = L.filter((x) => !new RegExp('>' + id + '(/[^<]*)?</li>').test(x));
        if (at < 0) {
          const my = ord(pkg);
          at = L.findIndex((x) => {
            const q = x.match(/IfModActive="([^"]+)"[^>]*>\d+<\/li>/);
            const o = q ? ord(q[1]) : -1;
            return o >= 0 && o < my;
          });
          if (at < 0) at = L.length;
        }
        L.splice(at, 0, ...lis);
        return a + '\n' + L.join('\n') + e;
      });
      fs.writeFileSync(PK + 'LoadFolders.xml', lf);
    }
    {
      const roots = ['999999:x', ...use.map((x) => x[0] + ':x')].join('|');
      const row = M[0] ? M.slice() : [id, 'pack', '999999', '', '', pkg, me[1].replace(/\//g, '\\'), '', '', '', '', '', '', '-1', '', ''];
      row[7] = roots;
      const o = fs
        .readFileSync(PK + '2game_jp_manifest.tsv', 'utf8')
        .split(/\r?\n/)
        .filter((l) => !l.startsWith(id + '\t'));
      while (o.length && !o[o.length - 1].trim()) o.pop();
      o.push(row.join('\t'));
      fs.writeFileSync(PK + '2game_jp_manifest.tsv', o.join('\n') + '\n');
    }
  }
  fs.writeFileSync(GO, 'go');
  const L2 = await P2;
  if (!L2) die('2回目の模擬が最後まで進まなかった (' + w + '/r2.log)');
  say('導入後の読み込みを模擬済み');
  const D = require('./lib/detail.js')({ out: w + '/r2', modlist: w + '/modlist2.tsv', pack: PK, ids: TS.map((t) => t.id) });
  {
    const f = L2.find((r) => r[0] == 'STEPFAIL' && /^(Classify|Load|WaitPack|Inject)/.test(r[1]));
    if (f) die('2回目の模擬の失敗: ' + f.join(' ').slice(0, 600));
  }
  let fixes = 0;
  for (const t of TS) {
    const { zip, id, notes, me, use, lack, dropped, conds, on } = t;
    const DR = D.res.filter((r) => r[0] == id);
    const cls = L2.find((r) => r[0] == 'CLS' && r[1] == id);
    if (!cls) die('実物の判定が出なかった');
    const n = D.cnt[id];
    const F = ['KOk', 'KAll', 'DOk', 'DAll', 'Lost', 'LostSame', 'NotInMod', 'NotRead', 'Broken'];
    if (F.map((k) => n[k]).join() != cls.slice(3, 12).join())
      notes.push('内訳の計算が実物の判定と合わない: 内訳 ' + F.map((k) => k + n[k]).join(' ') + ' / 実物 ' + cls.slice(3, 12).join(' '));
    // --- 所見
    const S = [];
    const add = (cat, item, ty, k, why, ours, other, en, file) => S.push([cat, item, ty, k, why, ours, other, en, file]);
    const isOld = (f) => /_old\d+\//.test(f);
    const oldNo = (f) => {
      const m = f.match(/_old(\d+)\//);
      return m && use[m[1] - 1] ? '#' + use[m[1] - 1][0] : '';
    };
    const walk = (d) =>
      fs.existsSync(d)
        ? fs
            .readdirSync(d, { withFileTypes: true })
            .flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : /\.xml$/i.test(e.name) ? [d + '/' + e.name] : []))
        : [];
    const ent = [];
    for (const d of [id, ...on.map((x) => id + '/' + x)])
      for (const f of walk(PK + d + '/Languages/Japanese')) {
        const m = f.match(/\/(Keyed|DefInjected)\/(?:([^\/]+)\/)?/i);
        if (!m) continue;
        const kd = /keyed/i.test(m[1]);
        let x;
        try {
          x = c.parseLang(c.readLangFile(f));
        } catch (e) {
          add('要修正', '読み込み', kd ? 'Keyed' : m[2], '', 'XMLが壊れている: ' + e.message, '', '', '', f.slice(PK.length));
          continue;
        }
        const T = kd ? null : D.fullT(m[2]);
        for (const e of x) if (e.v != 'TODO') ent.push({ kd, T, s: kd ? 'Keyed' : m[2], e, f, rel: f.slice(PK.length), old: isOld(f) });
      }
    const E = (T, k) => (D.eng[T] || {})[k];
    const injOf = (e) => e.T && ((D.inj[e.T] || {})[e.e.k] || (D.byOld[e.T] || {})[e.e.k]);
    const npOf = (e) => {
      const o = injOf(e);
      const g = E(e.T, e.e.k);
      return (g && g.norm) || (o && o.np) || null;
    };
    const byNp = {},
      byKey = {};
    for (const e of ent) {
      const q = e.kd ? 'K|' + e.e.k : e.T + '|' + e.e.k;
      (byKey[q] = byKey[q] || []).push(e);
      if (!e.kd && e.T) {
        const p = npOf(e);
        if (p) (byNp[e.T + '|' + p] = byNp[e.T + '|' + p] || []).push(e);
      }
    }
    const enOf = (e) =>
      e.kd
        ? (D.EN[e.e.k] || {}).v || ''
        : (() => {
            const o = injOf(e);
            const g = E(e.T, e.e.k);
            return o && o.ok ? o.old : g ? g.v : '';
          })();
    const bad = {};
    for (const r of DR) bad[r[2] + '|' + r[3] + '|' + r[10]] = r;
    const badOf = (e) => bad[e.s + '|' + e.e.k + '|' + e.rel];
    // 欄の名前だけで比べた 似た書き方 (番号ずれ用): 同じDef・同じ末尾の欄名で 途中の書き方だけ違うもの
    const tail = (k) =>
      k.split('.')[0] +
      '|' +
      k
        .replace(/\.slateRef$/, '')
        .split('.')
        .filter((x) => !/^\d+$/.test(x))
        .pop();
    const loose = {};
    for (const e of ent) if (!e.kd && !e.old) (loose[e.s + '|' + tail(e.e.k)] = loose[e.s + '|' + tail(e.e.k)] || []).push(e);
    // 1. 補完
    const fills = ent.filter((e) => e.old);
    const frows = [];
    for (const e of fills) {
      let same = '',
        st = '';
      if (!e.kd) {
        const p = npOf(e);
        const q = p ? (byNp[e.T + '|' + p] || []).filter((x) => !x.old) : [];
        if (q.length) {
          same = q.map((x) => x.e.k + ' = ' + D.tx(x.e)).join(' / ');
          st = '同じ欄';
        } else {
          const l = (loose[e.s + '|' + tail(e.e.k)] || []).filter((x) => x.e.k != e.e.k);
          if (l.length) {
            same = l.map((x) => x.e.k + ' = ' + D.tx(x.e)).join(' / ');
            st = '書き方が似た欄(同じDef・同じ欄名)';
          }
        }
      }
      const b = badOf(e);
      const hit = b ? b[4] + ': ' + b[5] : '効く';
      const cat = st == '同じ欄' || (b && /NotInMod|NotRead|Broken/.test(b[4])) ? '要修正' : '確認';
      add(
        cat,
        '1 旧訳からの補完',
        e.s,
        e.e.k,
        '旧訳 ' + oldNo(e.f) + ' から補完。' + hit + (st ? '。' + st + 'が新しいZIPにある' : ''),
        D.tx(e.e),
        same,
        enOf(e),
        e.rel,
      );
      frows.push([id, oldNo(e.f), e.s, e.e.k, D.tx(e.e), enOf(e), same, st, hit]);
    }
    // 2. 読まれない・当たらない・二重
    for (const e of ent) {
      if (e.old) continue;
      const b = badOf(e);
      if (!b || /^Lost/.test(b[4])) continue;
      const absent = /Defが無い|英語のKeyedに無い/.test(b[5]);
      add(
        absent ? '確認' : '要修正',
        '2 効かない訳',
        e.s,
        e.e.k,
        b[4] + ': ' + b[5] + (b[11] ? ' [' + b[11] + ']' : ''),
        D.tx(e.e),
        b[6] ? b[6] + ' → ' + b[8] : b[8],
        b[9],
        e.rel,
      );
    }
    for (const q in byKey) {
      const l = byKey[q].filter((e) => !e.old);
      if (l.length > 1) {
        const diff = new Set(l.map((e) => D.tx(e.e))).size > 1;
        add(
          diff ? '要修正' : '確認',
          '2 自分のZIPの中の重複',
          l[0].s,
          l[0].e.k,
          '同じキーが ' + l.length + ' か所' + (diff ? ' (訳文が違う)' : ' (訳文は同じ)'),
          D.tx(l[0].e),
          l
            .slice(1)
            .map((x) => x.rel + ' → ' + D.tx(x.e))
            .join(' / '),
          enOf(l[0]),
          l[0].rel,
        );
      }
    }
    for (const q in byNp) {
      const l = byNp[q].filter((e) => !e.old);
      if (new Set(l.map((e) => e.e.k)).size > 1)
        add(
          '要修正',
          '2 自分のZIPの中の重複',
          l[0].s,
          l[0].e.k,
          '同じ欄を別の書き方で ' + l.length + ' 回訳している',
          D.tx(l[0].e),
          l
            .slice(1)
            .map((x) => x.e.k + ' = ' + D.tx(x.e))
            .join(' / '),
          enOf(l[0]),
          l[0].rel,
        );
    }
    for (const r of L2)
      if (r[0] == 'LANGERR' && r[1].replace(/\\/g, '/').includes('/' + id + '/'))
        add('要修正', '2 読み込みエラー', '', '', r[1].replace(/ from \(.*?\)(?=:)/, '').slice(0, 400), '', '', '', '');
    // 2b. ZIPの中身そのもの (統合処理が黙って落とす 壊れたファイル・二重の訳も拾う)
    {
      let Z = null;
      try {
        Z = require('./lib/zip.js').readZip(zip);
      } catch (e) {
        notes.push('ZIPの中身の点検ができない: ' + e.message);
      }
      if (Z) {
        const mk = new Set(),
          rootsIn = {},
          raw = [];
        for (const f of walk(w + '/r1/mg/' + id)) {
          const m = f.match(/\/(Keyed|DefInjected)\/(?:([^\/]+)\/)?/i);
          if (!m || isOld(f)) continue;
          try {
            for (const e of c.parseLang(c.readLangFile(f))) mk.add((/keyed/i.test(m[1]) ? 'Keyed' : m[2]) + '|' + e.k);
          } catch {}
        }
        const why = {};
        for (const r of L1)
          if (r[0] == 'MGKEY' && r[1] == id) {
            const q = r[3].split('|');
            (why[
              (q[0] == 'K'
                ? 'Keyed'
                : c
                    .shortT(q[1] || '')
                    .split('.')
                    .pop()) +
                '|' +
                q.slice(q[0] == 'K' ? 1 : 2).join('|')
            ] =
              why[
                (q[0] == 'K'
                  ? 'Keyed'
                  : c
                      .shortT(q[1] || '')
                      .split('.')
                      .pop()) +
                  '|' +
                  q.slice(q[0] == 'K' ? 1 : 2).join('|')
              ] || []).push(r[2]);
          }
        for (const nm in Z) {
          const f = nm.replace(/\\/g, '/');
          const m = f.match(/^(.*?)(Keyed|DefInjected)\/(?:([^\/]+)\/)?.*\.xml$/i);
          if (!m || !/japanese/i.test(m[1])) continue;
          const kd = /keyed/i.test(m[2]),
            ty = kd ? 'Keyed' : m[3];
          let b, x;
          try {
            b = Z[nm]();
            x = c.parseLang(b[0] == 0xff && b[1] == 0xfe ? b.toString('utf16le') : b.toString('utf8'));
          } catch (e) {
            add('要修正', '2 読み込みエラー', ty, '', 'XMLが壊れていて このファイルの訳は全部捨てられる: ' + e.message, '', '', '', f);
            continue;
          }
          const T = kd ? null : D.fullT(ty);
          for (const e of x)
            if (e.k != 'rep' && e.v != 'TODO') {
              const g = T && E(T, e.k);
              raw.push({ root: m[1], ty, f, e, p: g ? g.norm : e.k });
              if (mk.has(ty + '|' + e.k)) rootsIn[m[1]] = 1;
            }
        }
        const a = {};
        for (const r of raw) if (rootsIn[r.root]) (a[r.root + '|' + r.ty + '|' + r.p] = a[r.root + '|' + r.ty + '|' + r.p] || []).push(r);
        const seen = new Set();
        for (const q in a) {
          const l = a[q];
          if (l.length < 2) continue;
          for (const r of l) seen.add(r);
          const dk = new Set(l.map((r) => r.e.k)).size > 1,
            diff = new Set(l.map((r) => D.tx(r.e))).size > 1;
          add(
            dk || diff ? '要修正' : '確認',
            '2 自分のZIPの中の重複',
            l[0].ty,
            l[0].e.k,
            (dk ? '同じ欄を別の書き方で ' + l.length + ' 回訳している' : '同じキーが ' + l.length + ' か所') +
              (diff ? ' (訳文が違う)' : ' (訳文は同じ)'),
            D.tx(l[0].e),
            l
              .slice(1)
              .map((r) => r.f + ' ' + r.e.k + ' → ' + D.tx(r.e))
              .join(' / '),
            '',
            l[0].f,
          );
        }
        const RS = {
          SameFieldKeys: '同じ欄の別の書き方があるため',
          ExcludedKeys: 'MODの内蔵日本語やほかの訳に任せるため',
          ObsoleteKeys: '今のMODに無い欄のため',
        };
        for (const r of raw)
          if (rootsIn[r.root] && !seen.has(r) && !mk.has(r.ty + '|' + r.e.k)) {
            const y = (why[r.ty.split('.').pop() + '|' + r.e.k] || []).map((x) => RS[x] || x);
            add(
              '確認',
              '2 導入時に捨てられる訳',
              r.ty,
              r.e.k,
              '連携ツールの統合処理で落ちる' +
                (y.length ? ': ' + y.join('、') : ' (理由はツールが出さない。英文と同じ訳、リストの形の衝突など)'),
              D.tx(r.e),
              '',
              ((T) => {
                const g = T && E(T, r.e.k);
                return g ? g.v : '';
              })(r.ty == 'Keyed' ? null : D.fullT(r.ty)),
              r.f,
            );
          }
      }
    }
    // 3. ほかの訳との重なり
    const mineF = (f) => f.startsWith(PK + id + '/');
    const kidx = {};
    const need = new Set(ent.filter((e) => e.kd).map((e) => e.e.k));
    for (const f of D.files) {
      if (!/\/Keyed\//i.test(f) || mineF(f)) continue;
      for (const e of D.get(f) || []) if (need.has(e.k)) (kidx[e.k] = kidx[e.k] || []).push([f, e]);
    }
    const npO = {};
    for (const T in D.inj)
      for (const k in D.inj[T]) {
        const o = D.inj[T][k];
        if (o.np) (npO[T + '|' + o.np] = npO[T + '|' + o.np] || []).push(o);
      }
    let win = 0,
      lose = 0,
      sameN = 0;
    const place = (f) => D.who(f) + ' / ' + f.split('/Languages/').pop();
    for (const e of ent) {
      const b = badOf(e);
      if (b && /^Lost/.test(b[4])) {
        lose++;
        const s = b[4] == 'LostSame';
        if (s) sameN++;
        add(
          s ? '実害なし' : '確認',
          '3 ほかの訳と重なる (負け)',
          e.s,
          e.e.k,
          b[5] + (e.old ? ' (補完された訳)' : ''),
          D.tx(e.e),
          b[6] + ' → ' + b[8],
          b[9],
          e.rel,
        );
        continue;
      }
      const oth = e.kd
        ? (kidx[e.e.k] || []).map((x) => [x[0], D.tx(x[1])])
        : [
            ...(D.idx[e.T + '|' + e.e.k] || []).filter((x) => !mineF(x[0])).map((x) => [x[0], D.tx(x[2])]),
            ...(npO[e.T + '|' + npOf(e)] || [])
              .filter((o) => o.k != e.e.k && !byKey[e.T + '|' + o.k])
              .map((o) => [D.src(o), o.v + ' (キー ' + o.k + ')', o.v]),
          ];
      if (b || !oth.length) continue;
      win++;
      const s = oth.every((x) => (x[2] || x[1]) == D.tx(e.e));
      if (s) sameN++;
      add(
        s ? '実害なし' : '確認',
        '3 ほかの訳と重なる (勝ち)',
        e.s,
        e.e.k,
        'こちらの訳が使われる' + (e.old ? ' (補完された訳)' : ''),
        D.tx(e.e),
        oth.map((x) => place(x[0]) + ' → ' + x[1]).join(' / '),
        enOf(e),
        e.rel,
      );
    }
    // 4. 内部の名前
    const NAME = require('./lib/internal.js');
    for (const e of ent) {
      if (e.kd) continue;
      const r = NAME(e.s, e.e.k, D.tx(e.e), enOf(e));
      if (r)
        add(
          r[0],
          '4 内部の名前に日本語',
          e.s,
          e.e.k,
          r[1] + (e.old ? ' (旧訳 ' + oldNo(e.f) + ' からの補完)' : ''),
          D.tx(e.e),
          '',
          enOf(e),
          e.rel,
        );
    }
    // 既知として下げる
    if (known) {
      const K = new Set(
        c
          .readLangFile(path.resolve(known))
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
          .map((l) => l.split('\t').slice(0, 2).join('|')),
      );
      for (const s of S)
        if (s[0] == '要修正' && K.has(s[2] + '|' + s[3])) {
          s[0] = '確認';
          s[4] = '(既知) ' + s[4];
        }
    }
    const rank = { 要修正: 0, 確認: 1, 実害なし: 2 };
    S.sort((a, b) => rank[a[0]] - rank[b[0]] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
    const WD = TS.length > 1 ? W + '/' + id : W;
    fs.mkdirSync(WD, { recursive: true });
    c.tsv(WD + '/findings.tsv', ['分類', '項目', '種類', 'キー', '理由', 'このZIPの訳', '相手・同じ欄の別の訳', '英文', '訳ファイル'], S);
    c.tsv(
      WD + '/fills.tsv',
      ['WorkshopID', '旧ZIP番号', '種類', 'キー', '補完された訳', '英文', '新ZIPの同じ欄のキーと訳', '重なり方', '効くか'],
      frows,
    );
    const cn = (k) => S.filter((s) => s[0] == k).length;
    const ok = n.KOk + n.DOk,
      all = n.KAll + n.DAll;
    const g = {};
    for (const s of S) {
      const k = s[0] + '  ' + s[1] + '  ' + (s[1][0] == '3' ? s[4].replace(/ \(補.*/, '') : s[4].replace(/ \[[^]*/, ''));
      g[k] = (g[k] || 0) + 1;
    }
    const T = [];
    T.push(
      '投稿前検証  ' + me[2] + ' (' + id + ')  ' + stamp,
      'ZIP: ' + zip,
      '旧訳: ' +
        (use.map((x) => '#' + x[0]).join(', ') || 'なし') +
        (dropped.length ? '  (3番目以降は連携ツールが使わないので除外: ' + dropped.map((x) => '#' + x[0]).join(', ') + ')' : ''),
    );
    if (lack.length) T.push('不足: ' + lack.map((x) => '#' + x).join(', ') + ' がキャッシュに無い。この版からの補完は調べられていない');
    for (const x of notes) T.push('注意: ' + x);
    T.push(
      '',
      '予想する適用率: ' +
        ok +
        '/' +
        all +
        ' (' +
        (all ? (ok < all ? Math.min(99, Math.round((ok * 100) / all)) : 100) : 0) +
        '%)  Keyed ' +
        n.KOk +
        '/' +
        n.KAll +
        '・DefInjected ' +
        n.DOk +
        '/' +
        n.DAll +
        '  負けた ' +
        n.Lost +
        '(うち同じ訳文 ' +
        n.LostSame +
        ')  当たらない ' +
        n.NotInMod +
        '  読まれない ' +
        n.NotRead +
        '  壊れ ' +
        n.Broken,
      '旧訳からの補完: ' + fills.length + ' 件',
      'ほかの訳との重なり: 負け ' + lose + '・勝ち ' + win + ' (うち同じ訳文 ' + sameN + ')',
      '条件つきフォルダ: ' + (conds.map((r) => r[2] + '=' + (r[4] == '1' ? '有効' : '無効')).join(' ') || 'なし'),
      '',
      '要修正 ' + cn('要修正') + ' / 確認 ' + cn('確認') + ' / 実害なし ' + cn('実害なし'),
      ...Object.entries(g).map((x) => '  ' + String(x[1]).padStart(4) + '  ' + x[0]),
      '',
      '一覧: ' + WD + '/findings.tsv (補完だけの一覧: fills.tsv)',
    );
    fs.writeFileSync(WD + '/summary.txt', '\uFEFF' + T.join('\r\n') + '\r\n');
    console.log('\n' + T.join('\n'));
    fixes += cn('要修正');
    S.length = 0;
  }
  if (!process.env.PRECHECK_KEEP)
    for (const x of ['r1', 'r2', 'sandbox', '2game_jp_local']) fs.rmSync(w + '/' + x, { recursive: true, force: true });
  say('終わり');
  process.exitCode = fixes ? 1 : 0;
})().catch((e) => {
  try {
    fs.writeFileSync(GO, 'stop');
  } catch {}
  console.error('中止: ' + (e.stack || e));
  process.exitCode = 2;
});
