"""翻訳ZIPを配布する前に, 中身を確かめる.

使い方:
  python check_zip.py 翻訳ZIP [--old 前に配布したZIP] [--out 差分.tsv]

確かめること: XMLが開けるか / 翻訳照合.tsv と訳文が一致するか / キーの重複 / 同じ場所のファイルの衝突 /
              About.xml と LoadFolders.xml / DLL の混入 / 前のZIPとの差
渡したファイルは変更しない. 問題があれば, 終了コードが 1 になる.
"""
import argparse
import collections
import re
import sys

from jpcommon import (Files, find_table, language_entries, load_folders, norm_newline,
                      parse_xml, read_tsv, setup_output, write_tsv)


def entry_map(files):
    """(翻訳キー, Languages の手前のフォルダ) -> 訳文"""
    entries, broken = language_entries(files, "japanese")
    out = collections.defaultdict(list)
    for e in entries:
        out[e["key"], e["base"]].append(e)
    return out, broken


def main():
    setup_output()
    a = argparse.ArgumentParser(description="翻訳ZIPの中身を確かめる")
    a.add_argument("zip", help="翻訳ZIP (展開したフォルダでもよい)")
    a.add_argument("--old", help="前に配布したZIP. 訳文の差を書き出す")
    a.add_argument("--out", default="前の版との差.tsv", help="--old の差を書き出すTSV")
    a.add_argument("--version", default="1.7", help="ゲームの版 (既定は 1.7)")
    o = a.parse_args()
    files = Files(o.zip)
    problems = []
    entries, broken = entry_map(files)
    print(f"訳文: {sum(map(len, entries.values()))}件")
    if not entries:
        problems.append("Languages/Japanese の訳が1件もない")
    problems += [f"XMLが開けない: {n}: {e}" for n, e in broken]

    # 同じフォルダの中のキーの重複
    for (key, base), es in entries.items():
        if len(es) > 1:
            problems.append(f"キーの重複: {key} ({', '.join(e['file'] for e in es)})")

    # 翻訳MODごとの確認
    abouts = [n for n in files.names if re.search(r"(^|/)About/About\.xml$", n, re.I)]
    if not abouts:
        problems.append("About/About.xml がない")
    for n in abouts:
        tree, err = parse_xml(files.read(n))
        if err:
            problems.append(f"XMLが開けない: {n}: {err}")
            continue
        root = n[:-len("About/About.xml")]
        own = (tree.findtext("packageId") or "").strip().lower()
        targets = {(li.findtext("packageId") or "").strip().lower() for li in tree.iterfind("modDependencies/li")}
        targets |= {(li.text or "").strip().lower() for li in tree.iterfind("loadAfter/li")}
        if not own:
            problems.append(f"packageId がない: {n}")
        elif not re.fullmatch(r"(?=.{1,60}$)(?!\.)(?=.*\.)(?!.*\.\.)[a-z0-9.]+[a-z0-9]", own):
            problems.append(f"packageId の形が正しくない (英数字とピリオドだけ, ピリオドを1つ以上, 60字以内): {n}")
        elif own in targets:
            problems.append(f"翻訳先と同じ packageId を使っている: {n}")
        if o.version not in [(li.text or "").strip() for li in tree.iterfind("supportedVersions/li")]:
            problems.append(f"supportedVersions に {o.version} がない: {n}")
        if not targets:
            problems.append(f"modDependencies と loadAfter に翻訳先がない: {n}")
        folders = load_folders(files, root, o.version)
        bases = {root + (f + "/" if f else "") for f, _ in folders}
        inside = {b for _, b in entries if b.startswith(root)}
        for b in sorted(inside - bases):
            print(f"  注意: {o.version} では読み込まれないフォルダ: {b}")
        for f, _ in folders:
            b = root + (f + "/" if f else "")
            if f and not any(x.startswith(b) for x in files.names):
                problems.append(f"LoadFolders.xml にあるフォルダがない: {b}")
        # 別のフォルダにある, 同じ相対パスのファイル
        place = collections.defaultdict(set)
        for es in entries.values():
            for e in es:
                if e["base"] in bases:
                    place[e["file"][len(e["base"]):].lower()].add(e["file"])
        for names in place.values():
            if len(names) > 1:
                problems.append("同じ相対パスのファイルが複数ある: " + ", ".join(sorted(names)))
    for n in files.names:
        if n.lower().endswith((".dll", ".exe")):
            problems.append("DLL か実行ファイルが入っている: " + n)

    # 翻訳照合.tsv との照合
    table = find_table(files)
    if not table:
        problems.append("翻訳照合.tsv がない")
    else:
        rows, _ = read_tsv(files.read(table))
        want, have = collections.defaultdict(collections.Counter), collections.defaultdict(collections.Counter)
        for r in rows:
            if not r["new"].strip():     # 訳さないと記録した行
                continue
            want[re.sub(r"^Strings/", "Strings|", r["key"])][norm_newline(r["new"])] += 1
        for (key, _), es in entries.items():
            for e in es:
                if not e["text"].strip():
                    continue
                have[key][norm_newline(e["text"])] += 1
        # 一覧全体を1行にまとめた行 (キーの末尾に番号がない) は, 番号順につないだ訳文と比べる
        for key in [k for k in want if k not in have]:
            items = sorted((k for k in have if re.fullmatch(re.escape(key) + r"\.\d+", k)), key=lambda k: int(k.rsplit(".", 1)[1]))
            if items and all(len(have[k]) == 1 for k in items):
                text = "\n".join(next(iter(have[k])) for k in items)
                for k in items:
                    del have[k]
                have[key][text] += 1
        print(f"{table}: {len(rows)}行")
        for key in sorted(set(want) | set(have)):
            if key not in have:
                problems.append("翻訳照合.tsv にあって, 翻訳ファイルにない: " + key)
            elif key not in want:
                problems.append("翻訳ファイルにあって, 翻訳照合.tsv にない: " + key)
            elif set(want[key]) != set(have[key]):
                problems.append("訳文が 翻訳照合.tsv と違う: " + key)

    if o.old:
        old, _ = entry_map(Files(o.old))

        def group(m):
            g = collections.defaultdict(set)
            for (k, _), es in m.items():
                g[k] |= {norm_newline(e["text"]) for e in es}
            return g

        A, B = group(old), group(entries)
        out = []
        for k in sorted(set(A) | set(B)):
            if A.get(k) != B.get(k):
                kind = "追加" if k not in A else "削除" if k not in B else "変更"
                out.append([kind, k, " / ".join(sorted(A.get(k, ()))), " / ".join(sorted(B.get(k, ())))])
        write_tsv(o.out, ["差", "翻訳キー", "前の訳", "今回の訳"], out)
        print(f"{o.out}: {len(out)}件", dict(collections.Counter(x[0] for x in out)))

    if problems:
        print(f"問題: {len(problems)}件")
        for p in problems:
            print("  " + p)
        sys.exit(1)
    print("問題は見つからなかった")


if __name__ == "__main__":
    main()
