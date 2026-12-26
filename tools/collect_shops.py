#!/usr/bin/env python3
"""外食・コンビニ・パンなど、1つの表(ページかPDF)に全部の品が並ぶ会社の、栄養成分の数字を集める道具。
   使い方: python3 -I tools/collect_shops.py <控えのフォルダー> <会社の記号>
   読む所は データ/元/jp/makers.csv の「はじめのページ」(2つ以上なら ; で区切る)。結果の形は collect_makers.py と同じで、
   続きも同じ(add_maker_foods.py で選んで足す)。PDF には pypdf が要る(無ければ PYPDF に置き場所を書く)。
   決まり: robots.txt を守る。1秒に1ページ。断る会社は読まない。文章や写真は集めない。"""
import csv, glob, html, io, json, os, re, runpy, sys, time, unicodedata, urllib.parse as U, urllib.request as Q, urllib.robotparser as RP
HERE = os.path.dirname(os.path.abspath(__file__)); CM = runpy.run_path(os.path.join(HERE, 'collect_makers.py')); AGENT, ROOT, plain = CM['AGENT'], CM['ROOT'], CM['text']
nk = lambda s: re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', s)).strip()
cells = lambda tr: [nk(plain(x)) for x in re.findall(r'(?s)<t[dh][^>]*>(.*?)</t[dh]>', tr)]
def num(s):
    m = re.fullmatch(r'(\d[\d,]*(?:\.\d+)?)\s*(?:kcal|mg|g)?', s.strip()); return float(m[1].replace(',', '')) if m else None
def item(u, name, keys, vals, per='1食当たり'):
    v = {k: num(x) for k, x in zip(keys, vals)}; v = {k: x for k, x in v.items() if x is not None and k != '-'}
    return {'url': u, 'name': [name], 'size': [], 'labels': [{'per': per, 'v': v}]} if name and {'kcal', 'p', 'f', 'c'} <= set(v) else None
PFC = ('kcal', 'p', 'f', 'c', 'salt')
def ringer(u, h):
    for tr in re.findall(r'(?s)<tr class="menu-elem">(.*?)</tr>', h):
        c = cells(tr); yield item(u, c[0], ('kcal', 'salt', 'p', 'f', 'c'), c[1:6])
def fujipan(u, h):
    for b in re.split(r'<div class="item ', h)[1:]:
        n = re.search(r'(?s)<h2>(.*?)</h2>', b); p = re.search(r'栄養成分表示(?:<[^>]*>)*\s*[（(](.*?)[）)]', b); t = re.search(r'(?s)<tr>\s*(<td>.*?)</tr>', b)
        if n and p and t: yield item(u, nk(plain(n[1].replace('<span>', ' '))), PFC + ('sat',), cells(t[1])[:6], nk(p[1]))
def nippon(u, h):
    name = ''
    for tr in re.findall(r'(?s)<tr>(.*?)</tr>', re.sub(r'(?s)<!--.*?-->', '', h)):
        c = cells(tr); i = next((i for i, x in enumerate(c[:3]) if re.search('当たり|あたり|当り', x)), None)
        if i is None: continue
        name = c[0].replace('®', '') if i else name; yield item(u, name, PFC, c[i + 1:i + 6], c[i])
def family(u, h):
    L = [nk(x) for x in plain(h).split('\n') if x.strip()]
    for i, x in enumerate(L):                       # 品名は「対象地域」のすぐ前の行。数字5つは、見出し5つのあと
        if not x.startswith('対象地域') or not i: continue
        z = re.search(r'食塩相当量 ?\(g\) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)(?: |$)', ' '.join(L[i:i + 30]).split('アレルゲン')[0])
        if z: yield item(u, L[i - 1], PFC, z.groups())
def subway(u, h):
    t = nk(plain(h)); n = re.search(r'(?s)<h1[^>]*>(.*?)</h1>', h); i = t.find('栄養情報')
    m = re.search(r'エネルギー たんぱく質 ([\d,.]+)kcal ([\d.]+)g 脂質 炭水化物 ([\d.]+)g ([\d.]+)g ナトリウム 食塩相当量 \S+ ([\d.]+)g', t[i:]) if i > 0 else None
    if n and m: yield item(u, nk(plain(n[1])), PFC, m.groups())
def pasco(u, h):
    for tr in re.findall(r'(?s)<tr>(.*?)</tr>', h):
        c = cells(tr)
        if len(c) == 12 and '当たり' in c[1]: yield item(u, c[0], ('kcal', 'p', 'f', 'c', 'sug', 'fib', 'salt', 'sat'), c[2:10], c[1])
def cards(cut, nm, more):
    """1ページに何品も並ぶ会社: 1品ずつに切り、名前と「エネルギー:○kcal」の並びを読む"""
    def go(u, h):
        for b in re.split(cut, h)[1:]:
            n = re.search(nm, b); L = CM['labels'](plain(b))
            if n and L: L[0]['per'] = L[0]['per'] or '1個当たり'; yield {'url': u, 'name': [nk(more + plain(n[1]).replace('\n', ''))], 'size': [], 'labels': L[:1]}
    return go
def vie(u, pages):
    """ヴィ・ド・フランス: 品名のあとに、アレルギーの○と材料が続く。五十音の見出し(ア)も外す"""
    for x in rows(u, pages):
        if x: x['name'] = [re.sub(r'^[ア-ン] ', '', re.split(r' ○', x['name'][0])[0])]; yield x
def pdf(b):
    try: import pypdf
    except ImportError: sys.path += [os.environ.get('PYPDF', '')] + glob.glob(os.path.expanduser('~/Library/Python/*/lib/python/site-packages')); import pypdf
    return [[re.sub(r' {2,}', '  ', l).strip() for l in p.extract_text(extraction_mode='layout').split('\n') if l.strip()] for p in pypdf.PdfReader(io.BytesIO(b)).pages]
N1 = r'(\d[\d,]*(?:\.\d+)?)'
def rows(u, pages):
    """「品名 数字 数字 数字 数字 数字」の行。数字が7つなら糖質と食物繊維が間に入る"""
    for ls in pages:
        for l in ls:
            m = re.match(r'(?:\S {2})?(.*?\S)\s{2,}' + N1 + r'((?:\s{2,}' + N1[1:-1].join(('(?:', ')')) + r'){4,6})(?=\s|$)', l)
            if not m: continue
            x = [m[2]] + m[3].split(); yield item(u, nk(m[1]), PFC if len(x) == 5 else ('kcal', 'p', 'f', 'c', 'sug', 'fib', 'salt') if len(x) == 7 else ('kcal', 'p', 'f', 'c', '-', 'salt'), x)
SIZE = ['ミニ', '小盛', 'ごはん少なめ', '並盛', '中盛', '大盛', '特盛', 'メガ', '2倍盛', '3倍盛', '4倍盛', '5倍盛']
def gyudon(u, pages):
    """牛丼の表: 大きさごとの行が続き、品名はその中のどこか1行にある。大きさが戻ったら次の品。品名が1つに決まらない組は捨てて知らせる"""
    for ls in pages:
        G = [[]]; last = -1
        for l in ls:
            m = re.search(r'^(.*?)\s*' + r'\s{2,}'.join([N1] * 5) + '$', '  ' + l)
            if not m: G[-1].append(('名', nk(l))) if not re.search(r'\(g\)|カテゴリー|●|※|更新日|について|メニュー|一覧', l) and len(nk(l)) > 1 else None; continue
            w = [nk(x) for x in re.split(r'\s{2,}', m[1]) if x.strip()]; s = next((x for x in w if x in SIZE), ''); w = [x for x in w if x != s and len(x) > 1]; r = SIZE.index(s) if s else -1
            if r <= last or r < 0: G.append([])
            last = r if s else 99
            G[-1].append(('行', s, list(m.groups()[1:]))); G[-1] += [('名', x) for x in w]
        for g in G:
            n = list(dict.fromkeys(x[1] for x in g if x[0] == '名'))
            if len(n) != 1:
                if any(x[0] == '行' for x in g): print('品名が決まらない:', n, [x[2][0] for x in g if x[0] == '行'], file=sys.stderr)
                continue
            for x in g:
                if x[0] == '行': yield item(u, (n[0] + ' ' + x[1]).strip(), PFC, x[2])
READ = {'ringer': ringer, 'fujipan': fujipan, 'nippon': nippon, 'family': family, 'subway': subway, 'pasco': pasco, 'misdo': rows, 'ichibanya': rows, 'freshness': rows, 'matsuya': rows, 'sukiya': gyudon, 'nakau': gyudon, 'matsunoya': rows, 'vie': vie,
        'saintgermain': cards(r'<div class="menu_pack">', r'(?s)<div class="menu_name\w*"[^>]*>(.*?)</div>', ''), 'danone': cards(r'modal_products__header pc-only"', r'(?s)__title"[^>]*>(.*?)</h3>', 'オイコス ')}
PDFS = (rows, gyudon, vie)   # PDF の表を読む物。入口が PDF の並ぶページなら、そこは読みとばして、中の PDF へ進む
def main():
    out, key = sys.argv[1:3]; m = next(r for r in csv.DictReader(open(ROOT + '/データ/元/jp/makers.csv', encoding='utf-8-sig')) if r['記号'] == key)
    if '断る' in m['状態']: sys.exit(m['会社'] + ' は自動の読みこみを断っているので読まない')
    def get(u): return Q.urlopen(Q.Request(U.quote(u, safe=':/?&=%#+,;@~()'), headers={'User-Agent': AGENT}), timeout=40).read(30_000_000)
    todo = m['はじめのページ'].split(';'); got = []; seen = set(todo); rp = {}
    while todo:
        u = todo.pop(0); host = U.urlsplit(u).netloc
        if host not in rp:
            rp[host] = RP.RobotFileParser()
            try: rp[host].parse(get(f'https://{host}/robots.txt').decode('utf-8', 'replace').splitlines())
            except Exception: rp[host].parse([])
        if not rp[host].can_fetch(AGENT, u): print('読まない(robots.txt)', u); continue
        b = get(u); h = '' if b[:4] == b'%PDF' else b.decode('utf-8', 'replace')
        if not (h and READ[key] in PDFS): got += [x for x in READ[key](u, h or pdf(b)) if x]
        if m['商品のページ']:
            for a in re.findall(r'href="([^"#]+)"', h):
                v = U.urljoin(u, html.unescape(a)); s = U.urlsplit(v)
                if s.netloc == host and v not in seen and re.fullmatch(m['商品のページ'], s.path): seen.add(v); todo.append(v)
        time.sleep(1)
    one = {json.dumps([x['name'], x['labels']], ensure_ascii=False): x for x in got}.values()
    os.makedirs(out, exist_ok=True); json.dump(list(one), open(f'{out}/{key}.json', 'w'), ensure_ascii=False, indent=0); print(f'{key}: 栄養成分のある品 {len(one)}')
if __name__ == '__main__': main()
