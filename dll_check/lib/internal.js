// 内部の名前 (合図・保存名など。画面に出ず 照合に使う文字) に日本語が入っていないか. 戻り値 [分類, 理由] か null
const jp = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;
const HARD =
  /^(storeAs|store\w*As|inSignal\w*|outSignal\w*|\w*Signal|\w*Signals|signal\w*|tag|tags|\w*Tag|\w*Tags|addToList|removeFromList|listName|compClass|defName|varName|expr)$/i;
const TEXT =
  /(label|text|title|desc|description|message|letter|rules?Strings|string|report|name|reason|summary|note|gizmo|symbol|adjective|jobString|text|speech|msg|rules)/i;
module.exports = (type, key, val) => {
  if (!jp.test(val)) return null;
  const sl = /\.slateRef$/.test(key);
  const seg = key.split('.').filter((x) => !/^\d+$/.test(x) && x != 'slateRef');
  let last = seg[seg.length - 1] || '';
  if (sl && last == 'value' && seg.length > 2) last = seg[seg.length - 2]; // …customLetterLabel.value.slateRef は 1つ前の名前で見る
  if (seg.length < 2) return null;
  if (HARD.test(last)) return ['要修正', '照合に使う項目 ' + last + ' に日本語'];
  if (sl && /^name$/i.test(last)) return ['要修正', '変数の名前 (name.slateRef) に日本語'];
  if (sl && !TEXT.test(last)) return ['確認', '.slateRef の項目 ' + last + ' に日本語 (文章の欄か確かめる)'];
  return null;
};
