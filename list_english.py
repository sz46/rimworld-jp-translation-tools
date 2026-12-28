"""MODが画面に出す英文を一覧にし, 今ある日本語訳と並べて, 訳の抜けを探す.

使い方:
  python list_english.py MODのフォルダ [--current 今ある訳のZIPかフォルダ] [--game ゲームのフォルダ]
                         [--parent 前提MODのフォルダ] [--source ソースのフォルダ] [--out 出力.tsv]

MOD, ゲーム, 今ある訳は読むだけで, 変更しない.
"""
import argparse
import collections
import copy
import os
import re

from jpcommon import (Files, child, die, element_text, language_entries, load_folders,
                      norm_newline, parse_xml, setup_output, write_tsv)

HERE = os.path.dirname(os.path.abspath(__file__))
# 部品を番号ではなく名前で指すときに使われる項目
NAME_FIELDS = ("label", "customLabel", "untranslatedLabel", "untranslatedCustomLabel", "compClass", "def", "defName",
               "verbClass", "name", "slateRef", "inSignal", "soundDef", "texPath", "inspectTabClass", "thingDef")


def load_field_names():
    with open(os.path.join(HERE, "data", "display_fields.txt"), encoding="utf-8") as f:
        return {line.strip() for line in f if line.strip() and not line.startswith("#")}


def merge(parent, node):
    """親の定義に子の定義を重ねる (ゲームの継承と同じ考え方)."""
    if node.get("Inherit", "").lower() == "false":
        return copy.deepcopy(node)
    out = copy.deepcopy(parent)
    out.attrib.clear()
    out.attrib.update(node.attrib)
    if len(node) == 0:
        if (node.text or "").strip():
            for c in list(out):
                out.remove(c)
            out.text = node.text
        return out
    for c in node:
        if not isinstance(c.tag, str):
            continue
        same = None if c.tag == "li" else out.find(c.tag)
        if same is None:
            out.append(copy.deepcopy(c))
        else:
            out[list(out).index(same)] = merge(same, c)
    return out


class Mod:
    """MODのフォルダを読み, 継承を反映した定義を作る."""

    def __init__(self, path, version):
        self.files = Files(path)
        self.folders = load_folders(self.files, "", version)
        self.errors = []
        self.defs = []      # (定義, 条件, ファイル)
        self.named = {}     # (型, Name) -> 定義
        seen = set()
        self.roots = []
        for folder, cond in self.folders:
            if folder.lower() in seen:
                continue
            seen.add(folder.lower())
            self.roots.append((folder + "/" if folder else "", cond))
        for root, cond in self.roots:
            for name, tree in self.xml(root + "Defs/"):
                for d in tree:
                    if not isinstance(d.tag, str):
                        continue
                    if d.get("Name"):
                        self.named[d.tag, d.get("Name")] = d
                    self.defs.append((d, cond, name))

    def xml(self, prefix):
        for name in self.files.names:
            if name.lower().startswith(prefix.lower()) and name.lower().endswith(".xml"):
                tree, err = parse_xml(self.files.read(name))
                if err:
                    self.errors.append((name, err))
                else:
                    yield name, tree


def game_parents(path):
    """ゲーム本体の Data から, 親になる定義だけを集める."""
    named = {}
    data = os.path.join(path, "Data")
    if not os.path.isdir(data):
        die("ゲームのフォルダに Data がありません: " + path)
    for d, _, fs in os.walk(data):
        if "/Defs" not in d.replace(os.sep, "/"):
            continue
        for f in fs:
            if f.endswith(".xml"):
                with open(os.path.join(d, f), "rb") as h:
                    tree, err = parse_xml(h.read())
                if not err:
                    for e in tree:
                        if isinstance(e.tag, str) and e.get("Name"):
                            named.setdefault((e.tag, e.get("Name")), e)
    return named


def resolve(d, named, missing, chain=()):
    parent = d.get("ParentName")
    if not parent:
        return d
    base = named.get((d.tag, parent))
    if base is None:
        missing.add(f"{d.tag} {parent}")
        return d
    if base is d or parent in chain:
        return d
    return merge(resolve(base, named, missing, chain + (parent,)), d)


def handle(text):
    return re.sub(r"[^A-Za-z0-9_]", "", text.strip().replace(" ", "_"))


def handles(li):
    """一覧の部品を指せる名前の候補."""
    out = set()
    for f in NAME_FIELDS:
        t = li.findtext(f)
        if t:
            out |= {handle(t), handle(t.split(".")[-1])}
    cls = li.get("Class")
    if cls:
        out |= {handle(cls), handle(cls.split(".")[-1]), handle(re.sub(r"^.*CompProperties_", "Comp", cls))}
    return out


def find(root, path):
    """翻訳キーの道筋をたどって, 当たる要素を返す. 当たらなければ None."""
    path = list(path)
    if path and path[-1] == "slateRef":     # クエストの文は, 値を持つ要素の後ろに slateRef が付く
        path.pop()
    e = root
    for i, seg in enumerate(path):
        if seg == "value" and i == len(path) - 1 and not len(e):
            return e
        items = [c for c in e if c.tag == "li"]
        if seg.isdigit() and items:
            if int(seg) >= len(items):
                return None
            e = items[int(seg)]
            continue
        c = child(e, seg)
        if c is not None:
            e = c
            continue
        hits, number = [c for c in items if seg in handles(c)], 0
        m = re.fullmatch(r"(.+)-(\d+)", seg)
        if not hits and m:
            hits, number = [c for c in items if m[1] in handles(c)], int(m[2])
        if len(hits) <= number:
            return None
        e = hits[number]
    return e


def outline(path):
    """番号と slateRef を除いた道筋. 部品の番号だけが違うキーを見つけるために使う."""
    return ".".join(s for s in path if not s.isdigit() and s not in ("slateRef", "value"))


def looks_like_sentence(text):
    return bool(re.search(r"[A-Za-z]{2,}[,.!?]? [A-Za-z(]", text)) and not re.search(r"^[\w ]+(/[\w ]+)+$|^\(?[\d., -]+\)?$", text)


def classify(path, text, fields):
    """画面に出る文か (表示文), 出そうな文か (候補), それ以外かを, 項目の名前と文の形で分ける."""
    names = [s for s in path if not s.isdigit()]
    field = names[-1] if names else ""
    if field in fields or (field == "symbol" and any(n in fields for n in names)):
        return "表示文"
    if field.endswith(("Mode", "Filter", "Flags", "Tags")):     # 決まった値を並べる項目
        return "その他"
    if re.fullmatch(r"\w*[_.]\w*", text):     # 別の定義や翻訳キーの名前
        return "その他"
    if looks_like_sentence(text) or field.endswith(("Label", "Text", "Message", "Letter", "Description", "Desc")):
        return "候補"
    return "その他"


def walk(e, path=()):
    """末端の要素を (要素, 道筋) で順に返す."""
    n = 0
    for c in e:
        if not isinstance(c.tag, str):
            continue
        seg = c.tag
        if seg == "li":
            seg, n = str(n), n + 1
        if len(c):
            yield from walk(c, path + (seg,))
        else:
            yield c, path + (seg,)


def main():
    setup_output()
    a = argparse.ArgumentParser(description="MODが画面に出す英文を一覧にし, 今ある訳と並べる")
    a.add_argument("mod", help="MODのフォルダ")
    a.add_argument("--current", help="今ある日本語訳のZIPかフォルダ")
    a.add_argument("--game", help="ゲームのフォルダ. 本体の親の定義から継承した文も拾える")
    a.add_argument("--parent", action="append", default=[], help="前提MODのフォルダ. 何回でも書ける")
    a.add_argument("--source", help="MODのソースコード (.cs) のフォルダ. 英語ファイルにない翻訳キーを探す")
    a.add_argument("--version", default="1.7", help="ゲームの版 (既定は 1.7)")
    a.add_argument("--all", action="store_true", help="画面に出ないと思われる項目も書き出す")
    a.add_argument("--out", default="英文一覧.tsv", help="出力するTSV")
    o = a.parse_args()

    fields = load_field_names()
    mod = Mod(o.mod, o.version)
    named = game_parents(o.game) if o.game else {}
    for p in o.parent:
        named.update(Mod(p, o.version).named)
    named.update(mod.named)

    current = collections.defaultdict(list)
    if o.current:
        entries, broken = language_entries(Files(o.current), "japanese")
        for name, err in broken:
            print(f"読めない訳のファイル: {name}: {err}")
        for e in entries:
            current[e["key"]].append(e["text"])
    used, rows = set(), []

    def add(key, cond, en, kind, file, ja_key=None, shifted=False):
        ja_key = ja_key or key
        ja = current.get(ja_key, [""])[0]
        if ja_key in current:
            used.add(ja_key)
        state = "" if not o.current else "訳なし" if not ja.strip() else \
            "英文と同じ" if norm_newline(ja) == norm_newline(en) else "訳あり (番号が違う)" if shifted else "訳あり"
        rows.append([ja_key, cond, en, ja, state, kind, file])

    # Keyed と Strings
    english, _ = language_entries(mod.files, "english")
    active = {root: cond for root, cond in mod.roots}
    keyed = set()
    for e in english:
        if e["base"] not in active:
            continue
        kind = e["key"].split("|")[0]
        if kind == "Keyed":
            keyed.add(e["key"][6:])
        if e["text"].strip():
            add(e["key"], active[e["base"]], e["text"], "表示文", e["file"])

    # 今ある訳を, 型と defName ごとにまとめる
    by_def = collections.defaultdict(list)
    for k in current:
        t, _, rest = k.partition("|")
        if t not in ("Keyed", "Strings"):
            by_def[rest.split(".")[0]].append((t, k, rest.split(".")[1:]))

    missing = set()
    for d, cond, file in mod.defs:
        name = (d.findtext("defName") or "").strip()
        if not name or d.get("Abstract", "").lower() == "true":
            continue
        full = resolve(d, named, missing)
        points, loose = {}, collections.defaultdict(list)
        for t, key, path in by_def.get(name, []):
            if t.split(".")[-1] == d.tag.split(".")[-1]:
                e = find(full, path)
                if e is not None:
                    points.setdefault(id(e), key)
                else:
                    loose[outline(path)].append(key)
        leaves = list(walk(full))
        # 親の定義が見つからないと, 部品の番号がずれる. 道筋と数が同じなら, 順に対応させる
        shifted = set()
        for sign, keys in loose.items():
            rest = [e for e, path in leaves if id(e) not in points and outline(path) == sign]
            if len(rest) == len(keys):
                for e, key in zip(rest, sorted(keys, key=lambda k: [int(x) if x.isdigit() else 0 for x in k.split(".")])):
                    points[id(e)] = key
                    shifted.add(id(e))
        for e, path in leaves:
            text = (e.text or "").strip()
            if not re.search("[A-Za-z]", text) or path[0] == "defName":
                continue
            kind = classify(path, text, fields)
            if d.tag == "QuestScriptDef" and re.fullmatch(r"\$?\w+", text):    # 変数や信号の名前
                kind = "その他"
            key = f"{d.tag}|{name}." + ".".join(path)
            if kind == "その他" and not o.all and id(e) not in points:
                continue
            add(key, cond, text, kind, file, points.get(id(e)), id(e) in shifted)

    # Patches で足される文. キーは対象の定義で決まるので, 書き換え先を示す
    for root, cond in mod.roots:
        for file, tree in mod.xml(root + "Patches/"):
            parents = {c: p for p in tree.iter() for c in p}
            for value in tree.iter("value"):
                target = parents[value].findtext("xpath") or ""
                for e in value.iter():
                    text = (e.text or "").strip()
                    if not isinstance(e.tag, str) or len(e) or not re.search("[A-Za-z]", text):
                        continue
                    tag = e.tag if e.tag != "li" else parents[e].tag
                    kind = classify((tag,), text, fields)
                    if kind != "その他" or o.all:
                        rows.append([f"(Patches) {target.strip()} : {tag}", cond, text, "", "要確認" if o.current else "", kind, file])

    # コードだけに書かれた翻訳キー
    if o.source:
        for d, _, fs in os.walk(o.source):
            for f in fs:
                if not f.endswith(".cs"):
                    continue
                with open(os.path.join(d, f), encoding="utf-8-sig", errors="replace") as h:
                    code = h.read()
                for k in re.findall(r'"([A-Za-z_][\w.\-]*)"\s*\.\s*(?:Translate|TranslateSimple|CanTranslate)\b', code):
                    if k not in keyed:
                        keyed.add(k)
                        add("Keyed|" + k, "", "", "コードのキー", f)

    write_tsv(o.out, ["翻訳キー", "読み込み条件", "英語原文", "今ある訳", "状態", "種類", "ファイル"], rows)
    print("読み込むフォルダ:", ", ".join((f or "(一番上)") + (f" [{c}]" if c else "") for f, c in mod.folders))
    print(f"{o.out}: {len(rows)}行")
    for (kind, state), n in sorted(collections.Counter((r[5], r[4]) for r in rows).items()):
        print(f"  {kind} {state}: {n}")
    for name, err in mod.errors:
        print(f"読めないXML: {name}: {err}")
    if missing:
        print("親の定義が見つからないもの (--game か --parent を足すと, 継承した文も拾える):")
        for m in sorted(missing):
            print("  " + m)
    left = sorted(k for k in current if k not in used)
    if left:
        path = os.path.splitext(o.out)[0] + "_当たらなかった訳.tsv"
        write_tsv(path, ["翻訳キー", "今ある訳"], [[k, current[k][0]] for k in left])
        print(f"{path}: {len(left)}行. 自動で作られる名前, Patches で足される文, 書き方の変わったキーなどが入る. 捨てる前に1件ずつ調べる")


if __name__ == "__main__":
    main()
