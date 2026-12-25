#!/usr/bin/env python3
"""EatMoveZ のロゴとアイコンの元(ここ1か所)。
  python3 tools/build_icons.py          … icon-512.png / icon-192.png / icon-mask-512.png / apple-touch-icon.png と logo.svg、
                                          index.html の中のロゴ(▼表から作る:LOGO と、タブの印 favicon)を作り直す
  python3 tools/build_icons.py --check  … logo.svg と index.html の中のロゴが、ここと同じかを比べる(書きかえない)
  python3 tools/build_icons.py --set 貼った文.txt
                                        … tools/iconsim.html の「数字をコピー」の文を読んで、下の数字を書きかえてから作る(- なら標準入力)
形:右へ走る緑のブロッコリー(2頭身。茎が体)。頭に折れ線と点。決めた理由は 調査/アイコンの案.md。
数字の意味と形の作り方は tools/iconsim.html と同じ(512 の枠)。線・点・すき間は、地の色で抜く。
アプリの中のロゴは地なしで、抜いた所は透ける。
四角と丸は同じ絵。丸(icon-mask-512.png。Android 用)は、まん中の8割の円に入らないときだけ縮める。
外の道具は使わない(Python だけで PNG を書く)。"""
import json, math, os, re, struct, sys, urllib.parse, zlib

# ▼数字 (iconsim の「数字をコピー」の { } を、そのまま1行で入れる。直す所はここだけ)
SHAPE = r'''
{"k":0.92,"dx":0,"dy":0,"two":0,"c1":"#5fa83c","ch":"#4e9a32","cb":"#8cc653","bgc":"#ffffff","hk":1,"hw":1,"hh":1,"hx":0,"hy":0,"hd":6,"fr":1,"lo":1,"gap":0,"gw":4.6,"fl":1,"nw":1,"mt":"line","mx":-179.3,"my":-43.9,"mk":1,"mr":0,"mw":26,"a1":46.3,"l1":88.5,"w1":1.3,"a2":-65.4,"l2":66.9,"w2":1.3,"a3":24.7,"l3":67,"w3":1.3,"dn":2,"dr":19.9,"dg":55.8,"da":0,"eg":53.5,"ea":0,"df":0,"ba":-17.2,"bl":71.2,"bw":76,"bx":0,"by":0,"abx":-31.1,"aby":0.3,"aba":-102.4,"abl":47.6,"abb":72.6,"abm":49.3,"abw":40,"afx":7,"afy":10,"afa":71.4,"afl":64.5,"afb":68.4,"afm":48.6,"afw":40,"lbx":-8,"lby":0,"lba":-37,"lbl":65.8,"lbb":-81.9,"lbm":63.8,"lbw":40,"lfx":0.6,"lfy":16.9,"lfa":84,"lfl":62.4,"lfb":-72.2,"lfm":58.8,"lfw":40}
'''
# ▲数字

# 名前「EatMoveZ」の Z。いつもこの形(姉妹アプリ BuyMemoZ のロゴと同じ図形。Z の輪郭+まん中の斜めの光)。色はブロッコリーの緑(c1)
# アプリの名前と画像カードは index.html の LOGOZ(下で作る)、アニメーションは tools/broccoli.html がこの2行を読む
Z_PATH = "M-14.2 14.0L16.0 14.0L16.0 6.4L-3.0 6.4C-1.7 4.9 -0.4 3.4 0.9 1.9L15.8 -16.3L15.8 -23.1L-13.8 -23.1L-13.8 -15.5L4.9 -15.5C3.5 -14.0 2.2 -12.5 1.0 -11.0L-14.2 7.2Z"
Z_GLINT = "M-13.8 -12.9L-0.3 -2.2L15.8 3.9L2.3 -6.8Z"
Z_BOX = (-14.2, -23.1, 30.2, 37.1)   # 左、上、幅、高さ
# 名前の「EatMove」。Inter 28pt SemiBold(SIL Open Font License)の輪郭。Z の形に近い Inter の、ひとまわり細い太さ。大文字の高さと足もとは、上の Z と同じ(-23.1〜14)
# 字を変えるときは、ここの3行だけを入れかえる。端末の字は使わないので、どこでも同じ形で出る
NAME_PATH = "M3.21 14L3.21 -23.1L28.63 -23.1L28.63 -17.42L9.84 -17.42L9.84 -7.59L27.24 -7.59L27.24 -2.01L9.84 -2.01L9.84 8.32L28.66 8.32L28.66 14ZM40.9 14.45Q38.26 14.45 36.2 13.55Q34.15 12.66 32.95 10.88Q31.76 9.09 31.76 6.46Q31.76 4.19 32.6 2.71Q33.45 1.23 34.91 0.34Q36.36 -0.54 38.24 -1Q40.12 -1.46 42.14 -1.66Q44.58 -1.94 46.02 -2.15Q47.47 -2.36 48.12 -2.78Q48.76 -3.21 48.76 -4.1L48.76 -4.28Q48.76 -5.47 48.19 -6.36Q47.62 -7.24 46.55 -7.74Q45.48 -8.24 43.93 -8.24Q42.39 -8.24 41.23 -7.74Q40.07 -7.24 39.38 -6.39Q38.68 -5.55 38.53 -4.48L32.5 -4.75Q32.8 -7.34 34.28 -9.21Q35.77 -11.07 38.26 -12.11Q40.75 -13.14 44.03 -13.14Q46.47 -13.14 48.49 -12.56Q50.51 -11.97 51.98 -10.82Q53.44 -9.68 54.24 -7.99Q55.04 -6.29 55.04 -4.08L55.04 14L48.86 14L48.86 10.27L48.71 10.27Q48.12 11.44 47.1 12.39Q46.07 13.35 44.56 13.9Q43.04 14.45 40.9 14.45ZM42.46 9.77Q44.51 9.77 45.91 9.01Q47.32 8.25 48.05 6.99Q48.79 5.73 48.79 4.21L48.79 1.25Q48.49 1.48 47.88 1.65Q47.27 1.82 46.45 1.99Q45.63 2.15 44.72 2.3Q43.81 2.45 42.91 2.57Q41.54 2.77 40.41 3.21Q39.28 3.64 38.59 4.41Q37.91 5.19 37.91 6.41Q37.91 7.45 38.48 8.21Q39.05 8.97 40.07 9.37Q41.09 9.77 42.46 9.77ZM73.92 -12.64L73.92 -7.59L57.79 -7.59L57.79 -12.64ZM62.22 -19.69L68.57 -19.69L68.57 6.41Q68.57 7.82 69.15 8.4Q69.74 8.97 71.26 8.97Q71.83 8.97 72.6 8.95Q73.37 8.92 73.87 8.92L74.1 13.95Q73.35 14.02 72.28 14.05Q71.21 14.07 70.19 14.07Q66.15 14.07 64.19 12.37Q62.22 10.66 62.22 7.23ZM77.82 14L77.82 -23.1L87.43 -23.1L94.62 -3.68Q94.97 -2.61 95.46 -1.05Q95.94 0.5 96.45 2.22Q96.96 3.94 97.41 5.52Q97.86 7.1 98.16 8.2L96.59 8.2Q96.89 7.13 97.33 5.55Q97.76 3.97 98.27 2.24Q98.78 0.5 99.27 -1.05Q99.75 -2.61 100.1 -3.68L107.17 -23.1L116.81 -23.1L116.81 14L110.29 14L110.29 -4.87Q110.29 -6.09 110.32 -7.72Q110.36 -9.36 110.41 -11.17Q110.46 -12.99 110.5 -14.85Q110.53 -16.7 110.56 -18.39L111.31 -18.39Q110.73 -16.5 110.14 -14.55Q109.54 -12.59 108.97 -10.77Q108.39 -8.96 107.91 -7.44Q107.42 -5.92 107.05 -4.87L100.03 14L94.6 14L87.53 -4.87Q87.15 -5.92 86.66 -7.43Q86.16 -8.93 85.57 -10.75Q84.99 -12.57 84.38 -14.52Q83.77 -16.48 83.15 -18.39L84.07 -18.39Q84.09 -16.73 84.13 -14.87Q84.17 -13.02 84.22 -11.2Q84.27 -9.38 84.3 -7.75Q84.34 -6.12 84.34 -4.87L84.34 14ZM134.15 14.6Q130.27 14.6 127.32 12.85Q124.36 11.11 122.73 7.99Q121.1 4.86 121.1 0.73Q121.1 -3.4 122.73 -6.54Q124.36 -9.68 127.32 -11.43Q130.27 -13.19 134.15 -13.19Q138.08 -13.19 141.01 -11.43Q143.94 -9.68 145.57 -6.54Q147.2 -3.4 147.2 0.73Q147.2 4.86 145.57 7.99Q143.94 11.11 141.01 12.85Q138.08 14.6 134.15 14.6ZM134.15 9.34Q136.24 9.34 137.72 8.27Q139.2 7.2 140 5.26Q140.8 3.32 140.8 0.73Q140.8 -1.89 140 -3.83Q139.2 -5.77 137.72 -6.85Q136.24 -7.94 134.15 -7.94Q132.11 -7.94 130.61 -6.85Q129.12 -5.77 128.32 -3.83Q127.53 -1.89 127.53 0.73Q127.53 3.34 128.32 5.27Q129.12 7.2 130.6 8.27Q132.08 9.34 134.15 9.34ZM157.91 14L147.91 -12.64L154.63 -12.64L159.48 1.38Q160.26 3.67 160.93 5.96Q161.6 8.25 162.25 10.56L160.73 10.56Q161.38 8.25 162.02 5.96Q162.67 3.67 163.44 1.38L168.22 -12.64L174.87 -12.64L164.86 14ZM188.55 14.6Q184.57 14.6 181.64 12.83Q178.72 11.06 177.13 7.94Q175.55 4.81 175.55 0.75Q175.55 -3.33 177.17 -6.47Q178.79 -9.6 181.65 -11.4Q184.52 -13.19 188.25 -13.19Q191.04 -13.19 193.34 -12.23Q195.65 -11.27 197.34 -9.47Q199.03 -7.66 199.97 -5.12Q200.9 -2.58 200.9 0.58L200.9 2.35L178.19 2.35L178.19 -1.99L197.71 -1.99L194.88 -0.79Q194.88 -3.06 194.09 -4.71Q193.31 -6.37 191.84 -7.28Q190.37 -8.19 188.33 -8.19Q186.31 -8.19 184.84 -7.26Q183.37 -6.34 182.58 -4.71Q181.78 -3.08 181.78 -0.89L181.78 1.9Q181.78 4.24 182.6 5.98Q183.42 7.73 184.97 8.67Q186.51 9.62 188.68 9.62Q190.22 9.62 191.43 9.16Q192.63 8.7 193.46 7.85Q194.28 7 194.65 5.88L200.55 6.16Q200 8.65 198.34 10.55Q196.67 12.46 194.15 13.53Q191.64 14.6 188.55 14.6Z"
NAME_Z = (217.94, 0.36, 1.08)   # Z を置く所(右へ、下へ、大きさ)。大文字と同じ高さだと小さく見えるので、少し大きく
NAME_BOX = (3.21, -24.59, 232.01, 40.07)   # 名前ぜんたいの 左、上、幅、高さ

# 体の決まった点(tools/iconsim.html と同じ)
SHIFT, NECK = (-14, 4), (269, 312)
STEM = [(132, 222), (232, 288), (233, 330), (304, 330), (315, 288), (382, 252), (410, 215), (140, 185)]
FLO = [(122, 158, 46), (152, 104, 48), (208, 68, 50), (278, 60, 52), (342, 92, 50), (386, 150, 46)]
LOW = [(184, 166, 40), (254, 176, 42), (326, 166, 40)]
COLORS, CHOICES = ("c1", "ch", "cb", "bgc"), {"mt": ("line", "none"), "two": (0, 1), "gap": (0, 1), "dn": (0, 2), "df": (0, 1)}
NUMBERS = ("k dx dy hk hw hh hx hy hd fr lo gw fl nw mx my mk mr mw a1 l1 w1 a2 l2 w2 a3 l3 w3 dr dg da eg ea ba bl bw bx by "
           + " ".join(p + c for p in ("ab", "af", "lb", "lf") for c in "xyalbmw")).split()

def parse(text):                  # 貼られた文から数字を取り出す。知らない項目・足りない項目・数でない値は止める
    try: o = json.loads(text[text.index("{"):text.rindex("}") + 1])
    except ValueError: sys.exit("数字が読めません。iconsim の「数字をコピー」の文を、全部入れてください。")
    known = [*NUMBERS, *COLORS, *CHOICES]
    for what, keys in (("知らない項目があります", [k for k in o if k not in known]), ("足りない項目があります", [k for k in known if k not in o])):
        if keys: sys.exit(what + ": " + "、".join(keys))
    num = lambda v: type(v) in (int, float) and math.isfinite(v)
    for k, v in o.items():
        if k in COLORS: ok = isinstance(v, str) and re.fullmatch("#[0-9A-Fa-f]{6}", v)
        elif k in CHOICES: ok = v in CHOICES[k] and type(v) is not bool
        else: ok = num(v) and (k not in ("k", "hk", "hw", "hh") or v > 0)
        if not ok: sys.exit(f"値が使えません: {k} = {v!r}")
    return o

# ---- 形を作る(iconsim.html の hip, markPts, dotPts, limbPts, stemPts, headArt, shapes, place, far と同じ) ----
def step(p, length, deg):         # 横=0、下がるほうが＋
    a = math.radians(deg); return (p[0] + length * math.cos(a), p[1] + length * math.sin(a))
def swing(p, length, deg):        # 下=0、前(右)が＋
    a = math.radians(deg); return (p[0] + length * math.sin(a), p[1] + length * math.cos(a))
def neck(o): return (NECK[0] + o["bx"], NECK[1] + o["by"])
def hip(o): return swing(neck(o), o["bl"], o["ba"])
def limb_pts(o, k):
    b = neck(o) if k[0] == "a" else hip(o); p = (b[0] + o[k + "x"], b[1] + o[k + "y"])
    q = swing(p, o[k + "l"], o[k + "a"]); return [p, q, swing(q, o[k + "m"], o[k + "a"] + o[k + "b"])]
def mark_pts(o):
    pts = [(274.64 + o["hx"] + o["mx"], 170.37 + o["hy"] + o["my"])]
    for i in "123": pts.append(step(pts[-1], o["l" + i] * o["mk"], o["a" + i] + o["mr"]))
    return pts
def dot_pts(o):
    go = lambda p, a, length: step(p, length * o["mk"], o["a3"] + o["mr"] + a)
    p = go(mark_pts(o)[3], o["da"] if o["df"] else 0, o["dg"])
    return [p, go(p, o["ea"] if o["df"] else 0, o["eg"])]
def stem_pts(o):
    pts = [(268 + (x - 268) * o["nw"] + o["bx"], y + o["by"]) if 0 < i < 5 else (268 + (x - 268) * o["fl"] + o["hx"], y + o["hy"])
           for i, (x, y) in enumerate(STEM)]
    out = []
    for i, p in enumerate(pts):   # 首の角2つを丸める
        if i not in (1, 4): out.append(p); continue
        def near(q):
            d = math.dist(p, q) or 1; t = min(20, d / 2) / d; return (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)
        a, b = near(pts[i - 1]), near(pts[i + 1])
        out += [tuple((1-t)**2*a[k] + 2*t*(1-t)*p[k] + t*t*b[k] for k in (0, 1)) for t in (j / 8 for j in range(9))]
    return out
def head_scale(o): return (1.18 * o["hk"] * o["hw"], 1.18 * o["hk"] * o["hh"])
def head_at(o, p):                # 頭の中の点 → 512 の枠。横・たての倍率のあとで回すので、丸は楕円になる
    sx, sy = head_scale(o); x, y = (p[0] - 256) * sx, (p[1] - 130) * sy; a = math.radians(o["hd"])
    return (276 + o["hx"] + x * math.cos(a) - y * math.sin(a), 180 + o["hy"] + x * math.sin(a) + y * math.cos(a))
def head_parts(o):                # (四角の下の辺, 丸たち)。頭の中の座標
    circles = [(x, y, r * o["fr"]) for x, y, r in FLO] + ([(x, y, r * o["lo"]) for x, y, r in LOW] if o["lo"] else [])
    return (165 if o["lo"] else 170), circles
def gap_width(o): return o["gw"] * 2 / (1.18 * o["hk"] * math.sqrt(o["hw"] * o["hh"]))   # 頭の中の座標での線の太さ
def lines(o):                     # 地の色で抜く線と点:(線 [(太さ, a, b)], 点 [(中心, 半径)])
    if o["mt"] != "line": return [], []
    p = mark_pts(o)
    return ([(o["mw"] * o["mk"] * o["w" + str(i)], p[i - 1], p[i]) for i in (1, 2, 3) if o["l" + str(i)]],
            [(c, o["dr"] * o["mk"]) for c in dot_pts(o)] if o["dn"] else [])
def body_strokes(o):              # (太さ, 通る点)。重なる順
    return ([(o[k + "w"], limb_pts(o, k)) for k in ("ab", "lb", "lf")] + [(o["bw"], [neck(o), hip(o)]), (o["afw"], limb_pts(o, "af"))])
def place(o, p): return (256 + o["dx"] + o["k"] * (p[0] + SHIFT[0] - 256), 256 + o["dy"] + o["k"] * (p[1] + SHIFT[1] - 256))
def far(o):                       # まん中から、いちばん遠い所まで
    hs = 1.18 * o["hk"] * max(o["hw"], o["hh"])
    pts = [(head_at(o, (x, y)), r * o["fr"] * hs) for x, y, r in FLO]
    pts += [(p, o[k + "w"] / 2) for k in ("ab", "af", "lb", "lf") for p in limb_pts(o, k)] + [(hip(o), o["bw"] / 2)]
    return max(math.dist(place(o, p), (256, 256)) + r * o["k"] for p, r in pts)

# ---- 多角形にする(PNG 用と、大きさを測る用) ----
def ellipse(x, y, rx, ry, n=128): return [(x + rx * math.cos(2 * math.pi * i / n), y + ry * math.sin(2 * math.pi * i / n)) for i in range(n)]
def stroke(pts, w):               # はしと曲がり角が丸い線
    out = [ellipse(x, y, w / 2, w / 2) for x, y in pts]
    for a, b in zip(pts, pts[1:]):
        d = math.dist(a, b)
        if d:
            nx, ny = (b[1] - a[1]) / d * w / 2, (a[0] - b[0]) / d * w / 2
            out.append([(a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), (b[0] - nx, b[1] - ny), (a[0] - nx, a[1] - ny)])
    return out
def head_polys(o, grow=0):        # grow は、まわりを太らせる幅(すき間用)
    bottom, circles = head_parts(o)
    rect = [(140, 90), (370, 90), (370, bottom), (140, bottom)]
    if grow:                      # 角を丸く太らせた四角
        rect = [(x + grow * math.cos(math.radians(a + j * 90 / 16)), y + grow * math.sin(math.radians(a + j * 90 / 16)))
                for (x, y), a in zip(rect, (180, 270, 0, 90)) for j in range(17)]
    return [[head_at(o, p) for p in s] for s in [rect] + [ellipse(x, y, r + grow, r + grow) for x, y, r in circles]]
def layers(o):                    # 下から順の (色, 多角形たち)。512 の枠の、置いたあとの座標
    two = o["two"]; green, dark = o["cb" if two else "c1"], o["ch" if two else "c1"]
    out = [(green, [s for w, ps in body_strokes(o) for s in stroke(ps, w)] + [stem_pts(o)])]
    if o["gap"]: out.append((o["bgc"], head_polys(o, gap_width(o) / 2)))
    out.append((dark, head_polys(o)))
    segs, dots = lines(o)
    out += [(o["bgc"], stroke([a, b], w)) for w, a, b in segs] + [(o["bgc"], [ellipse(*c, r, r)]) for c, r in dots]
    return [(c, [[place(o, p) for p in s] for s in polys]) for c, polys in out]

# ---- PNG:層を下から順に塗る。縁は、1マスを横の線4本に分けて、かかる割合を出す ----
def cover(polys, size, ss=4):     # {行: 1マスごとの塗る割合(0〜1)}
    rows = {}                     # 横の線 → 塗る区間
    for poly in polys:
        hits = {}
        for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
            lo, hi = sorted((y1, y2))
            for j in range(max(0, math.ceil(lo * ss - .5)), min(size * ss, math.ceil(hi * ss - .5))):
                hits.setdefault(j, []).append((x1 + ((j + .5) / ss - y1) * (x2 - x1) / (y2 - y1), 1 if y2 > y1 else -1))
        for j, xs in hits.items():
            wind = 0
            for x, d in sorted(xs):   # SVG と同じ「nonzero」の塗り方
                if not wind: start = x
                wind += d
                if not wind: rows.setdefault(j, []).append((start, x))
    out = {}
    for j, spans in rows.items():
        acc = out.setdefault(j // ss, [0.0] * size); end = 0
        for a, b in sorted(spans):    # 重なった区間は1回だけ数える
            a, b = max(a, end), min(b, size)
            if b <= a: continue
            end = b; i, k = int(a), int(b)
            if i == k: acc[i] += (b - a) / ss; continue
            acc[i] += (i + 1 - a) / ss
            for px in range(i + 1, k): acc[px] += 1 / ss
            if k < size: acc[k] += (b - k) / ss
    return out
rgb = lambda c: tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))
def render(o, size, scale=1):
    img = [list(rgb(o["bgc"])) * size for _ in range(size)]
    for color, polys in layers(o):
        fit = [[((256 + (x - 256) * scale) * size / 512, (256 + (y - 256) * scale) * size / 512) for x, y in s] for s in polys]
        c = rgb(color)
        for py, acc in cover(fit, size).items():
            row = img[py]
            for px, a in enumerate(acc):
                if a >= .999: row[3 * px:3 * px + 3] = c
                elif a > 0:
                    for i in range(3): row[3 * px + i] += (c[i] - row[3 * px + i]) * a
    raw = b"".join(b"\0" + bytes(map(round, row)) for row in img)
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")

# ---- SVG ----
F = lambda p: "%.1f %.1f" % tuple(p)
def path(pts, w, color=None): return f'<path d="M{"L".join(map(F, pts))}"' + (f' stroke="{color}"' if color else "") + f' stroke-width="{w:.1f}"/>'
ROUND_G = '<g fill="none" stroke-linecap="round" stroke-linejoin="round">'
def head_svg(o):
    bottom, circles = head_parts(o); sx, sy = head_scale(o)
    return (f'<g transform="translate({276 + o["hx"]} {180 + o["hy"]}) rotate({o["hd"]}) scale({sx:.4f} {sy:.4f}) translate(-256 -130)"><path d="M140 90H370V{bottom}H140Z"/>'
            + "".join(f'<circle cx="{x}" cy="{y}" r="{r:.1f}"/>' for x, y, r in circles) + "</g>")
def mark(o, cut):                 # 地を除いた絵。cut なら抜く所を透かし、そうでなければ地の色で塗る
    two = o["two"]; green, dark = o["cb" if two else "c1"], o["ch" if two else "c1"]
    body = ROUND_G + "".join(path(ps, w, green) for w, ps in body_strokes(o)) + f'</g><path d="M{"L".join(map(F, stem_pts(o)))}Z" fill="{green}"/>'
    gap = lambda c: f'<g fill="{c}" stroke="{c}" stroke-width="{gap_width(o):.1f}" stroke-linejoin="round">{head_svg(o)}</g>'
    head = f'<g fill="{dark}">{head_svg(o)}</g>'
    segs, dots = lines(o)
    holes = lambda c: (ROUND_G + "".join(path([a, b], w, c) for w, a, b in segs) + "</g>"
                       + "".join(f'<circle cx="{p[0]:.1f}" cy="{p[1]:.1f}" r="{r:.1f}" fill="{c}"/>' for p, r in dots)) if segs or dots else ""
    if not cut: art = body + (gap(o["bgc"]) if o["gap"] else "") + head + holes(o["bgc"])
    else:                         # 白=見える、黒=抜く。id は形ごとに変える(同じ絵が何度出ても中身は同じ)
        mid = "emz%08x" % zlib.crc32(json.dumps(o, sort_keys=True).encode()); box = 'x="-1000" y="-1000" width="2512" height="2512"'
        def masked(name, black, inner):
            return (f'<mask id="{mid}{name}" maskUnits="userSpaceOnUse" {box}><rect {box} fill="#fff"/>{black}</mask>'
                    f'<g mask="url(#{mid}{name})">{inner}</g>')
        art = (masked("g", gap("#000"), body) if o["gap"] else body) + head
        if holes("#000"): art = masked("l", holes("#000"), art)
    return f'<g transform="translate({256 + o["dx"]} {256 + o["dy"]}) scale({o["k"]}) translate({-256 + SHIFT[0]} {-256 + SHIFT[1]})">{art}</g>'
NS = 'xmlns="http://www.w3.org/2000/svg"'
def square(o, attrs=""): return f'<rect width="512" height="512"{attrs} fill="{o["bgc"]}"/>'
def svg(o): return f'<svg {NS} viewBox="0 0 512 512">{square(o)}{mark(o, False)}</svg>\n'
def app_svg(o):                   # アプリの中で使う形:地なしで、絵の外まで切りつめる(正方形)
    n = math.ceil(max(max(abs(x - 256), abs(y - 256)) for _, polys in layers(o) for s in polys for x, y in s))
    return f'<svg {NS} viewBox="{256 - n} {256 - n} {2 * n} {2 * n}" width="{2 * n}" height="{2 * n}">{mark(o, True)}</svg>'
def favicon(o):
    back = square(o, ' rx="112"')
    s = f'<svg {NS} viewBox="0 0 512 512">{back}{mark(o, False)}</svg>'
    return '<link rel="icon" href="data:image/svg+xml,' + urllib.parse.quote(s, safe=" =:/,.-") + '">'
def app_html(o, html):            # index.html の中のロゴを入れかえた文。印が無ければ止まる
    block = ("// ▼表から作る:LOGO (ここは自動で作る。手で直さない。直すのは tools/build_icons.py。直したら python3 tools/build_icons.py)\n"
             f"const LOGO='{app_svg(o)}';\n"
             f"const LOGOZ={{d:'{Z_PATH}{Z_GLINT}',box:{list(Z_BOX)},c:'{o['c1']}',shine:'{Z_GLINT}',name:'{NAME_PATH}',at:{list(NAME_Z)},full:{list(NAME_BOX)}}};\n// ▲表から作る:LOGO")
    for pat, new in ((r"// ▼表から作る:LOGO[\s\S]*?// ▲表から作る:LOGO", block), (r'<link rel="icon" href="[^"]*">', favicon(o))):
        html, n = re.subn(pat, lambda m: new, html)
        if n != 1: sys.exit(f"index.html に、ロゴを入れる所が {n} か所あります(1か所のはず): {pat}")
    return html

def set_numbers(source):          # このファイルの ▼数字〜▲数字 を書きかえる
    text = sys.stdin.read() if source == "-" else open(source, encoding="utf-8").read()
    line = json.dumps(parse(text), separators=(",", ":"))
    me = open(__file__, encoding="utf-8", newline="").read()
    new, n = re.subn(r"(?m)^(SHAPE = r'''\n).*(\n''')$", lambda m: m[1] + line + m[2], me)
    if n != 1: sys.exit(f"数字を入れる所が {n} か所あります(1か所のはず)")
    open(__file__, "w", encoding="utf-8", newline="").write(new); print("数字を入れかえました")

if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["--set"] and len(args) == 2:
        set_numbers(args[1]); sys.stdout.flush()
        os.execv(sys.executable, [sys.executable, os.path.abspath(__file__)])   # 新しい数字で作り直す
    if args not in ([], ["--check"]): sys.exit("使い方: build_icons.py [--check | --set <ファイル か ->]")
    o = parse(SHAPE)
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    read = lambda p: open(os.path.join(root, p), encoding="utf-8", newline="").read()
    write = lambda p, s: open(os.path.join(root, p), "w", encoding="utf-8", newline="").write(s)
    html = app_html(o, read("index.html"))
    if args:
        bad = [p for p, want in (("logo.svg", svg(o)), ("index.html", html)) if read(p) != want]
        if bad: sys.exit("ロゴが元と違います: " + "、".join(bad) + "(python3 tools/build_icons.py で作り直す)")
        print("ロゴは元と同じです"); sys.exit()
    mask_scale = min(1, 512 * .4 / far(o))
    for name, size, scale in (("icon-512.png", 512, 1), ("icon-192.png", 192, 1), ("icon-mask-512.png", 512, mask_scale), ("apple-touch-icon.png", 180, 1)):
        open(os.path.join(root, name), "wb").write(render(o, size, scale)); print("wrote", name)
    write("logo.svg", svg(o)); print("wrote logo.svg")
    write("index.html", html); print("wrote index.html(ロゴ)")
