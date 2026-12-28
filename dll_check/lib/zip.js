// 依存なしのZIP読み取り (store / deflate)
const fs = require('fs'),
  zlib = require('zlib');
exports.readZip = (f) => {
  const b = fs.readFileSync(f);
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) != 0x06054b50) e--;
  if (e < 0) throw Error('zipではない ' + f);
  let n = b.readUInt16LE(e + 10),
    p = b.readUInt32LE(e + 16);
  const r = {};
  while (n--) {
    const m = b.readUInt16LE(p + 10),
      cs = b.readUInt32LE(p + 20),
      nl = b.readUInt16LE(p + 28),
      xl = b.readUInt16LE(p + 30),
      cl = b.readUInt16LE(p + 32),
      o = b.readUInt32LE(p + 42),
      fl = b.readUInt16LE(p + 8);
    const raw = b.subarray(p + 46, p + 46 + nl);
    const nm = (
      fl & 0x800 ? raw.toString('utf8') : new TextDecoder(/^[\x00-\x7f]*$/.test(raw.toString('latin1')) ? 'utf-8' : 'shift_jis').decode(raw)
    ).replace(/\\/g, '/');
    if (!nm.endsWith('/'))
      r[nm] = () => {
        const s = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28);
        const d = b.subarray(s, s + cs);
        return m == 8 ? zlib.inflateRawSync(d) : Buffer.from(d);
      };
    p += 46 + nl + xl + cl;
  }
  return r;
};
