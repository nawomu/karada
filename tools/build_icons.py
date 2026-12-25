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
# 名前の「EatMove」。Inter 28pt ExtraBold(SIL Open Font License)の輪郭。Z の形にいちばん近い字。大文字の高さと足もとは、上の Z と同じ(-23.1〜14)
# 字を変えるときは、ここの3行だけを入れかえる。端末の字は使わないので、どこでも同じ形で出る
NAME_PATH = "M2.51 14L2.51 -23.1L29.73 -23.1L29.73 -15.58L11.43 -15.58L11.43 -8.31L28.31 -8.31L28.31 -1.01L11.43 -1.01L11.43 6.48L29.7 6.48L29.7 14ZM41.34 14.47Q38.7 14.47 36.66 13.6Q34.62 12.73 33.46 10.97Q32.3 9.22 32.3 6.58Q32.3 4.31 33.1 2.8Q33.9 1.28 35.32 0.33Q36.74 -0.62 38.59 -1.11Q40.45 -1.61 42.54 -1.79Q44.9 -1.99 46.32 -2.23Q47.74 -2.48 48.37 -2.92Q48.99 -3.35 48.99 -4.15L48.99 -4.3Q48.99 -5.12 48.54 -5.72Q48.09 -6.32 47.27 -6.65Q46.45 -6.99 45.3 -6.99Q44.13 -6.99 43.24 -6.64Q42.34 -6.29 41.82 -5.63Q41.29 -4.97 41.17 -4.08L33.23 -4.3Q33.5 -7.06 34.99 -9.04Q36.49 -11.02 39.15 -12.09Q41.82 -13.17 45.55 -13.17Q48.37 -13.17 50.58 -12.56Q52.8 -11.95 54.35 -10.76Q55.91 -9.58 56.72 -7.87Q57.53 -6.17 57.53 -3.98L57.53 14L49.21 14L49.21 10.27L49.06 10.27Q48.29 11.68 47.21 12.62Q46.12 13.55 44.68 14.01Q43.24 14.47 41.34 14.47ZM43.96 8.82Q45.4 8.82 46.56 8.27Q47.72 7.73 48.39 6.74Q49.06 5.76 49.06 4.44L49.06 2Q48.71 2.15 48.23 2.3Q47.74 2.45 47.13 2.58Q46.52 2.72 45.83 2.85Q45.13 2.97 44.38 3.09Q43.21 3.27 42.33 3.65Q41.44 4.04 40.95 4.66Q40.45 5.29 40.45 6.18Q40.45 7 40.9 7.6Q41.34 8.2 42.13 8.51Q42.91 8.82 43.96 8.82ZM78.11 -12.64L78.11 -6.04L59.88 -6.04L59.88 -12.64ZM64.19 -19.69L72.8 -19.69L72.8 5.24Q72.8 6.46 73.31 6.94Q73.82 7.43 75.19 7.43Q75.79 7.43 76.71 7.41Q77.63 7.4 78.03 7.38L78.28 13.93Q77.43 14.02 76.06 14.06Q74.69 14.1 73.3 14.1Q68.64 14.1 66.42 12.24Q64.19 10.39 64.19 6.53ZM81.25 14L81.25 -23.1L94.57 -23.1L99.36 -8.56Q99.75 -7.24 100.29 -5.26Q100.82 -3.28 101.4 -1.09Q101.97 1.1 102.44 3.09Q102.92 5.09 103.21 6.48L101.07 6.48Q101.37 5.09 101.85 3.09Q102.32 1.1 102.88 -1.09Q103.44 -3.28 103.96 -5.26Q104.48 -7.24 104.88 -8.56L109.59 -23.1L122.96 -23.1L122.96 14L114.17 14L114.17 -2.04Q114.17 -3.31 114.22 -5.18Q114.27 -7.06 114.33 -9.26Q114.39 -11.45 114.46 -13.69Q114.52 -15.93 114.52 -17.9L115.44 -17.9Q114.92 -15.83 114.31 -13.55Q113.7 -11.27 113.11 -9.11Q112.53 -6.94 111.99 -5.11Q111.46 -3.28 111.08 -2.04L105.75 14L98.48 14L93.08 -2.04Q92.71 -3.28 92.16 -5.11Q91.61 -6.94 91.01 -9.11Q90.42 -11.27 89.79 -13.54Q89.17 -15.8 88.6 -17.9L89.69 -17.9Q89.69 -15.93 89.74 -13.7Q89.79 -11.47 89.87 -9.27Q89.94 -7.06 89.99 -5.18Q90.04 -3.31 90.04 -2.04L90.04 14ZM140.15 14.57Q135.97 14.57 132.84 12.85Q129.72 11.14 128 8.02Q126.28 4.91 126.28 0.7Q126.28 -3.48 128 -6.59Q129.72 -9.7 132.84 -11.45Q135.97 -13.19 140.15 -13.19Q144.33 -13.19 147.45 -11.45Q150.56 -9.7 152.28 -6.59Q153.99 -3.48 153.99 0.7Q153.99 4.91 152.28 8.02Q150.56 11.14 147.45 12.85Q144.33 14.57 140.15 14.57ZM140.15 7.8Q141.67 7.8 142.83 6.95Q143.99 6.11 144.63 4.51Q145.28 2.92 145.28 0.7Q145.28 -1.56 144.63 -3.13Q143.99 -4.7 142.83 -5.55Q141.67 -6.39 140.15 -6.39Q138.61 -6.39 137.44 -5.56Q136.27 -4.72 135.63 -3.14Q135 -1.56 135 0.7Q135 2.94 135.63 4.53Q136.27 6.11 137.44 6.95Q138.61 7.8 140.15 7.8ZM163.84 14L154.13 -12.64L163.14 -12.64L167.03 -0.19Q167.8 2.37 168.48 4.95Q169.17 7.53 169.84 10.17L167.9 10.17Q168.55 7.53 169.21 4.95Q169.87 2.37 170.61 -0.19L174.42 -12.64L183.34 -12.64L173.65 14ZM197.14 14.57Q193.03 14.57 189.96 12.83Q186.88 11.09 185.19 7.95Q183.5 4.81 183.5 0.7Q183.5 -3.38 185.19 -6.5Q186.88 -9.63 189.91 -11.41Q192.93 -13.19 196.89 -13.19Q199.86 -13.19 202.3 -12.21Q204.74 -11.22 206.52 -9.42Q208.3 -7.61 209.28 -5.1Q210.26 -2.58 210.26 0.5L210.26 2.8L186.34 2.8L186.34 -2.31L206.2 -2.31L202.27 -1.24Q202.27 -2.98 201.65 -4.24Q201.03 -5.5 199.87 -6.18Q198.71 -6.87 197.07 -6.87Q195.45 -6.87 194.29 -6.18Q193.13 -5.5 192.51 -4.25Q191.89 -3.01 191.89 -1.26L191.89 2.47Q191.89 4.31 192.55 5.65Q193.21 6.98 194.45 7.68Q195.7 8.37 197.42 8.37Q198.66 8.37 199.64 8.02Q200.63 7.68 201.3 7.04Q201.97 6.41 202.3 5.53L210.01 5.81Q209.49 8.4 207.7 10.38Q205.91 12.36 203.19 13.46Q200.48 14.57 197.14 14.57Z"
NAME_Z = (227.3, 0.36, 1.08)   # Z を置く所(右へ、下へ、大きさ)。大文字と同じ高さだと小さく見えるので、少し大きく
NAME_BOX = (2.51, -24.59, 242.07, 40.07)   # 名前ぜんたいの 左、上、幅、高さ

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
