#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_daily.py  —  台股倖存者「波段場」關卡產生器（v3，2026-12-25）

每一關 = 前情 lead 根（一開場就看得到）＋ 回放 play 根（一根一根走）。
生命線的數值直接從資料庫帶出來寫進關卡檔，前端不計算、也不出現參數。
關卡檔不寫真實日期和股名：兩樣都封進 "x"（tools/seal.py），結算揭曉才解開。

v3 改了什麼：以前規定「回放第 10～50 根一定要穿過生命線」，開局在線上就一定會跌到線、在線下就一定會漲上去。
現在起點只看開局以前的條件挑，再用 tools/balance.py 配成漲跌各半、有碰線也有沒碰線的一批。
所以每次產生都是「一整批」平衡好的；不要再另外加一批只有大漲或只有崩跌的，會破壞平衡
（崩跌、大漲本來就都在裡面）。產生完一定要跑 python tools/balance.py 看比例。

候選題的條件：
  - 開局收盤離生命線 20% 以內（題目還是以生命線附近為主）
  - 整段平均每天 3,000 張以上、一半以上的日子超過 1,500 張（不要冷門股），股價 10～300
  - 單日漲跌 10.5% 以內（資料異常、沒有漲跌幅限制的不用）
  - 波段：回放高低差 25% 以上，離開局價最遠至少 15%（不要悶盤）
  - 盤整盤（--kind range，轉生後會抽到）：高低差 12～35%，頭尾差不到 8%

用法（需要 numpy）：
    python tools/build_daily.py --db D:\\APP\\wanglai-db\\wanglai.sqlite --n 1500 --first 4001
    python tools/build_daily.py --from-levels --n 800 --first 2001      # 沒有資料庫：拿現有關卡檔裡的 K 棒重切
    （舊版關卡檔 2026-12-26 收到私有專案 tools/levels/old_levels.txt.gz，加 --extra <那個檔> 一起用，股票會多三百多檔）
    python tools/build_daily.py --from-levels --kind range --n 150 --first 1001
    波段寫進 index_rb.js（一轉之後才抽得到的題庫，旺來 2026-12-25 定的），盤整盤寫進 data/range/index.js；index.js（還沒轉的人）不動。
    加 --keep 會把清單裡原本的關卡留著（預設換成這一批）。舊的關卡檔一律不刪：
    同題賽、對決、別人正在看的盤還會用編號去讀。
"""
import argparse
import gzip
import json
import os
import sqlite3
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import balance  # noqa: E402
from seal import answer, seal_ep  # noqa: E402

ROOT = os.path.dirname(HERE)
DEFAULT_DB = os.path.join(os.path.dirname(ROOT), "wanglai-db", "wanglai.sqlite")
MIN_DATE = 20120101
MAX_DIST = .20
MIN_AVG_VOL, MIN_MED_VOL = 3000, 1500      # 張
PRICE_LO, PRICE_HI = 10.0, 300.0
MAX_DAY_MOVE = .105
KEYS = "ohlcqg"


def from_db(path):
    """每檔股票一段一段連續、資料完整的日K：yield (代號, 股名, [日期], 陣列 n×6)。"""
    con = sqlite3.connect("file:%s?mode=ro" % path.replace("\\", "/"), uri=True)
    for code, name in con.execute("SELECT code, name FROM stocks WHERE active = 1").fetchall():
        if not (len(code) == 4 and code.isdigit()):
            continue
        t, rows = [], []
        for d, o, h, l, c, adj, v, g in con.execute(
                "SELECT d.date, d.open, d.high, d.low, d.close, d.adj_close, d.volume, l.line FROM daily d "
                "LEFT JOIN lifeline l ON l.code = d.code AND l.date = d.date "
                "WHERE d.code = ? AND d.date >= ? ORDER BY d.date", (code, MIN_DATE)):
            if None in (o, h, l, c, adj, g) or not v or c <= 0 or adj <= 0 or g <= 0:
                if t:
                    yield code, name, t, np.array(rows, float)
                t, rows = [], []
                continue
            f = adj / c
            a, b, e = o * f, h * f, l * f
            t.append(d)
            rows.append([round(a, 2), round(max(a, b, adj), 2), round(min(a, e, adj), 2), round(adj, 2),
                         int(round(v / 1000)), round(g, 2)])
        if t:
            yield code, name, t, np.array(rows, float)


def from_levels(extra=""):
    """把 data/daily、data/range 的關卡檔（加上 --extra 那包舊版的）裡的 K 棒接起來。限定題（w 開頭）是旺來指定的，不拿來切。"""
    texts = []
    for sub in ("daily", "range"):
        d = os.path.join(ROOT, "data", sub)
        for fn in sorted(os.listdir(d)):
            if fn[0] in "dr" and fn.endswith(".js"):
                texts.append(open(os.path.join(d, fn), encoding="utf-8").read())
    if extra:
        with gzip.open(extra, "rt", encoding="utf-8") as f:
            texts += [ln.split("\t", 1)[1] for ln in f if ln.startswith(("data/daily/d", "data/range/r"))]
    bars, names, done, skipped = {}, {}, set(), 0
    for s in texts:
        ep = json.loads(s[s.index("(") + 1:s.rindex(")")])
        if "g" not in ep or None in ep["g"]:
            continue
        a = answer(ep)
        sig = (a["c"], a["t"][0], len(a["t"]), ep["c"][0], ep["c"][-1])
        if sig in done:
            continue
        done.add(sig)
        d = bars.setdefault(a["c"], {})
        new = {t: [ep[x][i] for x in KEYS] for i, t in enumerate(a["t"])}
        if any(t in d and abs(d[t][3] / v[3] - 1) > .002 for t, v in new.items()):
            skipped += 1        # 還原價的基準不一樣，接起來會有假跳空
            continue
        names[a["c"]] = a["n"]
        for t, v in new.items():
            d.setdefault(t, v)
    print("levels %d, skipped %d, stocks %d" % (len(done), skipped, len(bars)), flush=True)
    cal = {t: i for i, t in enumerate(sorted({t for d in bars.values() for t in d}))}
    for code, d in sorted(bars.items()):
        run = []
        for t in sorted(d):
            if run and cal[t] - cal[run[-1]] > 1:
                yield code, names[code], run, np.array([d[x] for x in run], float)
                run = []
            run.append(t)
        yield code, names[code], run, np.array([d[x] for x in run], float)


def candidates(src, lead, play, kind, per, rnd):
    meta, F, Y = [], [], []
    for code, name, t, A in src:
        n = len(t) - lead - play + 1
        if n <= 0:
            continue
        st = np.arange(n) if n <= per else np.sort(rnd.choice(n, per, replace=False))
        V = {k: np.lib.stride_tricks.sliding_window_view(A[:, i], lead + play)[st] for i, k in enumerate(KEYS)}
        c, s = V["c"], lead - 1
        span = V["h"][:, lead:].max(1) / V["l"][:, lead:].min(1) - 1
        ok = ((np.abs(c[:, 1:] / c[:, :-1] - 1).max(1) <= MAX_DAY_MOVE)
              & (V["q"].mean(1) >= MIN_AVG_VOL) & (np.median(V["q"], 1) >= MIN_MED_VOL)
              & (c[:, s] >= PRICE_LO) & (c[:, s] <= PRICE_HI) & (np.abs(c[:, s] / V["g"][:, s] - 1) <= MAX_DIST))
        if kind == "range":
            ok &= (span >= .12) & (span <= .35) & (np.abs(c[:, -1] / c[:, s] - 1) < .08)
        else:
            ok &= (span >= .25) & (np.maximum(c[:, lead:].max(1) / c[:, s] - 1, 1 - c[:, lead:].min(1) / c[:, s]) >= .15)
        if not ok.any():
            continue
        f, y = balance.table({k: v[ok] for k, v in V.items()}, lead, play)
        F.append(f); Y.append(y)
        meta += [(code, name, t, A, int(i)) for i in st[ok]]
    return meta, np.concatenate(F), np.concatenate(Y)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--from-levels", action="store_true")
    ap.add_argument("--extra", default="", help="舊版關卡檔那一包（私有專案 tools/levels/old_levels.txt.gz）")
    ap.add_argument("--kind", choices=["trend", "range"], default="trend")
    ap.add_argument("--out", default="")
    ap.add_argument("--n", type=int, default=800)
    ap.add_argument("--first", type=int, required=True, help="第一關的編號（不能跟舊的重複）")
    ap.add_argument("--lead", type=int, default=0, help="前情幾根：有資料庫 120、--from-levels 80")
    ap.add_argument("--play", type=int, default=120)
    ap.add_argument("--seed", type=int, default=20261225)
    ap.add_argument("--secs", type=float, default=45)
    ap.add_argument("--keep", action="store_true")
    a = ap.parse_args(argv)
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:       # noqa: BLE001
        pass
    lead = a.lead or (80 if a.from_levels else 120)
    if lead < 61:
        ap.error("--lead 至少 61")
    if not a.from_levels and not os.path.exists(a.db):
        print("DB not found: %s" % a.db)
        return 2
    pre = "r" if a.kind == "range" else "d"
    out = a.out or os.path.join(ROOT, "data", "range" if a.kind == "range" else "daily")
    os.makedirs(out, exist_ok=True)
    rnd = np.random.default_rng(a.seed)
    meta, F, Y = candidates(from_levels(a.extra) if a.from_levels else from_db(a.db), lead, a.play, a.kind,
                            10 ** 9 if a.from_levels else 200, rnd)
    cal = {t: i for i, t in enumerate(sorted({x for m in {id(m[2]): m[2] for m in meta}.values() for x in m}))}
    sel = balance.pick([m[0] for m in meta], [cal[m[2][m[4]]] for m in meta], F, Y, a.n, seed=a.seed, secs=a.secs, gap=a.play)
    print("candidates %d, picked %d" % (len(meta), len(sel)), flush=True)
    sel = [int(x) for x in rnd.permutation(sel)]
    new = ["%s%04d" % (pre, a.first + i) for i in range(len(sel))]
    clash = [i for i in new if os.path.exists(os.path.join(out, i + ".js"))]
    if clash:
        print("編號已經有檔案了：%s…，換一個 --first" % clash[0])
        return 1
    for eid, j in zip(new, sel):
        code, name, t, A, st = meta[j]
        w = A[st:st + lead + a.play]
        ep = {"v": 1, "m": "d", "id": eid, "lead": lead, "t": [int(x) for x in t[st:st + lead + a.play]]}
        for i, k in enumerate(KEYS):
            ep[k] = [int(x) for x in w[:, i]] if k == "q" else [round(float(x), 2) for x in w[:, i]]
        with open(os.path.join(out, eid + ".js"), "w", encoding="utf-8", newline="\n") as f:
            f.write("__EP(" + json.dumps(seal_ep(ep, code, name), ensure_ascii=False, separators=(",", ":")) + ");\n")
    idx, old = os.path.join(out, "index.js" if a.kind == "range" else "index_rb.js"), []
    if a.keep and os.path.exists(idx):
        s = open(idx, encoding="utf-8").read()
        old = json.loads(s[s.index("["):s.rindex("]") + 1])
    with open(idx, "w", encoding="utf-8", newline="\n") as f:
        f.write('__IDX("' + ("r" if a.kind == "range" else "n") + '",' + json.dumps(old + new, separators=(",", ":")) + ");\n")
    balance.report(F[sel], Y[sel], "%s ~ %s" % (new[0], new[-1]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
