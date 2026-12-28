"""3本のスクリプトが共通で使う処理. 標準ライブラリだけで動く."""
import csv
import io
import os
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

# 翻訳照合.tsv の列名. 左が標準の名前で, 右は同じ意味で使われている別名
COLUMNS = {
    "key": ("翻訳キー", "キー"),
    "cond": ("読み込み条件", "条件"),
    "en": ("英語原文", "英文"),
    "old": ("前の訳", "公開旧訳(2game.info)", "今の訳"),
    "new": ("今回の訳", "今回の配布版", "訳", "直した訳"),
    "judge": ("判定",),
    "reason": ("理由",),
}


def die(message):
    sys.exit("エラー: " + message)


def setup_output():
    """Windows の端末でも日本語が化けないようにする."""
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")


class Files:
    """フォルダとZIPを, 同じ書き方で読む. どちらも読むだけで, 変更しない."""

    def __init__(self, path):
        self.path = path
        self.zip = None
        if os.path.isdir(path):
            self.names = sorted(
                os.path.relpath(os.path.join(d, f), path).replace(os.sep, "/")
                for d, _, fs in os.walk(path) for f in fs)
        elif zipfile.is_zipfile(path):
            self.zip = zipfile.ZipFile(path)
            self.names = sorted(n.replace("\\", "/") for n in self.zip.namelist() if not n.endswith("/"))
        else:
            die("フォルダでもZIPでもありません: " + path)

    def read(self, name):
        if self.zip:
            return self.zip.read(name)
        with open(os.path.join(self.path, name), "rb") as f:
            return f.read()


def parse_xml(data):
    """(ルート要素, エラー文) を返す."""
    try:
        return ET.fromstring(data), None
    except ET.ParseError as e:
        return None, str(e)


def norm_newline(text):
    """改行の書き方の違い (実際の改行と \\n) を揃える."""
    return (text or "").replace("\r\n", "\n").replace("\\n", "\n").strip()


def to_cell(text):
    """TSVの1つの欄に収まる形にする."""
    return (text or "").replace("\r\n", "\n").replace("\n", "\\n").replace("\t", "\\t")


def read_tsv(data):
    """TSVを, 標準の列名を持つ辞書の一覧にする. 足りない列は空になる."""
    text = data.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(text, newline=""), delimiter="\t"))
    if not rows:
        return [], set()
    head = [h.strip() for h in rows[0]]
    place = {}
    for std, names in COLUMNS.items():
        for n in names:
            if n in head:
                place[std] = head.index(n)
                break
    out = []
    for number, r in enumerate(rows[1:], 2):
        if not any(r):
            continue
        d = {c: (r[place[c]] if c in place and place[c] < len(r) else "") for c in COLUMNS}
        d["line"] = number
        out.append(d)
    return out, set(place)


def find_table(files):
    """ZIPかフォルダの中の 翻訳照合.tsv を探す."""
    hits = [n for n in files.names if n.endswith(".tsv") and "翻訳照合" in n.rsplit("/", 1)[-1]]
    return hits[0] if hits else None


def write_tsv(path, head, rows):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter="\t", lineterminator="\r\n")
        w.writerow(head)
        w.writerows([to_cell(str(c)) for c in r] for r in rows)


def child(element, name):
    """大文字と小文字を区別せずに子要素を探す."""
    for c in element:
        if isinstance(c.tag, str) and c.tag.lower() == name.lower():
            return c
    return None


def version_tuple(text):
    m = re.fullmatch(r"v?(\d+)\.(\d+)", text.strip())
    return (int(m[1]), int(m[2])) if m else None


def load_folders(files, root, version):
    """ゲームの指定の版で読み込まれるフォルダを [(フォルダ, 条件)] で返す.

    root は MOD のフォルダ (末尾は / か空文字). 指定の版の項目がなければ, それより前の一番新しい版を使う.
    """
    want = version_tuple(version)
    xml = next((n for n in files.names if n.lower() == (root + "LoadFolders.xml").lower()), None)
    if xml:
        tree, err = parse_xml(files.read(xml))
        if err:
            die(f"{xml} を読めません: {err}")
        found = {version_tuple(c.tag): c for c in tree if isinstance(c.tag, str) and version_tuple(c.tag)}
        usable = [v for v in found if v <= want]
        node = found[max(usable)] if usable else child(tree, "default")
        if node is not None:
            out = []
            for li in node:
                folder = (li.text or "").strip().strip("/").replace("\\", "/")
                cond = ", ".join(f"{k}={v}" for k, v in li.attrib.items())
                out.append((folder if folder != "." else "", cond))
            return out
    tops = {n[len(root):].split("/", 1)[0] for n in files.names if n.startswith(root) and "/" in n[len(root):]}
    out = [("", "")]
    if "Common" in tops:
        out.append(("Common", ""))
    usable = [(version_tuple(t), t) for t in tops if version_tuple(t) and version_tuple(t) <= want]
    if usable:
        out.append((max(usable)[1], ""))
    return out


def element_text(element):
    return "".join(element.itertext()) if len(element) else (element.text or "")


def language_entries(files, languages):
    """翻訳ファイルの全項目を返す. languages は読む言語フォルダの名前 (小文字, 前方一致).

    戻り値: 項目の一覧 (dict: key, text, file, base), 開けなかったファイルの一覧.
    base は Languages の手前までのフォルダ.
    """
    entries, broken = [], []
    for name in files.names:
        m = re.match(r"(.*?)(?:^|(?<=/))Languages/([^/]+)/(Keyed|DefInjected|Strings)/(.+)$", name, re.I)
        if not m or not m[2].lower().startswith(languages):
            continue
        base, kind, rest = m[1], m[3].lower(), m[4]
        if kind == "strings":
            if name.lower().endswith(".txt"):
                entries.append(dict(key="Strings|" + rest, text=files.read(name).decode("utf-8-sig"), file=name, base=base))
            continue
        if not name.lower().endswith(".xml"):
            continue
        tree, err = parse_xml(files.read(name))
        if err:
            broken.append((name, err))
            continue
        prefix = "Keyed" if kind == "keyed" else rest.split("/")[0]
        for e in tree:
            if not isinstance(e.tag, str):
                continue
            items = [c for c in e if c.tag == "li"]
            if items:
                for i, c in enumerate(items):
                    entries.append(dict(key=f"{prefix}|{e.tag}.{i}", text=element_text(c), file=name, base=base, list=True))
            else:
                entries.append(dict(key=f"{prefix}|{e.tag}", text=element_text(e), file=name, base=base))
    return entries, broken
