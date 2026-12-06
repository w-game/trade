#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_daily.py  —  交易挑戰賽「波段場」關卡產生器

從旺來台股資料庫（wanglai.sqlite）切出一段一段的日K關卡，
每一關 = 前情 LEAD 根（一開場就看得到）＋ 回放 PLAY 根（一根一根走）。
生命線的數值直接從資料庫帶出來寫進關卡檔，前端不計算、也不出現參數。

只用 Python 標準函式庫。

用法：
    python build_daily.py                       # 預設 300 關（其中 25% 是崩跌盤）
    python build_daily.py --n 400 --seed 7
    python build_daily.py --db D:\\APP\\wanglai-db\\wanglai.sqlite
"""
import argparse
import base64
import json
import os
import random
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_DB = os.path.join(os.path.dirname(ROOT), "wanglai-db", "wanglai.sqlite")
DEFAULT_OUT = os.path.join(ROOT, "data", "daily")

LEAD = 120            # 開場就看得到的K棒數
PLAY = 120            # 回放的K棒數（約半年）
MIN_DATE = 20120101   # 關卡最早從哪一天取材
MIN_AVG_VOL = 1_000_000   # 視窗內平均日成交量（股）下限＝1,000 張
PRICE_LO, PRICE_HI = 10.0, 300.0   # 回放第一根的還原收盤價範圍
MAX_DAY_MOVE = 0.105  # 單日漲跌超過這個比例視為資料異常或無漲跌幅限制，整段不用
MIN_PLAY_RANGE = 0.25 # 回放區間高低差至少 25%，太平的不好玩
MAX_PER_STOCK = 3     # 同一檔最多出幾關
EVENT_SHARE = 0.65    # 幾成的關卡故意選在「跌破／站回生命線」附近
EVENT_MIN_RUN = 20    # 事件前至少在另一側連續待幾天才算數
CRASH_SHARE = 0.25    # 幾成的關卡是「崩跌盤」：回放期間往下崩，給放空的人練手
CRASH_END = -0.25     # 崩跌盤條件一：回放最後一根比第一根跌 25% 以上
CRASH_DD = -0.35      #           或二：回放期間從高點崩 35% 以上，而且收在第一根下面 10% 以上


def is_crash(ep):
    c = ep["c"][LEAD - 1:]
    peak, mdd = c[0], 0.0
    for v in c:
        peak = max(peak, v)
        mdd = min(mdd, v / peak - 1)
    end = c[-1] / c[0] - 1
    return end <= CRASH_END or (mdd <= CRASH_DD and end <= -0.10)


def mask(code, name):
    """股名代號做個簡單遮罩（倒序 base64），避免玩家打開檔案一眼看到答案。"""
    raw = json.dumps({"c": code, "n": name}, ensure_ascii=False).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")[::-1]


def load_stock(con, code, cache):
    if code not in cache:
        cache[code] = con.execute(
            "SELECT d.date, d.open, d.high, d.low, d.close, d.adj_close, d.volume, l.line "
            "FROM daily d LEFT JOIN lifeline l ON l.code = d.code AND l.date = d.date "
            "WHERE d.code = ? AND d.date >= 20100101 ORDER BY d.date", (code,)).fetchall()
    return cache[code]


def cut(rows, start):
    """rows[start : start+LEAD+PLAY] 轉成關卡；不合格回傳 None。"""
    win = rows[start:start + LEAD + PLAY]
    if len(win) < LEAD + PLAY:
        return None
    t, o, h, l, c, q, g = [], [], [], [], [], [], []
    vsum = 0
    for (d, op, hi, lo, cl, adj, vol, line) in win:
        if None in (op, hi, lo, cl, adj, line) or not vol or cl <= 0 or adj <= 0 or line <= 0:
            return None
        f = adj / cl
        a, b, e, z = op * f, hi * f, lo * f, adj
        b = max(b, a, z)
        e = min(e, a, z)
        t.append(d)
        o.append(round(a, 2)); h.append(round(b, 2)); l.append(round(e, 2)); c.append(round(z, 2))
        q.append(int(round(vol / 1000)))
        g.append(round(line, 2))
        vsum += vol
    if vsum / len(win) < MIN_AVG_VOL:
        return None
    if not (PRICE_LO <= c[LEAD] <= PRICE_HI):
        return None
    for i in range(1, len(c)):
        if abs(c[i] / c[i - 1] - 1) > MAX_DAY_MOVE:
            return None
    hi_p, lo_p = max(h[LEAD:]), min(l[LEAD:])
    if hi_p / lo_p - 1 < MIN_PLAY_RANGE:
        return None
    return {"t": t, "o": o, "h": h, "l": l, "c": c, "q": q, "g": g}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--n", type=int, default=300)
    ap.add_argument("--seed", type=int, default=20261203)
    a = ap.parse_args(argv)

    if not os.path.exists(a.db):
        print("DB not found: %s" % a.db)
        return 2
    os.makedirs(a.out, exist_ok=True)
    rnd = random.Random(a.seed)
    con = sqlite3.connect("file:%s?mode=ro" % a.db.replace("\\", "/"), uri=True)

    stocks = [(c, n) for c, n in con.execute(
        "SELECT code, name FROM stocks WHERE active = 1") if len(c) == 4 and c.isdigit()]
    names = dict(stocks)
    max_date = con.execute("SELECT max(date) FROM daily").fetchone()[0]
    events = [(c, d) for c, d in con.execute(
        "SELECT code, date FROM events WHERE date >= ? AND run_before >= ?",
        (MIN_DATE, EVENT_MIN_RUN)) if c in names]
    print("stocks %d, events %d, data to %d" % (len(stocks), len(events), max_date))

    cache, used, out = {}, {}, []
    tries, crashes, need_crash = 0, 0, int(round(a.n * CRASH_SHARE))
    while len(out) < a.n and tries < a.n * 800:
        tries += 1
        want_crash = crashes < need_crash and (len(out) - crashes >= a.n - need_crash or rnd.random() < CRASH_SHARE * 1.5)
        if want_crash:
            code = rnd.choice(stocks)[0]
            rows = load_stock(con, code, cache)
            if len(rows) < LEAD + PLAY + 10:
                continue
            start = rnd.randint(0, len(rows) - LEAD - PLAY)
        elif rnd.random() < EVENT_SHARE and events:
            code, ev_date = rnd.choice(events)
            rows = load_stock(con, code, cache)
            idx = next((i for i, r in enumerate(rows) if r[0] == ev_date), -1)
            if idx < 0:
                continue
            start = idx - LEAD - rnd.randint(5, 45)
        else:
            code = rnd.choice(stocks)[0]
            rows = load_stock(con, code, cache)
            if len(rows) < LEAD + PLAY + 10:
                continue
            start = rnd.randint(0, len(rows) - LEAD - PLAY)
        if start < 0 or start + LEAD + PLAY > len(rows) or rows[start][0] < MIN_DATE:
            continue
        mine = used.setdefault(code, [])
        if len(mine) >= MAX_PER_STOCK or any(abs(start - s) < PLAY for s in mine):
            continue
        ep = cut(rows, start)
        if not ep:
            continue
        crash = is_crash(ep)
        if want_crash and not crash:
            continue
        if not want_crash and crash and crashes >= need_crash:
            continue
        crashes += crash
        mine.append(start)
        out.append((code, ep))
        if len(cache) > 300:
            cache.clear()

    rnd.shuffle(out)
    # 清掉舊關卡再寫新的（只動 d*.js 和 index.js）
    for fn in os.listdir(a.out):
        if fn.endswith(".js") and (fn.startswith("d") or fn == "index.js"):
            try:
                os.remove(os.path.join(a.out, fn))
            except OSError:
                pass
    ids = []
    for i, (code, ep) in enumerate(out, 1):
        eid = "d%04d" % i
        ep = dict({"v": 1, "m": "d", "id": eid, "lead": LEAD, "k": mask(code, names[code])}, **ep)
        with open(os.path.join(a.out, eid + ".js"), "w", encoding="utf-8", newline="\n") as f:
            f.write("__EP(" + json.dumps(ep, ensure_ascii=False, separators=(",", ":")) + ");\n")
        ids.append(eid)
    with open(os.path.join(a.out, "index.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write('__IDX("d",' + json.dumps(ids, separators=(",", ":")) + ");\n")
    print("wrote %d episodes (%d stocks, %d crash) -> %s" % (len(ids), len(set(c for c, _ in out)), crashes, a.out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
