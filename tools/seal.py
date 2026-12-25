#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
seal.py  —  把關卡檔的「答案」封起來（v7.31）

關卡檔放在公開的網站上，任何人都能打開。以前檔案裡直接寫著真實日期（"t":[20220503,...]）
和只倒過來 base64 的股名，有心人一看就能去查後面怎麼走。

封起來之後：
  - 檔案裡沒有日期、沒有股名，只剩 K 棒（第幾根就是第幾天）
  - 股名、代號、日期打包成一串亂碼放在 "x"，網頁要到結算揭曉那一刻才解開
  - 亂碼的解法寫在網頁程式裡（seal / unseal 兩邊要一致），這是「藏起來」不是「加密保險箱」：
    會讀程式的人還是解得開，但打開檔案已經看不出是哪一檔、哪一天

只用 Python 標準函式庫。

用法：
    python tools/seal.py                 # 把 data/daily、data/range、data/intra 裡還沒封的關卡全部封起來
    python tools/seal.py --check         # 只檢查，不改檔：列出還有幾關沒封、抽幾關試解
    python tools/seal.py --peek d0001    # 自己看答案（管理用）
"""
import argparse
import base64
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DIRS = [os.path.join(ROOT, "data", d) for d in ("daily", "range", "intra")]

PEPPER = "wl-pineapple-7.31"   # 網頁 index.html 的 SEAL_PEPPER 要一樣
MASK = 0xFFFFFFFF


def _fnv(s):
    h = 0x811C9DC5
    for b in s.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & MASK
    return h


def _stream(seed, n):
    a = seed & MASK
    out = bytearray(n)
    for i in range(n):
        a = (a + 0x6D2B79F5) & MASK
        t = a
        t = ((t ^ (t >> 15)) * (t | 1)) & MASK
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & MASK)) & MASK
        out[i] = ((t ^ (t >> 14)) & MASK) & 0xFF
    return out


def _seed(eid, lead):
    return _fnv("%s|%s|%d" % (PEPPER, eid, int(lead)))


def seal_answer(eid, lead, code, name, t):
    raw = json.dumps({"c": code, "n": name, "t": t}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ks = _stream(_seed(eid, lead), len(raw))
    return base64.b64encode(bytes(x ^ k for x, k in zip(raw, ks))).decode("ascii")


def open_answer(eid, lead, x):
    data = base64.b64decode(x)
    ks = _stream(_seed(eid, lead), len(data))
    return json.loads(bytes(a ^ k for a, k in zip(data, ks)).decode("utf-8"))


def _unmask_v1(k):
    return json.loads(base64.b64decode(k[::-1]).decode("utf-8"))


def seal_ep(ep, code=None, name=None):
    """v1 關卡（有 t、k）或剛切好的關卡（給 code、name）→ v2 封好的關卡。已經封好的原樣回傳。"""
    if ep.get("v") == 2 and "x" in ep:
        return ep
    if code is None:
        who = _unmask_v1(ep["k"])
        code, name = who["c"], who["n"]
    out = {"v": 2, "m": ep["m"], "id": ep["id"], "lead": ep["lead"],
           "x": seal_answer(ep["id"], ep["lead"], code, name, ep["t"])}
    for key, val in ep.items():
        if key in ("v", "m", "id", "lead", "k", "t", "x"):
            continue
        out[key] = val
    return out


def answer(ep):
    """任何版本的關卡 → {"c": 代號, "n": 股名, "t": [日期...]}"""
    if "x" in ep:
        return open_answer(ep["id"], ep["lead"], ep["x"])
    who = _unmask_v1(ep["k"])
    return {"c": who["c"], "n": who["n"], "t": ep["t"]}


def read_ep(path):
    txt = open(path, encoding="utf-8").read()
    return json.loads(txt[txt.index("(") + 1: txt.rindex(")")])


def write_ep(path, ep):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write("__EP(" + json.dumps(ep, ensure_ascii=False, separators=(",", ":")) + ");\n")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--peek", default="")
    a = ap.parse_args(argv)
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:       # noqa: BLE001
        pass
    if a.peek:
        for d in DIRS:
            p = os.path.join(d, a.peek + ".js")
            if os.path.exists(p):
                ans = answer(read_ep(p))
                print("%s %s  %s ~ %s" % (ans["c"], ans["n"], ans["t"][0], ans["t"][-1]))
                return 0
        print("not found: " + a.peek)
        return 1
    sealed = done = bad = 0
    for d in DIRS:
        if not os.path.isdir(d):
            continue
        for fn in sorted(os.listdir(d)):
            if not fn.endswith(".js") or fn.startswith("index"):   # 索引檔（index.js、index_rb.js）不是關卡
                continue
            p = os.path.join(d, fn)
            try:
                ep = read_ep(p)
            except Exception as e:      # noqa: BLE001
                bad += 1
                print("bad %s: %s" % (fn, e))
                continue
            if ep.get("v") == 2 and "x" in ep:
                done += 1
                continue
            if a.check:
                sealed += 1
                continue
            before = answer(ep)
            new = seal_ep(ep)
            if answer(new) != before:       # 封完再解一次，一定要一模一樣才寫回去
                bad += 1
                print("mismatch %s" % fn)
                continue
            write_ep(p, new)
            sealed += 1
    print("%s %d, already sealed %d, bad %d" % ("unsealed" if a.check else "sealed", sealed, done, bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
