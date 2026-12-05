#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_intraday.py  —  交易挑戰賽「當沖場」關卡產生器（5分K）

從 Yahoo 抓最近 60 天的 5 分 K（Yahoo 只給這麼多），切成一關一關存進 data/intra/。
每一關 = 前情 2 個交易日 ＋ 回放 3 個交易日。
舊關卡不會被洗掉：每跑一次就把新的日期補進去，關卡庫會越養越大，
不再像舊版只能玩最近 60 天。

只用 Python 標準函式庫，不需要 pip install。

用法：
    python build_intraday.py
    python build_intraday.py --keep 2000        # 關卡庫最多留幾關（預設 1500，超過刪最舊）
股票清單：預設用下面的 HOT_STOCKS；同資料夾放一個 hot_stocks.txt
（每行「6462.TWO 神盾」）就改用那份。
"""
import argparse
import base64
import datetime as dt
import hashlib
import json
import os
import random
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_OUT = os.path.join(ROOT, "data", "intra")

HOT_STOCKS = {
    "6462.TWO": "神盾", "8054.TWO": "安國", "6684.TWO": "安格", "3529.TWO": "力旺",
    "6531.TW": "愛普", "6643.TW": "M31", "3661.TW": "世芯-KY",
    "4979.TW": "華星光", "3363.TW": "上詮", "3450.TW": "聯鈞", "4908.TWO": "前鼎",
    "3163.TWO": "波若威", "4977.TW": "眾達-KY",
    "1519.TW": "華城", "1514.TW": "亞力", "1513.TW": "中興電", "1609.TW": "大亞",
    "6806.TW": "森崴能源", "9958.TW": "世紀鋼",
    "6472.TWO": "保瑞", "4763.TWO": "材料-KY", "1795.TWO": "美時", "4114.TWO": "健喬",
    "3017.TW": "奇鋐", "3324.TWO": "雙鴻", "8996.TWO": "高力", "3653.TW": "健策",
    "3032.TW": "偉訓", "8210.TW": "勤誠",
    "3583.TW": "辛耘", "3131.TW": "弘塑", "6187.TWO": "萬潤", "5443.TWO": "均豪",
}

LEAD_DAYS, PLAY_DAYS, STEP_DAYS = 2, 3, 3
MIN_BARS_PER_DAY = 40      # 一天正常 54 根，少於 40 根的日子（資料缺漏）不用
LONG_MA = 240              # 圖上那條「長均線」的根數
MIN_FLUCT_MEAN = 0.15      # 回放區間每根平均振幅（%）下限，沿用舊版
MIN_FLUCT_MAX = 1.5        # 回放區間最大單根振幅（%）下限，沿用舊版
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")


def _ssl_ctx():
    ctx = ssl.create_default_context()
    if hasattr(ssl, "VERIFY_X509_STRICT"):
        ctx.verify_flags &= ~ssl.VERIFY_X509_STRICT
    return ctx


SSL_CTX = _ssl_ctx()


def http_get(url, timeout=30, tries=4):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            last = e
            if e.code == 404:
                return None
            if e.code in (429, 500, 502, 503, 504):
                time.sleep(2 * (i + 1) + random.random() * 2)
                continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            last = e
            time.sleep(1.5 * (i + 1))
    raise RuntimeError("GET failed: %s (%s)" % (url, last))


def fetch_5m(symbol):
    """回傳 [(yyyymmdd, hhmm, o, h, l, c, v), ...]，依時間排序；抓不到回傳 []。"""
    data, err = None, None
    for host in ("query1", "query2"):
        url = ("https://%s.finance.yahoo.com/v8/finance/chart/%s?interval=5m&range=60d"
               % (host, urllib.parse.quote(symbol)))
        try:
            raw = http_get(url)
            data = json.loads(raw.decode("utf-8-sig")) if raw else None
            break
        except Exception as e:      # noqa: BLE001
            err = e
    if data is None:
        if err:
            raise RuntimeError("%s: %s" % (symbol, err))
        return []
    return parse_5m(data)


def parse_5m(data):
    res = (data.get("chart") or {}).get("result")
    if not res:
        return []
    r = res[0]
    ts = r.get("timestamp") or []
    off = (r.get("meta") or {}).get("gmtoffset", 28800) or 28800
    q = ((r.get("indicators") or {}).get("quote") or [{}])[0]
    o, h, l, c, v = (q.get(k) or [None] * len(ts) for k in ("open", "high", "low", "close", "volume"))
    rows = {}
    for i, t in enumerate(ts):
        if None in (o[i], h[i], l[i], c[i]) or not v[i] or c[i] <= 0:
            continue
        d = dt.datetime.fromtimestamp(t + off, dt.timezone.utc)
        key = (d.year * 10000 + d.month * 100 + d.day, d.hour * 100 + d.minute)
        rows[key] = (key[0], key[1], float(o[i]), float(h[i]), float(l[i]), float(c[i]), int(v[i]))
    return [rows[k] for k in sorted(rows)]


def mask(code, name):
    raw = json.dumps({"c": code, "n": name}, ensure_ascii=False).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")[::-1]


def episodes(symbol, name, bars, today=None):
    """把一檔的 5 分 K 切成多關。today（yyyymmdd）當天還沒收盤，不拿來當回放日。"""
    if not bars:
        return []
    closes = [b[5] for b in bars]
    long_ma, s = [None] * len(bars), 0.0
    for i, c in enumerate(closes):
        s += c
        if i >= LONG_MA:
            s -= closes[i - LONG_MA]
        if i >= LONG_MA - 1:
            long_ma[i] = round(s / LONG_MA, 2)
    by_day = {}
    for i, b in enumerate(bars):
        by_day.setdefault(b[0], []).append(i)
    days = [d for d in sorted(by_day) if len(by_day[d]) >= MIN_BARS_PER_DAY and d != today]
    code = symbol.split(".")[0]
    out = []
    need = LEAD_DAYS + PLAY_DAYS
    k = 0
    while k + need <= len(days):
        win = days[k:k + need]
        idx = [i for d in win for i in by_day[d]]
        lead = sum(len(by_day[d]) for d in win[:LEAD_DAYS])
        play = idx[lead:]
        fl = [(bars[i][3] - bars[i][4]) / bars[i][2] * 100 for i in play if bars[i][2] > 0]
        k += STEP_DAYS
        if not fl or sum(fl) / len(fl) < MIN_FLUCT_MEAN or max(fl) < MIN_FLUCT_MAX:
            continue
        eid = "i" + hashlib.sha1(("%s|%d" % (code, win[LEAD_DAYS])).encode()).hexdigest()[:10]
        out.append({
            "v": 1, "m": "i", "id": eid, "lead": lead, "k": mask(code, name),
            "t": [bars[i][0] * 10000 + bars[i][1] for i in idx],
            "o": [round(bars[i][2], 2) for i in idx], "h": [round(bars[i][3], 2) for i in idx],
            "l": [round(bars[i][4], 2) for i in idx], "c": [round(bars[i][5], 2) for i in idx],
            "q": [round(bars[i][6] / 1000, 1) for i in idx],
            "g": [long_ma[i] for i in idx],
        })
    return out


def read_index(path):
    try:
        with open(path, encoding="utf-8") as f:
            s = f.read()
        return json.loads(s[s.index("["):s.rindex("]") + 1])
    except Exception:       # noqa: BLE001
        return []


def load_universe():
    p = os.path.join(HERE, "hot_stocks.txt")
    if not os.path.exists(p):
        return dict(HOT_STOCKS)
    out = {}
    with open(p, encoding="utf-8-sig") as f:
        for line in f:
            parts = line.strip().split(None, 1)
            if len(parts) == 2 and not parts[0].startswith("#"):
                out[parts[0]] = parts[1]
    return out or dict(HOT_STOCKS)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--keep", type=int, default=1500)
    a = ap.parse_args(argv)
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:       # noqa: BLE001
        pass
    os.makedirs(a.out, exist_ok=True)
    idx_path = os.path.join(a.out, "index.js")
    have = [i for i in read_index(idx_path) if os.path.exists(os.path.join(a.out, i + ".js"))]
    known = set(have)

    now = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
    today = now.year * 10000 + now.month * 100 + now.day if now.hour * 60 + now.minute < 14 * 60 else None

    uni = load_universe()
    added, failed = 0, []
    for n, (sym, name) in enumerate(sorted(uni.items()), 1):
        try:
            bars = fetch_5m(sym)
        except Exception as e:      # noqa: BLE001
            failed.append(sym)
            print("[%2d/%d] %-9s FAILED %s" % (n, len(uni), sym, str(e)[:80]))
            continue
        eps = episodes(sym, name, bars, today)
        new = 0
        for ep in eps:
            if ep["id"] in known:
                continue
            with open(os.path.join(a.out, ep["id"] + ".js"), "w", encoding="utf-8", newline="\n") as f:
                f.write("__EP(" + json.dumps(ep, ensure_ascii=False, separators=(",", ":")) + ");\n")
            known.add(ep["id"])
            have.append(ep["id"])
            new += 1
        added += new
        print("[%2d/%d] %-9s bars %5d  episodes %2d  new %2d" % (n, len(uni), sym, len(bars), len(eps), new))
        time.sleep(0.4)

    if len(have) > a.keep:      # 超過上限：照檔案時間刪最舊的
        have.sort(key=lambda i: os.path.getmtime(os.path.join(a.out, i + ".js")))
        for old in have[:len(have) - a.keep]:
            try:
                os.remove(os.path.join(a.out, old + ".js"))
            except OSError:
                pass
        have = have[len(have) - a.keep:]
    have.sort()
    with open(idx_path, "w", encoding="utf-8", newline="\n") as f:
        f.write('__IDX("i",' + json.dumps(have, separators=(",", ":")) + ");\n")
    print("")
    print("added %d, total %d episodes -> %s" % (added, len(have), a.out))
    if failed:
        print("failed: %s" % ", ".join(failed))
    return 0 if have else 1


if __name__ == "__main__":
    sys.exit(main())
