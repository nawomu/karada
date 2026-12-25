#!/usr/bin/env python3
"""EatMoveZ のロゴとアイコンの元(ここ1か所)。
  python3 tools/build_icons.py          … icon-512.png / icon-192.png / apple-touch-icon.png と logo.svg、
                                          index.html の中のロゴ(▼表から作る:LOGO と、タブの印 favicon)を作り直す
  python3 tools/build_icons.py --check  … logo.svg と index.html の中のロゴが、ここと同じかを比べる(書きかえない)
形:黒い地に、青緑の輪(動いた分)と青の弧(食べた分)、まん中に白い Z。
Z は姉妹アプリ BuyMemoZ のロゴと同じ図形(Inter Display ExtraBold の Z の輪郭+斜めの光)。
外の道具は使わない(Python だけで PNG を書く)。"""
import math, re, struct, sys, urllib.parse, zlib, os
BG, TEAL, BLUE, WHITE = (12, 14, 13), (53, 184, 166), (79, 168, 232), (255, 255, 255)   # 緑=動いた分(--move)、青=食べた分(--food)。index.html の色と同じでないとテストが落ちる
R, W = 152, 64                    # 輪の半径と太さ(512 の枠で)
ARC = (-90, 30)                   # 青の弧の始まりと終わり(度。上が -90、時計回り)
Z_SCALE = 4.2
Z_PATH = "M-14.2 14.0L16.0 14.0L16.0 6.4L-3.0 6.4C-1.7 4.9 -0.4 3.4 0.9 1.9L15.8 -16.3L15.8 -23.1L-13.8 -23.1L-13.8 -15.5L4.9 -15.5C3.5 -14.0 2.2 -12.5 1.0 -11.0L-14.2 7.2Z"
GLINT = [(-13.8, -12.9), (-0.3, -2.2), (15.8, 3.9), (2.3, -6.8)]
Z_CENTER = (1.0, -4.5)

def z_points():
    pts, cur = [], None
    for cmd, body in re.findall(r"([MLC])([^MLCZ]*)", Z_PATH):
        n = [float(x) for x in body.split()]
        if cmd in "ML": cur = (n[0], n[1]); pts.append(cur)
        else:
            p0, p1, p2, p3 = cur, (n[0], n[1]), (n[2], n[3]), (n[4], n[5])
            for i in range(1, 9):
                t = i / 8; u = 1 - t
                pts.append(tuple(u**3*p0[k] + 3*u*u*t*p1[k] + 3*u*t*t*p2[k] + t**3*p3[k] for k in (0, 1)))
            cur = p3
    return pts
def place(p): return (256 + Z_SCALE * (p[0] - Z_CENTER[0]), 256 + Z_SCALE * (p[1] - Z_CENTER[1]))
ZP, GP = [place(p) for p in z_points()], [place(p) for p in GLINT]
def inside(poly, x, y):
    c = False; j = len(poly) - 1
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
        j = i
    return c
ZB = (min(p[0] for p in ZP + GP), min(p[1] for p in ZP + GP), max(p[0] for p in ZP + GP), max(p[1] for p in ZP + GP))
CAPS = [(256 + R * math.cos(math.radians(a)), 256 + R * math.sin(math.radians(a))) for a in ARC]
def color(x, y):                  # 512 の枠での1点の色
    if ZB[0] <= x <= ZB[2] and ZB[1] <= y <= ZB[3] and (inside(ZP, x, y) or inside(GP, x, y)): return WHITE
    dx, dy = x - 256, y - 256; r = math.hypot(dx, dy)
    if abs(r - R) <= W / 2:
        a = math.degrees(math.atan2(dy, dx))
        if ARC[0] <= a <= ARC[1]: return BLUE
    for cx, cy in CAPS:
        if math.hypot(x - cx, y - cy) <= W / 2: return BLUE
    return TEAL if abs(r - R) <= W / 2 else BG
def render(size, ss=3):
    rows = []
    for py in range(size):
        row = bytearray()
        for px in range(size):
            acc = [0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    c = color((px + (sx + .5) / ss) * 512 / size, (py + (sy + .5) / ss) * 512 / size)
                    acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]
            row += bytes(v // (ss * ss) for v in acc)
        rows.append(b"\0" + bytes(row))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
hexc = lambda c: "#%02X%02X%02X" % c
def mark():                       # 輪と Z(地の色はのせない)
    pt = lambda ps: " ".join("%.1f,%.1f" % p for p in ps)
    return (f'<circle cx="256" cy="256" r="{R}" fill="none" stroke="{hexc(TEAL)}" stroke-width="{W}"/>'
            f'<path d="M{CAPS[0][0]:.1f} {CAPS[0][1]:.1f}A{R} {R} 0 0 1 {CAPS[1][0]:.1f} {CAPS[1][1]:.1f}" fill="none" stroke="{hexc(BLUE)}" stroke-width="{W}" stroke-linecap="round"/>'
            f'<polygon points="{pt(ZP)}" fill="{hexc(WHITE)}"/><polygon points="{pt(GP)}" fill="{hexc(WHITE)}"/>')
NS = 'xmlns="http://www.w3.org/2000/svg"'
def svg(): return f'<svg {NS} viewBox="0 0 512 512"><rect width="512" height="512" fill="{hexc(BG)}"/>{mark()}</svg>\n'
def app_svg():                    # アプリの中で使う形:地なしで、輪の外まで切りつめる
    o = R + W // 2; n = 2 * o
    return f'<svg {NS} viewBox="{256 - o} {256 - o} {n} {n}" width="{n}" height="{n}">{mark()}</svg>'
def favicon():
    s = f'<svg {NS} viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="{hexc(BG)}"/>{mark()}</svg>'
    return '<link rel="icon" href="data:image/svg+xml,' + urllib.parse.quote(s, safe=" =:/,.-") + '">'
def app_html(html):               # index.html の中のロゴを入れかえた文。印が無ければ止まる
    block = ("// ▼表から作る:LOGO (ここは自動で作る。手で直さない。直すのは tools/build_icons.py。直したら python3 tools/build_icons.py)\n"
             f"const LOGO='{app_svg()}';\n// ▲表から作る:LOGO")
    for pat, new in ((r"// ▼表から作る:LOGO[\s\S]*?// ▲表から作る:LOGO", block), (r'<link rel="icon" href="[^"]*">', favicon())):
        html, n = re.subn(pat, lambda m: new, html)
        if n != 1: sys.exit(f"index.html に、ロゴを入れる所が {n} か所あります(1か所のはず): {pat}")
    return html
if __name__ == "__main__":
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    read = lambda p: open(os.path.join(root, p), encoding="utf-8", newline="").read()
    write = lambda p, s: open(os.path.join(root, p), "w", encoding="utf-8", newline="").write(s)
    html = app_html(read("index.html"))
    if "--check" in sys.argv:
        bad = [p for p, want in (("logo.svg", svg()), ("index.html", html)) if read(p) != want]
        if bad: sys.exit("ロゴが元と違います: " + "、".join(bad) + "(python3 tools/build_icons.py で作り直す)")
        print("ロゴは元と同じです"); sys.exit()
    for name, size in (("icon-512.png", 512), ("icon-192.png", 192), ("apple-touch-icon.png", 180)):
        open(os.path.join(root, name), "wb").write(render(size)); print("wrote", name)
    write("logo.svg", svg()); print("wrote logo.svg")
    write("index.html", html); print("wrote index.html(ロゴ)")
