#!/usr/bin/env python3
"""会社の公式の商品ページから、栄養成分の表示(数字)だけを集める道具。
   使い方: python3 -I tools/collect_makers.py <控えのフォルダー> <会社の記号> [読むページの上限=200]
   どの会社の、どのページを読むかは データ/元/jp/makers.csv。結果は <控え>/<記号>.json(リポジトリには入れない)。
   食品の表へは書かない。人(か AI)が見て、選んで足す。
   決まり: robots.txt を守る。1秒に1ページより速く読まない。断る会社(403)は読まない。文章や写真は集めない。"""
import csv, html, json, os, re, sys, time, urllib.parse as U, urllib.request as Q, urllib.robotparser as RP
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AGENT = 'Mozilla/5.0 (compatible; food-label-reader)'
Z = str.maketrans('０１２３４５６７８９．％（）：／ｇｋｃａｌｍＬ，～', '0123456789.%():/gkcalmL,~')
NUT = [('kcal', r'(?:エネルギー|熱量|カロリー)'), ('p', r'(?:た[んン]ぱく質|タンパク質|たん白質|蛋白質)'), ('sat', r'飽和脂肪酸'), ('f', r'脂質'), ('c', r'炭水化物'), ('sug', r'糖質'), ('fib', r'食物繊維'), ('salt', r'食塩相当量'), ('ca', r'カルシウム'), ('fe', r'鉄'), ('pot', r'カリウム')]
def text(h):
    h = re.sub(r'(?is)<(script|style|noscript)\b.*?</\1>', ' ', h)
    h = re.sub(r'(?i)<br\s*/?>|</(p|div|li|tr|td|th|dt|dd|h\d)>', '\n', h)
    return re.sub(r'[ \t\u3000\xa0]+', ' ', html.unescape(re.sub(r'<[^>]+>', '', h)).translate(Z))
def labels(t):
    """「○○当たり」の区切りごとに、数字を読む。幅(1~2g)や「未満」は数字にしない"""
    t = re.sub(r'\(\s*糖質\s*/\s*食物繊維\s*\)', '', t)   # 「炭水化物(糖質/食物繊維) 15.1g」の見出しを、糖質の値と読みちがえない
    out = []
    for m in re.finditer(r'(?:エネルギー|熱量|カロリー)[^\d]{0,30}?(\d[\d,]*(?:\.\d+)?) *kcal', t):
        a = t[max(0, m.start() - 160):m.start()]; b = t[m.start():m.start() + 700]
        nx = re.search(r'(?:エネルギー|熱量)', b[m.end() - m.start():]); b = b[:m.end() - m.start() + nx.start()] if nx else b
        per = re.findall(r'[^\n]{0,40}(?:当り|当たり|あたり)[^\n]{0,30}', a); v = {}
        for k, w in NUT:
            x = re.search(w + r'(?!酸)[^\d\n]{0,14}\n?[^\d\n]{0,14}\n?\s*(\d[\d,]*(?:\.\d+)?)(?!\s*(?:\d|[~〜-]\s*\d))\s*(kcal|mg|g|µg|μg)', b)
            if x: v[k] = float(x[1].replace(',', '')); u = x[2]; v[k] = round(v[k] / 1000, 4) if k == 'salt' and u == 'mg' else v[k]
        if {'p', 'f', 'c'} <= set(v): out.append({'per': (per[-1].strip() if per else ''), 'v': v})
    return out
def koikeya(t, u):
    """湖池屋:1ページに何品も並び、「内容量・(○○当たり)・数字5つ」の表。名前は「内容量:」のすぐ前の行から取る"""
    L = [x.strip() for x in t.split('\n') if x.strip()]; out = []; name = ''
    for i, x in enumerate(L):
        if x == (L[i - 1] if i else '') and not re.search(r'\d', x): name = x   # 名前は2回続けて出る
        if re.fullmatch(r'.*\(.*(当たり|当り|あたり)\)', x) and i + 5 < len(L):
            z = [re.fullmatch(r'([\d.,]+)(kcal|g)', y) for y in L[i + 1:i + 6]]
            if all(z): out.append({'url': u, 'name': [name], 'size': [x.split('(')[0]], 'labels': [{'per': x[x.rindex('(') + 1:-1], 'v': dict(zip(('kcal', 'p', 'f', 'c', 'salt'), (float(m[1].replace(',', '')) for m in z)))}]})
    return out
def maruchan(get, start):
    """東洋水産:商品の一覧は、ページが使っている /products/api/ の返事(JSON)で読む"""
    out = []
    for c in ('instant-cupnoodles', 'instant-noodles', 'soup', 'chilled-noodles', 'frozen-food', 'cooked-rice'):
        for r in json.loads(get(start + 'api/searchproduct/?category=' + c))['output']:
            t = '\n'.join(f"{x['name'].strip()} {x['amount']}{x['unit']}" for x in r['list_nutorition'] if x['amount'])
            L = labels((r['unit_quantity'] + '\n' + t).translate(Z))
            if L: out.append({'url': 'https://www.maruchan.co.jp' + r['link_pc'] if str(r.get('link_pc', '')).startswith('/') else r.get('link_pc') or start, 'name': [r['product_name']], 'size': [r['product_amount'] or ''], 'labels': L})
        time.sleep(1)
    return out
def main():
    out, key = sys.argv[1:3]; cap = int(sys.argv[3]) if len(sys.argv) > 3 else 200
    m = next(r for r in csv.DictReader(open(ROOT + '/データ/元/jp/makers.csv', encoding='utf-8-sig')) if r['記号'] == key)
    if '断る' in m['状態']: sys.exit(m['会社'] + ' は自動の読みこみを断っているので読まない')
    os.makedirs(out, exist_ok=True); start = m['はじめのページ']; host = U.urlsplit(start).netloc
    def get(u):
        r = Q.urlopen(Q.Request(U.quote(u, safe=':/?&=%#+,;@~()'), headers={'User-Agent': AGENT}), timeout=20); b = r.read(20_000_000); cs = r.headers.get_content_charset() or (re.search(rb'charset=["\']?([\w-]+)', b[:3000]) or [0, b'utf-8'])[1].decode()
        return b.decode(cs, 'replace')
    rp = RP.RobotFileParser()
    try: rp.parse(get(f'https://{host}/robots.txt').splitlines())
    except Exception: rp.parse([])
    if key == 'maruchan':
        got = maruchan(get, start); json.dump(got, open(f'{out}/{key}.json', 'w'), ensure_ascii=False, indent=0); return print(f'{key}: 栄養成分のある商品 {len(got)}')
    walk, item = (re.compile('^' + m[k] + '$') if m[k] else None for k in ('たどるページ', '商品のページ'))
    seen, lists, items, got, n, bad = {start}, [start], [], [], 0, 0
    while (lists or items) and n < cap and bad < 8:
        u = items.pop(0) if items and (not lists or len(items) > 25) else lists.pop(0)
        if not rp.can_fetch(AGENT, u): continue
        t0 = time.time(); n += 1
        try: h = get(u); bad = 0
        except Exception as e:
            bad += 1; print(key, 'x', u, str(e)[:60], file=sys.stderr); time.sleep(1); continue
        for a in re.findall(r'href=["\']([^"\'#]+)', h):
            v = U.urljoin(u, html.unescape(a).strip()); s = U.urlsplit(v)
            if s.netloc != host or v in seen: continue
            p = s.path + ('?' + s.query if s.query else '')
            if item and item.match(p): seen.add(v); items.append(v)
            elif walk and walk.match(p): seen.add(v); lists.append(v)
        t = text(h); L = labels(t)
        if key == 'koikeya': got += koikeya(t, u); L = []
        if L:
            name = [re.sub(r'\s+', ' ', text(x)).strip() for x in re.findall(r'(?is)<h1[^>]*>(.*?)</h1>', h)] + [re.sub(r'\s+', ' ', text(x)).strip() for x in re.findall(r'(?is)<title[^>]*>(.*?)</title>', h)[:1]]
            got.append({'url': u, 'name': [x for x in name if x], 'size': re.findall(r'(?:内容量|規格)[^\n]{0,4}\n?[^\n]{0,40}', t)[:2], 'labels': L})
        time.sleep(max(0, 1 - (time.time() - t0)))
    json.dump(got, open(f'{out}/{key}.json', 'w'), ensure_ascii=False, indent=0)
    print(f'{key}: {n}ページ読み、栄養成分のあるページ {len(got)}。残り 一覧{len(lists)} 商品{len(items)}')
if __name__ == '__main__': main()
