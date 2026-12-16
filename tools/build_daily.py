#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_daily.py  —  交易挑戰賽「波段場」關卡產生器

從旺來台股資料庫（wanglai.sqlite）切出一段一段的日K關卡，
每一關 = 前情 LEAD 根（一開場就看得到）＋ 回放 PLAY 根（一根一根走）。
生命線的數值直接從資料庫帶出來寫進關卡檔，前端不計算、也不出現參數。
v7.31 起關卡檔不寫真實日期和股名：兩樣都封進 "x"（tools/seal.py），結算揭曉才解開。

只用 Python 標準函式庫。

用法：
    python build_daily.py                       # 預設 300 關

選關規則（v2，每一關都跟生命線有關）：
    - 回放第 10～50 根一定有一次「跌破／站回生命線」（之前在另一側待過 20 天以上）
    - 事件之後要走出趨勢：從事件那根往上或往下走出 25% 以上，最後也要離開 12% 以上（不要區間盤）
    - 成交量：整段平均每天至少 3,000 張，一半以上的日子超過 1,500 張（不要冷門股）
    - 比例：站回後大漲 45%、跌破後崩跌 25%、假突破／假跌破等洗盤 30%
    python build_daily.py --n 400 --seed 7
    python build_daily.py --kind range           # 轉生後的「盤整盤」：碰到生命線但多空不明，存到 data/range（r0001…）
    python build_daily.py --db D:\\APP\\wanglai-db\\wanglai.sqlite
    python build_daily.py --append --n 300 --seed 20261207   # 題庫加題：保留原本的關卡，接著編號往後加，不會跟舊關卡重疊
    python build_daily.py --append --kind bear --n 40 --must 2337   # 只加空方盤（跌破生命線後往下崩），指定的股票優先
    python build_daily.py --append --kind boom --n 40 --must 2327   # 只加大爆發（站回生命線後一口氣噴出去）
"""
import argparse
import json
import os
import random
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from seal import answer as _answer, seal_ep  # noqa: E402  關卡答案封起來（v7.31）

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_DB = os.path.join(os.path.dirname(ROOT), "wanglai-db", "wanglai.sqlite")
DEFAULT_OUT = os.path.join(ROOT, "data", "daily")
RANGE_OUT = os.path.join(ROOT, "data", "range")
# 盤整盤（轉生後才會抽到）：回放期間來回穿越生命線，高低差 12%~35%，頭尾差不到 8%
R_RANGE_LO, R_RANGE_HI = 0.12, 0.35
R_END = 0.08
R_CROSS = 4               # 回放期間收盤至少穿越生命線幾次

LEAD = 120            # 開場就看得到的K棒數
PLAY = 120            # 回放的K棒數（約半年）
MIN_DATE = 20120101   # 關卡最早從哪一天取材
MIN_AVG_VOL = 3_000_000   # 視窗內平均日成交量（股）下限＝3,000 張
MIN_MED_VOL = 1_500_000   # 成交量中位數下限＝1,500 張（擋掉偶爾爆量的冷門股）
PRICE_LO, PRICE_HI = 10.0, 300.0   # 回放第一根的還原收盤價範圍
MAX_DAY_MOVE = 0.105  # 單日漲跌超過這個比例視為資料異常或無漲跌幅限制，整段不用
MIN_PLAY_RANGE = 0.25 # 回放區間高低差至少 25%，太平的不好玩
MAX_PER_STOCK = 10    # 同一檔最多出幾關
EVENT_SHARE = 0.65    # 幾成的關卡故意選在「跌破／站回生命線」附近
EVENT_MIN_RUN = 20    # 事件前至少在另一側連續待幾天才算數
CRASH_SHARE = 0.25    # 幾成的關卡是「崩跌盤」：跌破生命線後往下崩，給放空的人練手
RALLY_SHARE = 0.45    # 幾成是「站回生命線後大漲」
EV_FROM, EV_TO = 10, 50   # 事件落在回放的第幾根之間
TREND_MOVE = 0.25     # 事件之後至少往一個方向走出這麼多
TREND_END = 0.12      # 最後一根離事件那根至少這麼遠（不要區間盤）
BOOM_UP = 0.60        # 大爆發：事件之後最高漲到 60% 以上
BOOM_END = 0.40       #         而且最後還留著 40% 以上
TRIES = 10            # 每個事件隨機試幾個起點
MUST_EXTRA = 3        # --must 指定的股票，每檔可以比一般多出幾關
CRASH_END = -0.25     # 崩跌盤條件一：回放最後一根比第一根跌 25% 以上
CRASH_DD = -0.35      #           或二：回放期間從高點崩 35% 以上，而且收在第一根下面 10% 以上


def classify(ep, ev_i):
    """事件在第 ev_i 根（整段索引）。回傳 'rally'／'crash'／'shake'，或 None（區間盤不要）。"""
    c = ep["c"]
    ce = c[ev_i]
    after = c[ev_i:]
    up, dn, end = max(after) / ce - 1, min(after) / ce - 1, c[-1] / ce - 1
    if max(up, -dn) < TREND_MOVE or abs(end) < TREND_END:
        return None
    if is_crash(ep) and end < 0:
        return "crash"
    if end >= 0.15 and up >= 0.30:
        return "rally"
    return "shake"


def is_range(ep):
    """盤整盤：回放頭尾差不大，而且收盤一直在生命線上下來回。"""
    c, g = ep["c"], ep["g"]
    if abs(c[-1] / c[LEAD - 1] - 1) >= R_END:
        return False
    cross = sum(1 for i in range(LEAD + 1, len(c)) if (c[i] > g[i]) != (c[i - 1] > g[i - 1]))
    return cross >= R_CROSS


def is_crash(ep):
    c = ep["c"][LEAD - 1:]
    peak, mdd = c[0], 0.0
    for v in c:
        peak = max(peak, v)
        mdd = min(mdd, v / peak - 1)
    end = c[-1] / c[0] - 1
    return end <= CRASH_END or (mdd <= CRASH_DD and end <= -0.10)


def load_stock(con, code, cache):
    if code not in cache:
        cache[code] = con.execute(
            "SELECT d.date, d.open, d.high, d.low, d.close, d.adj_close, d.volume, l.line "
            "FROM daily d LEFT JOIN lifeline l ON l.code = d.code AND l.date = d.date "
            "WHERE d.code = ? AND d.date >= 20100101 ORDER BY d.date", (code,)).fetchall()
    return cache[code]


def cut(rows, start, rng=None):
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
    vols = sorted(r[6] for r in win)
    if vols[len(vols) // 2] < MIN_MED_VOL:
        return None
    if not (PRICE_LO <= c[LEAD] <= PRICE_HI):
        return None
    for i in range(1, len(c)):
        if abs(c[i] / c[i - 1] - 1) > MAX_DAY_MOVE:
            return None
    hi_p, lo_p = max(h[LEAD:]), min(l[LEAD:])
    span = hi_p / lo_p - 1
    if rng:
        if not (rng[0] <= span <= rng[1]):
            return None
    elif span < MIN_PLAY_RANGE:
        return None
    return {"t": t, "o": o, "h": h, "l": l, "c": c, "q": q, "g": g}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--n", type=int, default=300)
    ap.add_argument("--seed", type=int, default=20261203)
    ap.add_argument("--kind", choices=["trend", "range", "bear", "boom"], default="trend")
    ap.add_argument("--must", default="", help="優先取材的股票代號，逗號分隔")
    ap.add_argument("--append", action="store_true", help="保留原本的關卡，新關卡接在後面編號")
    a = ap.parse_args(argv)
    if a.kind == "range":
        if a.out == DEFAULT_OUT:
            a.out = RANGE_OUT
        if a.n == 300:
            a.n = 150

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
    events = [(c, d, t) for c, d, t in con.execute(
        "SELECT code, date, type FROM events WHERE date >= ? AND run_before >= ?",
        (MIN_DATE, EVENT_MIN_RUN)) if c in names]
    print("stocks %d, events %d, data to %d" % (len(stocks), len(events), max_date))

    # 每檔股票只讀一次：照代號打散，逐檔看它的生命線事件
    by_code = {}
    for code, d, typ in events:
        by_code.setdefault(code, []).append((d, typ))
    codes = sorted(by_code)
    rnd.shuffle(codes)
    must = [c for c in a.must.replace(" ", "").split(",") if c in by_code]
    codes = must + [c for c in codes if c not in must]
    must_got = dict((c, 0) for c in must)
    quota = {"crash": int(round(a.n * CRASH_SHARE)), "rally": int(round(a.n * RALLY_SHARE))}
    quota["shake"] = a.n - quota["crash"] - quota["rally"]
    if os.environ.get("FILL"):
        quota = {"crash": a.n, "rally": a.n, "shake": a.n}   # 補題：不分類型，湊滿為止
    if a.kind == "range":
        quota = {"crash": 0, "rally": 0, "shake": a.n}
    if a.kind == "bear":
        quota = {"crash": a.n, "rally": 0, "shake": 0}
    if a.kind == "boom":
        quota = {"crash": 0, "rally": a.n, "shake": 0}
    got = {"crash": 0, "rally": 0, "shake": 0}
    out, seen = [], 0
    pre = "r" if a.kind == "range" else "d"
    # --append：先讀原本的關卡，同一檔股票的同一段時間不再出，每檔總數也算進上限
    old_ids, old_at = [], {}
    if a.append:
        for fn in sorted(os.listdir(a.out)):
            if not (fn.startswith(pre) and fn.endswith(".js")):
                continue
            try:
                txt = open(os.path.join(a.out, fn), encoding="utf-8").read()
                ep0 = json.loads(txt[txt.index("(") + 1: txt.rindex(")")])
                ans0 = _answer(ep0)          # 舊格式（k、t）和封好的（x）都讀得懂
                old_at.setdefault(ans0["c"], []).append(ans0["t"][0])
                old_ids.append(fn[:-3])
            except Exception:
                pass
        print("append: %d old episodes, %d stocks" % (len(old_ids), len(old_at)), flush=True)
    for code in codes:
        if len(out) >= a.n:
            break
        seen += 1
        rows = load_stock(con, code, {})
        if code in must_got:
            # 指定的股票：停牌、缺資料的那幾天直接跳過（減資換發期間會停牌），不要整段丟掉
            rows = [r for r in rows if None not in (r[1], r[2], r[3], r[4], r[5], r[7]) and r[6] and r[4] > 0 and r[5] > 0 and r[7] > 0]
        at = {r[0]: k for k, r in enumerate(rows)}
        evs = by_code[code][:]
        rnd.shuffle(evs)
        mine = [at[d0] for d0 in old_at.get(code, []) if d0 in at]
        cap = MAX_PER_STOCK + (MUST_EXTRA if code in must_got else 0)
        for ev_date, typ in evs:
            if len(mine) >= cap or len(out) >= a.n:
                break
            if code in must_got and must_got[code] >= MUST_EXTRA:
                break
            idx = at.get(ev_date)
            if idx is None:
                continue
            for _ in range(12 if code in must_got else TRIES):
                pos = rnd.randint(EV_FROM, EV_TO)
                start = idx - LEAD - pos
                if start < 0 or start + LEAD + PLAY > len(rows) or rows[start][0] < MIN_DATE:
                    continue
                if any(abs(start - s0) < PLAY for s0 in mine):
                    break
                ep = cut(rows, start, (R_RANGE_LO, R_RANGE_HI) if a.kind == "range" else None)
                if not ep:
                    break   # 這段量太小或資料不乾淨，換下一個事件
                if a.kind == "range":
                    if not is_range(ep):
                        continue
                    got["shake"] += 1
                    mine.append(start)
                    out.append((code, ep))
                    break
                kind = classify(ep, LEAD + pos)
                if kind == "crash" and typ != "break":
                    kind = "shake"
                if kind == "rally" and typ != "reclaim":
                    kind = "shake"
                if a.kind == "boom" and kind == "rally":
                    ce = ep["c"][LEAD + pos]
                    after = ep["c"][LEAD + pos:]
                    if max(after) / ce - 1 < BOOM_UP or after[-1] / ce - 1 < BOOM_END:
                        kind = None
                if kind is None or got[kind] >= quota[kind]:
                    continue
                got[kind] += 1
                if code in must_got:
                    must_got[code] += 1
                mine.append(start)
                out.append((code, ep))
                break
    crashes = got["crash"]
    if must:
        print("must: " + ", ".join("%s x%d" % (c, n) for c, n in must_got.items()), flush=True)
    print("picked: rally %d, crash %d, shake %d (looked at %d of %d stocks)"
          % (got["rally"], got["crash"], got["shake"], seen, len(codes)), flush=True)

    rnd.shuffle(out)
    if not a.append:
        # 清掉舊關卡再寫新的（只動 d*.js 和 index.js）
        for fn in os.listdir(a.out):
            if fn.endswith(".js") and (fn.startswith(pre) or fn == "index.js"):
                try:
                    os.remove(os.path.join(a.out, fn))
                except OSError:
                    pass
    first = 1 + max([int(x[1:]) for x in old_ids] or [0])
    ids = list(old_ids)
    for i, (code, ep) in enumerate(out, first):
        eid = pre + "%04d" % i
        ep = seal_ep(dict({"v": 1, "m": "d", "id": eid, "lead": LEAD}, **ep), code, names[code])   # 日期、股名封進 x
        with open(os.path.join(a.out, eid + ".js"), "w", encoding="utf-8", newline="\n") as f:
            f.write("__EP(" + json.dumps(ep, ensure_ascii=False, separators=(",", ":")) + ");\n")
        ids.append(eid)
    with open(os.path.join(a.out, "index.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write('__IDX("' + pre + '",' + json.dumps(ids, separators=(",", ":")) + ");\n")
    print("wrote %d episodes (%d stocks, %d crash) -> %s" % (len(ids), len(set(c for c, _ in out)), crashes, a.out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
