// 有効なMODを, 読み込み順に [packageId, フォルダ, MOD名] で返す
const fs = require('fs');
module.exports = (G, W, CONFIG) => {
  const cfg = fs.readFileSync(CONFIG + 'Config/ModsConfig.xml', 'utf8');
  const act = [...cfg.match(/<activeMods>([^]*?)<\/activeMods>/)[1].matchAll(/<li>([^<]+)</g)].map((m) => m[1].trim().toLowerCase());
  const by = {},
    dup = [];
  for (const r of [G + 'Data/', G + 'Mods/', W])
    for (const x of fs.existsSync(r) ? fs.readdirSync(r) : []) {
      let a;
      const d = fs.existsSync(r + x + '/About') ? fs.readdirSync(r + x + '/About').find((f) => /^about\.xml$/i.test(f)) : 0;
      if (!d) continue;
      a = fs.readFileSync(r + x + '/About/' + d);
      a = (a[0] == 0xff ? a.toString('utf16le') : a.toString('utf8'))
        .replace(/<!--[^]*?-->/g, '')
        .replace(/<(modDependencies\w*|loadAfter|loadBefore|forceLoad\w+|incompatibleWith\w*|descriptionsByVersion)>[^]*?<\/\1>/gi, '');
      const p = ((a.match(/<packageId>\s*([^<\s]+)/i) || [])[1] || '').toLowerCase();
      const n = ((a.match(/<name>([^<]*)</i) || [])[1] || x).trim();
      if (!p) continue;
      if (by[p]) {
        dup.push([p, by[p][0], r + x]);
        continue;
      }
      by[p] = [r + x, n];
    }
  const out = [],
    miss = [];
  for (const p of act) by[p] ? out.push([p, ...by[p]]) : miss.push(p);
  return { list: out, missing: miss, twice: dup.filter((d) => act.includes(d[0])) };
};
