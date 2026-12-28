// ゲーム, Workshop, 設定のフォルダと, 使う DLL の場所を決める. 指定がなければ Steam の記録から探す
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const HARMONY = '2009463077';
const TOOL = '3781432987';
const slash = (p) => path.resolve(p).replace(/\\/g, '/').replace(/\/?$/, '/');

function steamLibraries() {
  let steam = 'C:/Program Files (x86)/Steam';
  try {
    const out = cp.execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    steam = (out.match(/SteamPath\s+REG_SZ\s+(.+)/) || [])[1].trim();
  } catch {
    // 記録がなければ, 既定の場所を見る
  }
  try {
    const text = fs.readFileSync(steam + '/steamapps/libraryfolders.vdf', 'utf8');
    return [...text.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '/'));
  } catch {
    return [steam];
  }
}

function findDll(dirs, name) {
  for (const d of dirs) {
    if (fs.existsSync(d + '/' + name)) return d + '/' + name;
  }
  return null;
}

module.exports = (given, die) => {
  let game = given.game;
  if (!game) {
    game = steamLibraries()
      .map((l) => l + '/steamapps/common/RimWorld')
      .find((d) => fs.existsSync(d + '/Assembly-CSharp.dll'));
    if (!game) die('ゲームのフォルダが見つからない. --game で指定する');
  }
  game = slash(game);
  if (!fs.existsSync(game + 'Assembly-CSharp.dll')) die('ゲーム 1.7 の Assembly-CSharp.dll がない: ' + game);
  const workshop = slash(given.workshop || game + '../../workshop/content/294100');
  if (!fs.existsSync(workshop)) die('Workshop のフォルダが見つからない. --workshop で指定する: ' + workshop);
  const config = slash(given.config || (process.env.USERPROFILE || '') + '/AppData/LocalLow/Ludeon Studios/RimWorld by Ludeon Studios');
  if (!fs.existsSync(config + 'Config/ModsConfig.xml'))
    die('設定のフォルダに Config/ModsConfig.xml がない. --config で指定する: ' + config);
  const tool = findDll([workshop + TOOL + '/1.7/Assemblies', workshop + TOOL + '/Assemblies'], 'TwoGameJpCheck.dll');
  if (!tool) die('2game.info 連携ツール (Workshop ' + TOOL + ') の DLL がない. 購読してから使う');
  const harmony = findDll(
    [workshop + HARMONY + '/1.7/Assemblies', workshop + HARMONY + '/Current/Assemblies', workshop + HARMONY + '/Assemblies'],
    '0Harmony.dll',
  );
  if (!harmony) die('Harmony (Workshop ' + HARMONY + ') の DLL がない. 購読してから使う');
  if (!fs.existsSync(game + 'Mods/2game_jp_local/2game_jp_manifest.tsv'))
    die('連携ツールの訳フォルダ (Mods/2game_jp_local) がない. ツールで訳を1つ以上導入してから使う');
  return { game, workshop, config, tool, harmony };
};
