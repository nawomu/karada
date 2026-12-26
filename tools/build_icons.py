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
{"k":0.92,"dx":0,"dy":0,"two":0,"c1":"#5fa83c","ch":"#4e9a32","cb":"#8cc653","bgc":"#ffffff","hk":1,"hw":1,"hh":1,"hx":0,"hy":0,"hd":6,"fr":1,"lo":1,"gap":0,"gw":4.6,"fl":1,"nw":1,"mt":"line","mx":-206,"my":-19,"mk":1,"mr":0,"mw":26,"a1":42.6,"l1":78.4,"w1":1.3,"a2":-40.9,"l2":63.5,"w2":1.3,"a3":19.1,"l3":52.8,"w3":1.3,"dn":2,"dr":19.9,"dg":55.8,"da":0,"eg":53.5,"ea":0,"df":0,"ba":-17.2,"bl":71.2,"bw":76,"bx":0,"by":0,"abx":-16.5,"aby":2.5,"aba":-100.4,"abl":61.2,"abb":73.8,"abm":52,"abw":40,"afx":8.9,"afy":10.3,"afa":70.4,"afl":72,"afb":69.2,"afm":48,"afw":40,"lbx":-8,"lby":0,"lba":-37,"lbl":65.8,"lbb":-81.9,"lbm":63.8,"lbw":40,"lfx":0.6,"lfy":16.9,"lfa":84,"lfl":62.4,"lfb":-72.2,"lfm":58.8,"lfw":40}
'''
# ▲数字

# 名前「EatMoveZ」の Z。いつもこの形(姉妹アプリ BuyMemoZ のロゴと同じ図形。Z の輪郭+まん中の斜めの光)。色はブロッコリーの緑(c1)
# アプリの名前と画像カードは index.html の LOGOZ(下で作る)、アニメーションは tools/broccoli.html がこの2行を読む
Z_PATH = "M-14.2 14.0L16.0 14.0L16.0 6.4L-3.0 6.4C-1.7 4.9 -0.4 3.4 0.9 1.9L15.8 -16.3L15.8 -23.1L-13.8 -23.1L-13.8 -15.5L4.9 -15.5C3.5 -14.0 2.2 -12.5 1.0 -11.0L-14.2 7.2Z"
Z_GLINT = "M-13.8 -12.9L-0.3 -2.2L15.8 3.9L2.3 -6.8Z"
Z_BOX = (-14.2, -23.1, 30.2, 37.1)   # 左、上、幅、高さ
# 名前の「EatMove」。Inter 28pt Bold(SIL Open Font License)のまっすぐな字の輪郭を、足もとを軸に右へ10度傾けた形(イタリックの書体は a の形が変わるので使わない)。大文字の高さと足もとは、上の Z と同じ(-23.1〜14)
# 字を変えるときは、ここの3行だけを入れかえる。端末の字は使わないので、どこでも同じ形で出る
NAME_PATH = "M3.21 14L9.75 -23.1L36 -23.1L34.85 -16.6L16.25 -16.6L14.72 -7.91L31.9 -7.91L30.78 -1.56L13.6 -1.56L12 7.5L30.6 7.5L29.45 14ZM41.94 14.47Q39.33 14.47 37.43 13.59Q35.53 12.71 34.66 10.92Q33.8 9.14 34.26 6.51Q34.66 4.24 35.75 2.75Q36.83 1.25 38.44 0.34Q40.04 -0.57 41.99 -1.05Q43.95 -1.54 46.02 -1.74Q48.48 -1.96 49.95 -2.18Q51.42 -2.41 52.13 -2.84Q52.84 -3.28 52.99 -4.13L53.02 -4.28Q53.2 -5.32 52.82 -6.07Q52.45 -6.82 51.56 -7.24Q50.68 -7.66 49.31 -7.66Q47.94 -7.66 46.82 -7.24Q45.7 -6.82 44.95 -6.06Q44.21 -5.3 43.89 -4.3L37.03 -4.55Q37.8 -7.21 39.63 -9.13Q41.46 -11.05 44.21 -12.09Q46.96 -13.14 50.45 -13.14Q53.04 -13.14 55.05 -12.54Q57.06 -11.95 58.36 -10.79Q59.67 -9.63 60.16 -7.94Q60.66 -6.24 60.27 -4.03L57.09 14L49.95 14L50.6 10.27L50.48 10.27Q49.56 11.53 48.35 12.48Q47.13 13.43 45.56 13.95Q43.99 14.47 41.94 14.47ZM44.89 9.34Q46.66 9.34 48.08 8.68Q49.51 8.02 50.4 6.88Q51.3 5.73 51.55 4.31L52.03 1.6Q51.7 1.77 51.11 1.94Q50.53 2.1 49.78 2.25Q49.03 2.4 48.18 2.53Q47.34 2.67 46.49 2.8Q45.19 2.99 44.08 3.41Q42.98 3.82 42.25 4.53Q41.53 5.24 41.34 6.31Q41.18 7.25 41.57 7.94Q41.96 8.62 42.81 8.98Q43.67 9.34 44.89 9.34ZM82.08 -12.64L81.07 -6.89L63.96 -6.89L64.98 -12.64ZM70.6 -19.69L77.97 -19.69L73.46 5.88Q73.23 7.2 73.68 7.74Q74.14 8.27 75.61 8.27Q76.18 8.27 77.03 8.26Q77.88 8.25 78.33 8.22L77.54 13.95Q76.76 14.02 75.55 14.05Q74.33 14.07 73.14 14.07Q68.83 14.07 67.05 12.31Q65.27 10.54 65.91 6.9ZM81.52 14L88.06 -23.1L99.36 -23.1L102.43 -5.87Q102.59 -4.7 102.8 -2.96Q103 -1.21 103.19 0.73Q103.39 2.67 103.53 4.44Q103.68 6.21 103.77 7.43L101.95 7.43Q102.44 6.21 103.21 4.44Q103.98 2.67 104.86 0.74Q105.73 -1.19 106.54 -2.94Q107.35 -4.7 107.93 -5.87L116.97 -23.1L128.27 -23.1L121.73 14L114.21 14L117.32 -3.6Q117.53 -4.85 117.88 -6.58Q118.22 -8.31 118.62 -10.3Q119.02 -12.29 119.43 -14.32Q119.84 -16.35 120.18 -18.17L121 -18.17Q120.11 -16.18 119.13 -14.09Q118.15 -11.99 117.23 -10.02Q116.3 -8.04 115.5 -6.39Q114.7 -4.75 114.13 -3.6L104.77 14L98.52 14L95.3 -3.6Q95.13 -4.72 94.9 -6.38Q94.67 -8.04 94.42 -10Q94.16 -11.97 93.93 -14.07Q93.69 -16.18 93.44 -18.17L94.44 -18.17Q94.12 -16.38 93.81 -14.35Q93.5 -12.32 93.22 -10.33Q92.93 -8.33 92.66 -6.59Q92.39 -4.85 92.17 -3.6L89.06 14ZM139.53 14.6Q135.49 14.6 132.79 12.85Q130.08 11.11 128.95 8Q127.82 4.89 128.55 0.73Q129.29 -3.45 131.52 -6.58Q133.75 -9.7 137.07 -11.45Q140.39 -13.19 144.43 -13.19Q148.46 -13.19 151.17 -11.45Q153.87 -9.7 155 -6.58Q156.13 -3.45 155.39 0.73Q154.66 4.89 152.43 8Q150.2 11.11 146.88 12.85Q143.56 14.6 139.53 14.6ZM140.58 8.65Q142.42 8.65 143.92 7.68Q145.43 6.7 146.48 4.92Q147.52 3.14 147.95 0.73Q148.38 -1.74 147.96 -3.52Q147.54 -5.3 146.38 -6.27Q145.22 -7.24 143.38 -7.24Q141.56 -7.24 140.05 -6.27Q138.53 -5.3 137.48 -3.52Q136.43 -1.74 136 0.73Q135.57 3.14 135.99 4.92Q136.41 6.7 137.59 7.68Q138.76 8.65 140.58 8.65ZM163.96 14L158.8 -12.64L166.54 -12.64L168.62 0.68Q168.97 3.09 169.22 5.51Q169.46 7.92 169.68 10.39L167.98 10.39Q169.07 7.92 170.15 5.51Q171.24 3.09 172.41 0.68L179.09 -12.64L186.76 -12.64L172.2 14ZM196.3 14.6Q192.24 14.6 189.56 12.83Q186.89 11.06 185.81 7.94Q184.73 4.81 185.45 0.73Q186.17 -3.35 188.38 -6.49Q190.59 -9.63 193.83 -11.41Q197.06 -13.19 200.92 -13.19Q203.79 -13.19 205.98 -12.22Q208.18 -11.25 209.59 -9.44Q211 -7.64 211.5 -5.11Q212 -2.58 211.45 0.55L211.1 2.55L187.84 2.55L188.67 -2.13L208.36 -2.13L204.82 -0.99Q205.18 -3.03 204.73 -4.5Q204.28 -5.97 203.11 -6.78Q201.93 -7.59 200.06 -7.59Q198.22 -7.59 196.74 -6.78Q195.27 -5.97 194.29 -4.51Q193.31 -3.06 192.96 -1.06L192.39 2.17Q192.02 4.29 192.49 5.83Q192.97 7.38 194.24 8.21Q195.51 9.05 197.48 9.05Q198.87 9.05 200.05 8.65Q201.23 8.25 202.12 7.49Q203.01 6.73 203.54 5.71L210.19 6.01Q209.22 8.55 207.16 10.48Q205.1 12.41 202.29 13.5Q199.49 14.6 196.3 14.6Z"
NAME_Z = (229.08, 0.36, 1.08)   # Z を置く所(右へ、下へ、大きさ)。大文字と同じ高さだと小さく見えるので、少し大きく。Z は傾けない。e との間は、M と o の間と同じ(4.4)
NAME_BOX = (3.21, -24.59, 243.15, 40.07)   # 名前ぜんたいの 左、上、幅、高さ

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
