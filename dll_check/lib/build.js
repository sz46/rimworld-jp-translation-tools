// headless.cs を, Windows に付いている PowerShell で headless.exe にする. 前に作ったものより新しいときだけ作り直す
const fs = require('fs');
const cp = require('child_process');

module.exports = (here, die) => {
  const source = here + '/headless.cs';
  const exe = here + '/headless.exe';
  if (fs.existsSync(exe) && fs.statSync(exe).mtimeMs > fs.statSync(source).mtimeMs) return exe;
  const q = (s) => "'" + s.replace(/'/g, "''") + "'";
  const script = [
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    `Remove-Item -LiteralPath ${q(exe)} -ErrorAction SilentlyContinue`,
    `try { Add-Type -TypeDefinition (Get-Content -Raw -Encoding utf8 -LiteralPath ${q(source)}) -OutputAssembly ${q(exe)} -OutputType ConsoleApplication -IgnoreWarnings ` +
      '-ReferencedAssemblies System.Xml,System.Core,System.Xml.Linq,System.IO.Compression,System.IO.Compression.FileSystem -ErrorAction SilentlyContinue -ErrorVariable ev } catch {}',
    'foreach ($x in $ev) { if ($x.TargetObject) { $x.TargetObject.ErrorNumber + " " + $x.TargetObject.ErrorText + " @" + $x.TargetObject.Line } }',
  ].join('\n');
  const r = cp.spawnSync('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    encoding: 'utf8',
  });
  if (!fs.existsSync(exe)) die('headless.cs をビルドできなかった: ' + (r.error ? r.error.message : r.stdout + r.stderr).slice(0, 1500));
  return exe;
};
