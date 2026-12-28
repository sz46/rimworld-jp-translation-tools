"""翻訳照合.tsv の全行に, 機械で分かる検査をかける.

使い方:
  python check_text.py 翻訳照合.tsv [--glossary 用語表.tsv] [--out 検査結果.tsv]

翻訳照合.tsv の代わりに, それを入れた翻訳ZIPも渡せる. 渡したファイルは変更しない.
引っかかった行がすべて誤りとは限らない. 直すか, 直さない理由を残す.
"""
import argparse
import collections
import csv
import re

from jpcommon import Files, die, find_table, norm_newline, read_tsv, setup_output, write_tsv

RULE_HEAD = re.compile(r"^\w+(?:\([^)]*\))?\s*->", re.M)
MARK = re.compile(r"\{[^}]*\}|\[[^\]]*\]|</?[A-Za-z][^>]*>")
JA = r"[^\x00-\x7f]"
# 日本語では省いてよい代名詞の変数
PRONOUN = re.compile(r"\[\w+_(?:pronoun|possessive|objective)\]|\{\w+_(?:pronoun|possessive|objective)\}")
# 英単語で書かれた数. 訳で数字にしてもよい
NUMBER_WORDS = {
    "1": "one single singular once a an per each first", "2": "two twice double dual pair second both",
    "3": "three triple third", "4": "four fourth quarter", "5": "five fifth", "6": "six sixth", "7": "seven seventh",
    "8": "eight eighth", "9": "nine ninth", "10": "ten tenth", "12": "twelve dozen", "100": "hundred", "1000": "thousand"}


def marks(text):
    """置換記号, 文法変数, タグ, 文法規則の左側."""
    return collections.Counter(MARK.findall(text) + [re.sub(r"\s", "", m) for m in RULE_HEAD.findall(text)])


def plain(text):
    """記号を取り除いた, 表示される文だけ. 記号のあった所には, どの検査にもかからない文字を置く."""
    return MARK.sub("\0", RULE_HEAD.sub("", text))


def numbers(text):
    return collections.Counter(re.findall(r"\d+(?:\.\d+)?", re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", text)))


def number_diff(en, ja):
    """数字の違い. 英単語の数を数字で訳したものは除く."""
    words = set(re.findall(r"[a-z]+", en.lower()))
    a, b = numbers(en), numbers(ja)
    for n in list(b):
        if b[n] > a[n] and words & set(NUMBER_WORDS.get(n, "").split()):
            b[n] = a[n]
    return diff(a, b)


def diff(a, b):
    lost, extra = a - b, b - a
    out = []
    if lost:
        out.append("足りない: " + " ".join(lost.elements()))
    if extra:
        out.append("多い: " + " ".join(extra.elements()))
    return " / ".join(out)


def check_row(r):
    en, ja, key = norm_newline(r["en"]), norm_newline(r["new"]), r["key"]
    type_, _, path = key.partition("|")
    field = next((s for s in reversed(path.split(".")) if not s.isdigit() and s != "slateRef"), "")
    if not ja:
        if en and not re.search("訳さない|削除|対象外", r["judge"] + r["reason"]):
            yield "訳が空", ""
        return
    if path.endswith(".slateRef") and (field == "storeAs" or field.lower().endswith("signal")) and re.search(JA, ja):
        yield "内部の名前の訳", "訳すとクエストが正しく進まないことがある. 値を英語のまま入れる"
    if not en or en == ja:
        return
    body, body_en = plain(ja), plain(en)
    want, have = marks(en), marks(ja)
    for m in want:
        if PRONOUN.fullmatch(m) and have[m] < want[m]:
            want[m] = have[m]
    if diff(want, have):
        yield "記号の違い", diff(want, have)
    if number_diff(body_en, body):
        yield "数字の違い", number_diff(body_en, body)
    if en.count("\n") != ja.count("\n"):
        yield "改行の数", f"英文 {en.count(chr(10))}, 訳 {ja.count(chr(10))}"
    bad = re.findall(r"[，．（）！？％：、。　]", body)
    if bad:
        yield "全角の記号", "".join(dict.fromkeys(bad))
    if re.search(rf"{JA} +{JA}| [,.]|(?<={JA})[,.] +(?={JA})", body):
        yield "余分な空白", ""
    words = [w for w in re.findall(r"[A-Za-z]{3,}", body) if not w.isupper() and not re.fullmatch(r"Target[ABC]", w)]
    if words:
        yield "英単語", " ".join(dict.fromkeys(words))
    if re.search(r"(?<!\.)\.\.(?!\.)|[!?]\.|,\.|\.,|,,", body):
        yield "記号の重なり", ""
    if field.lower().endswith("description") and "->" not in en:
        if re.search(r"[.!?]$", en) and not re.search(r"[.!?)」』\"]$", ja):
            yield "文末の記号", ja[-15:]
        if type_ not in ("ThoughtDef", "PreceptDef"):
            ends = [s for s in re.split(r"(?<!\d)\.|[!?\n]", body) if re.search(JA, s)]
            odd = [s[-10:] for s in ends if re.search(r"(?:[うくすつぬむるぐぶいただ]|である)$", s)
                   and not re.search(r"(?:です|ます|ました|でした|ください|しょう)$", s)]
            if odd:
                yield "常体の文末", " / ".join(odd)
    if type_ == "JobDef" and field == "reportString" and "中" not in ja:
        yield "作業中の表示", ""
    if field == "jobString" and type_ == "RecipeDef" and "中" not in ja:
        yield "作業中の表示", ""
    if r["old"] and norm_newline(r["old"]) != ja and not r["reason"].strip():
        yield "変更の理由なし", ""


def load_glossary(paths):
    terms = {}
    for p in paths:
        with open(p, encoding="utf-8-sig", newline="") as f:
            for row in list(csv.reader(f, delimiter="\t"))[1:]:
                if len(row) > 1 and len(row[0]) >= 4 and row[1].strip():
                    terms.setdefault(row[0].strip().lower(), set()).update(x.strip() for x in row[1].split(" / "))
    return terms


def check_terms(en, ja, terms, longest):
    """長い語から順に探し, 用語表のどの訳も使われていない語を返す.

    1語だけの語は意味が広く, 文の中では無関係な所にも当たるので, 英文全体がその語のときだけ調べる.
    """
    words = re.findall(r"[A-Za-z][A-Za-z'\-]*", plain(en).lower())
    i = 0
    while i < len(words):
        for n in range(min(longest, len(words) - i), 0, -1):
            t = " ".join(words[i:i + n])
            if t in terms:
                if (n > 1 or len(words) == 1) and not any(j in ja for j in terms[t]):
                    yield t, sorted(terms[t], key=len)[:4]
                i += n - 1
                break
        i += 1


def main():
    setup_output()
    a = argparse.ArgumentParser(description="翻訳照合.tsv の訳文を検査する")
    a.add_argument("table", help="翻訳照合.tsv か, それを入れた翻訳ZIP")
    a.add_argument("--glossary", action="append", default=[], help="用語表のTSV (1列目が英語, 2列目が日本語). 何回でも書ける")
    a.add_argument("--out", default="検査結果.tsv", help="出力するTSV")
    o = a.parse_args()

    if o.table.lower().endswith(".zip"):
        files = Files(o.table)
        name = find_table(files)
        if not name:
            die("ZIPの中に 翻訳照合.tsv がありません")
        rows, have = read_tsv(files.read(name))
    else:
        with open(o.table, "rb") as f:
            rows, have = read_tsv(f.read())
    for c, label in (("key", "翻訳キー"), ("en", "英語原文"), ("new", "今回の訳")):
        if c not in have:
            die(f"「{label}」の列がありません")
    terms = load_glossary(o.glossary)
    longest = max((len(t.split()) for t in terms), default=0)

    out = []

    def hit(r, kind, detail):
        out.append([kind, r["line"], r["key"], r["en"], r["new"], detail])

    seen = {}
    same = collections.defaultdict(lambda: collections.defaultdict(list))
    for r in rows:
        for kind, detail in check_row(r):
            hit(r, kind, detail)
        k = (r["key"], r["cond"])
        if k in seen:
            hit(r, "キーの重複", f"{seen[k]}行目と同じ")
        seen.setdefault(k, r["line"])
        if norm_newline(r["en"]) and norm_newline(r["new"]):
            same[norm_newline(r["en"]).lower()][norm_newline(r["new"])].append(r)
        for t, ja in check_terms(r["en"], r["new"], terms, longest):
            hit(r, "用語表と違う", f"{t} = {' / '.join(ja)}")
    for variants in same.values():
        if len(variants) > 1:
            for rs in variants.values():
                hit(rs[0], "同じ英文で違う訳", f"{len(variants)}通り, この訳は{len(rs)}行")

    write_tsv(o.out, ["検査", "行", "翻訳キー", "英語原文", "訳", "内容"], out)
    print(f"{len(rows)}行を検査. {o.out}: {len(out)}件")
    for kind, n in collections.Counter(x[0] for x in out).most_common():
        print(f"  {kind}: {n}")


if __name__ == "__main__":
    main()
