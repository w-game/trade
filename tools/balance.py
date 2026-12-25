#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
balance.py  —  選題的平衡（2026-12-25）

以前的出題規則規定「回放第 10～50 根一定要穿過生命線」，結果看到開局在線上就知道會跌下來、
在線下就知道會漲上去。這裡改成：
  1. 候選題只看開局以前的條件（離生命線不遠、有量），不要求後面一定碰線。
  2. 從候選題裡挑一整批，讓線上、線下兩邊各自都是：
       開局 10／20／40 根漲跌各半、收尾漲跌各半、先大漲或先大跌各半、
       20 根內碰到線約 3 成、50 根內約 5 成、大約 2 成整關都不碰線，
       「開局就賭它往線走」平均不賺不賠。
  3. 開局看得到的線索（離線多遠、在這一側待多久、最近漲跌、均線、量…共 11 項）
     不管落在哪一段，上面那些比例也都要一樣，不能換一條規則又猜得到。

    python tools/balance.py                    # 量 data/daily/index.js（還沒轉的人抽的舊題庫）
    python tools/balance.py --rb               # 量 data/daily/index_rb.js（一轉之後的題庫）
    python tools/balance.py data/range         # 量別的資料夾
    python tools/balance.py --ids d0001-d0955  # 只量某一段編號

需要 numpy。
"""
import json
import math
import os
import random
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from seal import read_ep  # noqa: E402

NEVER = 999
OUT = ["up10", "up20", "up40", "end_up", "touch20", "touch50", "up_first", "never"]
TARGET = np.array([.5, .5, .5, .5, .28, .5, .5, .2])
FEAT = ["離線多遠", "在這側幾天", "近5根", "近20根", "近60根", "生命線斜率", "離20線", "離60線", "離前高", "離前低", "量"]


def table(A, lead, play):
    """A = {"o","h","l","c","q","g"}，一列一個視窗（lead + play 根）。回傳 (F 開局看得到的, Y 後來發生的)。"""
    h, l, c, q, g = A["h"], A["l"], A["c"], A["q"], A["g"]
    s = lead - 1
    cs, gs = c[:, s], g[:, s]
    ds = cs / gs - 1
    ab, up = c >= g, ds >= 0
    df = ab[:, s + 1:s + 1 + play] != up[:, None]
    tt = np.where(df.any(1), df.argmax(1) + 1, NEVER)
    bk = ab[:, :lead][:, ::-1] != up[:, None]
    stay = np.where(bk.any(1), bk.argmax(1), lead)
    r = lambda k: c[:, s + k] / cs - 1
    ma = lambda k: c[:, s - k + 1:s + 1].mean(1)
    f = np.stack([ds, stay, -r(-5), -r(-20), -r(-60), gs / g[:, s - 20] - 1, cs / ma(20) - 1, cs / ma(60) - 1,
                  h[:, :lead].max(1) / cs - 1, l[:, :lead].min(1) / cs - 1,
                  q[:, s - 4:s + 1].mean(1) / np.maximum(q[:, :lead].mean(1), 1e-9)], 1)
    fc = c[:, s + 1:s + 1 + play]
    # 開局往生命線的方向下單、收盤穿過線就出場（沒穿過就抱到最後）的報酬
    x = np.where(tt == NEVER, play, tt)
    bet = (c[np.arange(len(c)), s + x] / cs - 1) * np.where(up, -1, 1)
    return f, np.stack([tt, r(10), r(20), r(40), r(play), fc.max(1) / cs - 1, fc.min(1) / cs - 1, bet], 1)


def outcomes(Y):
    tt, r10, r20, r40, end, mu, md = Y.T[:7]
    return np.stack([r10 > 0, r20 > 0, r40 > 0, end > 0, tt <= 20, tt <= 50, mu > -md, tt == NEVER], 1).astype(float)


def pick(key, pos, F, Y, n, seed=1, secs=45, gap=120, cap=10, above=.55):
    """key = 股票、pos = 起點（第幾個交易日）。回傳挑到的列號。模擬退火，一次換一題。"""
    rng = random.Random(seed)
    m = len(key)
    up = (F[:, 0] >= 0).astype(int)
    O = outcomes(Y)
    D = (O - TARGET) / np.sqrt(TARGET * (1 - TARGET))
    big = max(.05, float(np.std(np.log1p(Y[:, 4]))))       # 平均漲跌幅、「賭它往線走」的平均報酬也要接近 0
    D = np.concatenate([D, np.clip(np.log1p(Y[:, 4]) / big, -2.5, 2.5)[:, None], np.clip(Y[:, 7] / big, -2.5, 2.5)[:, None]], 1)
    nf = F.shape[1]
    B = np.zeros((m, nf * 3 + 1))
    B[:, -1] = 1
    for j in range(nf):
        for s in (0, 1):
            w = np.flatnonzero(up == s)
            if len(w):
                a, b = np.quantile(F[w, j], [1 / 3, 2 / 3])
                B[w, j * 3 + (F[w, j] > a).astype(int) + (F[w, j] > b)] = 1
    W = np.ones(nf * 3 + 1)
    W[-1] = 12
    T, C = np.zeros((2, nf * 3 + 1, D.shape[1])), np.zeros((2, nf * 3 + 1))
    ch, cnt = {}, [0, 0]

    def energy():
        e = sum(float(((T[s] ** 2).sum(1) / np.maximum(C[s], 8) * W).sum()) for s in (0, 1))
        return e + 2.5 * max(0, n - cnt[0] - cnt[1]) + .02 * (cnt[1] - above * (cnt[0] + cnt[1])) ** 2

    e0, t0, fr, it = energy(), time.time(), 0.0, 0
    while fr < 1:
        it += 1
        if it % 64 == 0:
            fr = (time.time() - t0) / secs
        i = rng.randrange(m)
        L = ch.setdefault(key[i], [])
        if i in L:
            if rng.random() > .3:
                continue
            rem, add = [i], False
        else:
            rem, add = [j for j in L if abs(pos[j] - pos[i]) < gap], True
            if len(L) - len(rem) >= cap or cnt[0] + cnt[1] - len(rem) + 1 > n:
                continue
        old, oc = [(T[s].copy(), C[s].copy()) for s in (0, 1)], cnt[:]
        for j in rem:
            T[up[j]] -= np.outer(B[j], D[j]); C[up[j]] -= B[j]; cnt[up[j]] -= 1
        if add:
            T[up[i]] += np.outer(B[i], D[i]); C[up[i]] += B[i]; cnt[up[i]] += 1
        e1 = energy()
        if e1 <= e0 or rng.random() < math.exp((e0 - e1) / (6 * (1 - fr) ** 2 + .02)):
            e0 = e1
            for j in rem:
                L.remove(j)
            if add:
                L.append(i)
        else:
            for s in (0, 1):
                T[s], C[s] = old[s]
            cnt[:] = oc
    return sorted(j for L in ch.values() for j in L)


def report(F, Y, title=""):
    O, up = outcomes(Y), F[:, 0] >= 0
    tt, end = Y[:, 0], Y[:, 4]
    print("%s  %d 題" % (title, len(F)))
    for side, m in (("開局在線上", up), ("開局在線下", ~up)):
        if not m.any():
            continue
        p = O[m].mean(0) * 100
        print("  %s %4d 題｜20根後上漲 %.0f%%｜收尾上漲 %.0f%%｜20根內碰線 %.0f%%、50根內 %.0f%%、整關都沒碰 %.0f%%"
              "｜開局就賭它往線走、碰線出場：贏 %.0f%%、平均 %+.1f%%｜大漲(>30%%) %.0f%%、大跌(<-25%%) %.0f%%"
              % (side, m.sum(), p[1], p[3], p[4], p[5], p[7],
                 100 * (Y[m, 7] > 0).mean(), 100 * Y[m, 7].mean(),
                 100 * (end[m] > .3).mean(), 100 * (end[m] < -.25).mean()))


def load_dir(d, ids=None, index="index.js"):
    if ids is None:
        s = open(os.path.join(d, index), encoding="utf-8").read()
        ids = json.loads(s[s.index("["):s.rindex("]") + 1])
    return [read_ep(os.path.join(d, i + ".js")) for i in ids]


def measure(eps, title=""):
    fs, ys = [], []
    for e in eps:
        s, play = e["lead"], len(e["c"]) - e["lead"]
        if None in e["g"][:] or s < 61 or play < 41:
            continue
        f, y = table({k: np.array([e[k]], float) for k in "ohlcqg"}, s, play)
        fs.append(f); ys.append(y)
    report(np.concatenate(fs), np.concatenate(ys), title)


def main(a):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:       # noqa: BLE001
        pass
    ids, index = None, "index.js"
    if "--rb" in a:
        a.remove("--rb"); index = "index_rb.js"
    if "--ids" in a:
        k = a.index("--ids"); lo, hi = a[k + 1].split("-"); del a[k:k + 2]
        ids = ["%s%04d" % (lo[0], i) for i in range(int(lo[1:]), int(hi[1:]) + 1)]
    d = a[0] if a else os.path.join(os.path.dirname(HERE), "data", "daily")
    if ids:
        ids = [i for i in ids if os.path.exists(os.path.join(d, i + ".js"))]
    measure(load_dir(d, ids, index), os.path.join(d, index))


if __name__ == "__main__":
    main(sys.argv[1:])
