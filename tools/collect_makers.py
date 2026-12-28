#!/usr/bin/env python3
"""会社の公式の商品ページから、栄養成分の表示(数字)だけを集める道具。
   使い方: python3 -I tools/collect_makers.py <控えのフォルダー> <会社の記号> [読むページの上限=200]
   どの会社の、どのページを読むかは データ/元/jp/makers.csv。結果は <控え>/<記号>.json(リポジトリには入れない)。
   食品の表へは書かない。人(か AI)が見て、選んで足す。
   決まり: robots.txt を守る。1秒に1ページより速く読まない。断る会社(403)は読まない。文章や写真は集めない。"""
import csv, gzip, html, json, os, re, sys, time, urllib.parse as U, urllib.request as Q, urllib.robotparser as RP
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AGENT = 'Mozilla/5.0 (compatible; food-label-reader)'
Z = str.maketrans('０１２３４５６７８９．％（）：／ｇｋｃａｌｍＬ，～', '0123456789.%():/gkcalmL,~')
NUT = [('kcal', r'(?:エネルギー|熱量|カロリー)'), ('p', r'(?:た[んン]ぱく質|タンパク質|たん白質|蛋白質)'), ('sat', r'飽和脂肪酸'), ('f', r'脂質'), ('c', r'炭水化物'), ('sug', r'糖質'), ('fib', r'食物繊維'), ('salt', r'食塩相当量'), ('ca', r'カルシウム'), ('fe', r'鉄'), ('pot', r'カリウム')]
def text(h):
    h = re.sub(r'(?is)<(script|style|noscript)\b.*?</\1>', ' ', h)
    h = re.sub(r'(?i)<br\s*/?>|</(p|div|li|tr|td|th|dt|dd|h\d)>', '\n', h)
    return re.sub(r' ?\n[ \n]*', '\n', re.sub(r'[ \t\r\u3000\xa0]+', ' ', html.unescape(re.sub(r'<[^>]+>', '', h)).translate(Z)))
def labels(t):
    """「○○当たり」の区切りごとに、数字を読む。幅(1~2g)や「未満」は数字にしない"""
    t = re.sub(r'\(\s*糖質\s*/\s*食物繊維\s*\)', '', t)   # 「炭水化物(糖質/食物繊維) 15.1g」の見出しを、糖質の値と読みちがえない
    t = re.sub(r'脂 +質', '脂質', re.sub(r'(?i)kcal', 'kcal', t))   # 「Kcal」と大文字、「脂 質」と空白の会社がある
    t = re.sub(r'\n(?=当た?り|あたり)', '', t)              # 「90g」と「当たり」が別の行の会社がある
    t = re.sub(r'\n?\((kcal|mg|g)\)\n(\d[\d,.]*)(?=\n|$)', r' \2\1', t)   # 「たんぱく質(g)」と「14.7」が別の行の会社がある
    out = []
    for m in re.finditer(r'(?:エネルギー|熱量|カロリー)[^\d]{0,30}?(\d[\d,]*(?:\.\d+)?)\.? *kcal', t):
        a = t[max(0, m.start() - 160):m.start()]; b = t[m.start():m.start() + 700]
        nx = re.search(r'(?:エネルギー|熱量)', b[m.end() - m.start():]); b = b[:m.end() - m.start() + nx.start()] if nx else b
        per = re.findall(r'[^\n]{0,40}(?:当り|当たり|あたり)[^\n]{0,30}', a); v = {}
        for k, w in NUT:
            x = re.search(w + r'(?!酸)[^\d\n]{0,14}\n?[^\d\n]{0,14}\n?\s*(\d[\d,]*(?:\.\d+)?)(?!\s*(?:\d|[~〜-]\s*\d))\s*(kcal|mg|g|µg|μg)', b)
            if x: v[k] = float(x[1].replace(',', '')); u = x[2]; v[k] = round(v[k] / 1000, 4) if k == 'salt' and u == 'mg' else v[k]
        if 'c' not in v and {'sug', 'fib'} <= set(v): v['c'] = round(v['sug'] + v['fib'], 2)   # 炭水化物は、糖質と食物繊維の合計(大戸屋)
        if not per: per = re.findall(r'表示単位[:：]\s*([^】\n]+)', b) or re.findall(r'[^\n]{0,30}\d(?:g|ml)\)?(?:当り|当たり|あたり)(?=\n\s*(?:生産工場|主な原材料))', b)   # 伊藤園・マルハニチロは、基準が数字の後ろにある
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
def myojo(get, start):
    """明星食品:商品の一覧は、ページが使っている /api/ の返事(JSON)で読む。中身は1品ずつのページから"""
    ids, page = [], 1
    while True:
        r = json.loads(get(U.urljoin(start, f'/api/v1.1/ja_jp/products/list?company=myojofoods&is_official=true&page={page}')))['products']; ids += [x['id'] for x in r]; time.sleep(1)
        if len(r) < 100: return [U.urljoin(start, f'/products/items/{i}/') for i in dict.fromkeys(ids)]
        page += 1
# 1ページに何品も並ぶ会社: 記号 → (1品ずつに切る所, 名前の所, 「○○当たり」が品ごとに無い時の基準)
MANY = {
    'dydo': (r'<li class="products-nutrition-list-item', r'(?s)_top.*?<div class="_body">(.*?)</div>', ''),
    'takara': (r'<tr\b', r'(?s)商品名</span>\s*<span class="value">(.*?)</span>', '100mlあたり'),
    'asahibeer': (r'<tr\b', r'(?s)<td class="name">\s*<p>(.*?)</p>', '100ml当たり'),
    'cocacola': (r'<h3 class="cmp-title__text">', r'(?s)^(.*?)</h3>', ''),
    'orion': (r'<tr\b', r'(?s)<td scope="row">(.*?)</td>', '100ml当たり'),
    'kirinsoft': (r'<tr\b', r'(?s)<t[hd][^>]*>(.*?)</t[hd]>', ''),
    'iwatsuka': (r'<html', r'(?s)<title>(.*?)</title>', '100g当り'),
    'hoppy': (r'<tr\b', r'(?s)<t[hd][^>]*>(.*?)</t[hd]>', '100mlあたり'),
}
def ritz(h, u):
    """モンデリーズ:1ページに何品も並ぶ。箱ごとに切って、名前・内容量・最初の表示を読む"""
    one = lambda x: re.sub(r'\s+', ' ', text(x)).strip(); out = []
    cut, nm = (r'(?=<h4>)', r'(?s)<h4>(.*?)</h4>') if 'ritz' in u else (r'<div class="block_(?=\w+">)', r'(?s)<h3>(.*?)</h3>')
    for b in re.split(cut, h)[1:]:
        n = re.search(nm, b); L = labels(text(b.split('JANコード')[0])); z = re.search(r'(?s)<dt>内容量</dt>\s*<dd>(.*?)</dd>', b)
        if n and L: out.append({'url': u, 'name': [one(n[1])], 'size': ['内容量 ' + one(z[1])] if z else [], 'labels': L[:1]})
    return out
def itomen(t):
    """イトメン:単位の g が抜けた値がある。つゆ付きの食塩は、最初の値(1人前)"""
    i = t.find('栄養成分表')
    if i < 0: return []
    b = t[i:].split('原材料名')[0]; per = re.search(r'栄養成分表[^\n]*\n([^\n]*(?:当り|当たり|あたり))', b); v = {}
    for k, w, g in (('kcal', 'エネルギー', r' *(?i:kcal)'), ('p', 'た[んン]ぱく質', r' *g?(?=\n|$| )'), ('f', '脂質', r' *g?(?=\n|$| )'), ('c', '炭水化物', r' *g?(?=\n|$| )'), ('salt', '食塩相当量', r' *g')):
        x = re.search(w + r'\n(?:[^\d\n]*?|1人前あたり)(\d+(?:\.\d+)?)' + g, b)
        if x: v[k] = float(x[1])
    return [{'per': per[1] if per else '', 'v': v}] if {'kcal', 'p', 'f', 'c'} <= set(v) else []
ORION = [('kcal', 4), ('p', 5), ('f', 6), ('c', 7), ('sug', 8), ('fib', 9), ('salt', 10)]
def num(s, u):
    """1つの数字だけを読む。幅(0~0.2g)と「未満」は数字にしない"""
    m = re.fullmatch(r'\s*約?(\d[\d,]*(?:\.\d+)?)\s*' + u + r'\s*', s); return float(m[1].replace(',', '')) if m else None
def many(key, h, u):
    """一覧の1品ずつを読む。お酒は純アルコール(g)も(書いていなければ 度数×0.8。どの会社も同じ計算)"""
    cut, nm, base = MANY[key]; out = []
    for b in re.split(cut, h)[1:]:
        m = re.search(nm, b)
        if not m: continue
        name = re.sub(r'\s+', ' ', text(m[1]).replace('\n', ' ')).strip(); v = {}; per = base; size = []; one = 0
        if key in ('orion', 'hoppy'):
            c = [text(x).strip() for x in re.findall(r'(?s)<t[dh][^>]*>(.*?)</t[dh]>', b)]
            if len(c) < 6: continue
            v = {k: num(c[i], '') for k, i in (ORION if key == 'orion' else [('kcal', 2), ('p', 3), ('f', 4), ('sug', 5)]) if i < len(c)}
            abv = num(c[3 if key == 'orion' else 1], '%?')
        elif key == 'kirinsoft':
            c = [text(x).strip() for x in re.findall(r'(?s)<t[dh][^>]*>(.*?)</t[dh]>', b)]
            if len(c) < 12 or '当たり' not in c[3]: continue
            v = {k: num(c[i], '') for k, i in (('kcal', 4), ('p', 5), ('f', 6), ('c', 7), ('sug', 8), ('fib', 10), ('salt', 11))}; per = c[3]; abv = None
        elif key == 'iwatsuka':                 # 「1個包装当り」と「100g当り」の2列。数字が細かく切れている
            t = text(b); i = t.find('栄養成分表示'); t = re.sub(r'\n', ' ', t[i:i + 500]); t = re.sub(r'(\d) \. ?', r'\1.', t); t = re.sub(r'(\d) (?=\.\d)', r'\1', t); abv = None
            if i < 0 or '100g当' not in t: continue
            for k, w in NUT:
                x = re.search(w + r'\s*(\d[\d.]*)\s*(?:kcal|g)\s*(\d[\d.]*)\s*(?:kcal|g)', t)
                if x: v[k] = float(x[2].rstrip('.')); one = float(x[1].rstrip('.')) if k == 'kcal' else one
            if v.get('kcal'): size = [f"1個包装 約{one / v['kcal'] * 100:.3g}g(kcal から計算)"]
        elif key == 'asahibeer':
            c = {k: text(x).strip() for k, x in re.findall(r'(?s)<td class="(\w+)">(.*?)</td>', b)}
            v = {k: num(c.get(w, ''), 'kcal' if k == 'kcal' else 'g') for k, w in (('kcal', 'energy'), ('p', 'protein'), ('f', 'fat'), ('c', 'carb'), ('sug', 'sugar'), ('fib', 'fiber'), ('salt', 'salt'), ('alc', 'alcohol_g'))}
            abv = num(c.get('alcohol', ''), '%')
        else:
            t = re.sub(r'\((kcal|g|mg)\)\n?\s*(\d[\d.]*)(?![\d.]|\s*[~〜-])', r' \2\1', text(b)); abv = None
            for k, w in NUT:
                x = re.search(w + r'\s*:?\s*(\d[\d,]*(?:\.\d+)?)(?!\s*(?:\d|[~〜]))\s*(kcal|mg|g)', t)
                if x: v[k] = float(x[1].replace(',', '')) / (1000 if k == 'salt' and x[2] == 'mg' else 1)
            x = re.search(r'アルコール分\s*(\d+(?:\.\d+)?)\s*%', t); abv = float(x[1]) if x else None
            x = re.search(r'[^\n]*(?:当たり|あたり)', t); per = x[0].strip() if x and not base else base
        v = {k: x for k, x in v.items() if x is not None}
        if abv is not None and 'alc' not in v: v['alc'] = round(abv * .8, 2)
        if 'kcal' in v and ('c' in v or 'sug' in v): out.append({'url': u, 'name': [name], 'size': size, 'labels': [{'per': per, 'v': v}]})
    return out
def main():
    out, key = sys.argv[1:3]; cap = int(sys.argv[3]) if len(sys.argv) > 3 else 200
    m = next(r for r in csv.DictReader(open(ROOT + '/データ/元/jp/makers.csv', encoding='utf-8-sig')) if r['記号'] == key)
    if '断る' in m['状態']: sys.exit(m['会社'] + ' は自動の読みこみを断っているので読まない')
    os.makedirs(out, exist_ok=True); starts = m['はじめのページ'].split(';'); start = starts[0]; host = U.urlsplit(start).netloc
    def get(u):
        r = Q.urlopen(Q.Request(U.quote(u, safe=':/?&=%#+,;@~()'), headers={'User-Agent': AGENT}), timeout=20); b = r.read(20_000_000); b = gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b; cs = r.headers.get_content_charset() or (re.search(rb'charset=["\']?([\w-]+)', b[:3000]) or [0, b'utf-8'])[1].decode()
        try: return b.decode(cs)
        except UnicodeDecodeError: pass
        try: return b.decode('cp932')   # 文字の種類が書いていない古いページ
        except UnicodeDecodeError: return b.decode(cs, 'replace')
    rp = RP.RobotFileParser()
    try: rp.parse(get(f'https://{host}/robots.txt').splitlines())
    except Exception: rp.parse([])
    if key == 'maruchan':
        got = maruchan(get, start); json.dump(got, open(f'{out}/{key}.json', 'w'), ensure_ascii=False, indent=0); return print(f'{key}: 栄養成分のある商品 {len(got)}')
    more = myojo(get, start) if key == 'myojo' else []
    walk, item = (re.compile('^' + m[k] + '$') if m[k] else None for k in ('たどるページ', '商品のページ'))
    seen, lists, items, got, n, bad = set(starts + more), starts[:], more, [], 0, 0
    while (lists or items) and n < cap and bad < 8:
        u = items.pop(0) if items and (not lists or len(items) > 25) else lists.pop(0)
        if not rp.can_fetch(AGENT, u): continue
        t0 = time.time(); n += 1
        try: h = get(u); bad = 0
        except Exception as e:
            bad += 1; print(key, 'x', u, str(e)[:60], file=sys.stderr); time.sleep(1); continue
        for a in re.findall(r'href=["\']([^"\'#]+)', h) + re.findall(r'<loc>\s*(.*?)\s*</loc>', h) + ([x['url'] for x in json.loads(h)['items'] if not x['endflag']] if key == 'kyokuyo' and u in starts else []):   # サイトの地図(sitemap.xml)からもたどる。極洋は商品の一覧が JSON で、終売の品には印がある
            v = U.urljoin(u, html.unescape(a).strip()); s = U.urlsplit(v)
            if s.netloc != host or v in seen: continue
            p = s.path + ('?' + s.query if s.query else '')
            if item and item.match(p): seen.add(v); items.append(v)
            elif walk and walk.match(p): seen.add(v); lists.append(v)
        if key == 'nisshinoillio': h = re.sub(r'<span class="(?:w01|num)">(?:(?!</span>).)*</span>', '', h)   # 脂質の欄の下にある飽和脂肪酸(幅)を外す。外さないと、脂質の値を飽和脂肪酸と読む
        t = text(h)
        if key == 'ebara': t = re.sub(r'(脂質|たんぱく質|炭水化物|食塩相当量)\n0(?=\n)', r'\1\n0g', t)   # 0 に g が無いページがある
        if key == 'yakult': t = re.sub(r'(当たり\)\n)[\s\S]*?(?=\n(?:熱量|エネルギー)[^\n]*\n\(kcal\)\n\d)', r'\1', t)   # 見出しだけの並びが先にあり、そのあとに「名前・単位・数字」がある
        if key == 'hagoromo':   # kcal と、ほかの栄養素が、離れた2か所に分かれている
            e, z = re.search(r'エネルギー\(kcal\)[^\d]*([^\n]*?当た?り)\D{0,3}(\d[\d,.]*) *kcal', t), re.search(r'\n栄養成分\s*([^\n]*?当た?り)([\s\S]{0,300})', t)
            t = f'{z[1]}\nエネルギー {e[2]}kcal{z[2]}' if e and z and e[1].replace(' ', '') == z[1].replace(' ', '') else ''
        L = labels(t)
        if key == 'umios':      # 「(1缶当り・液汁含む)」が数字のあとにある
            z = re.search(r'\(([^()\n]*当り[^()\n]*(?:\([^()\n]*\))?[^()\n]*)\)', t[t.find('エネルギー'):])
            for x in L: x['per'] = x['per'] or (z[1] if z else '')
        if key == 'itomen': L = itomen(t)
        if key in ('nisshinoillio', 'bulldog'):   # 「14g中」「大さじ1杯(約18g)」が、「当たり」の無い形で書いてある
            z = re.search(r'栄養成分表示 *([^\n]*中)' if key == 'nisshinoillio' else r'栄養成分 *※? *([^\n]*(?:あたり|当たり|\(約[^\n]*\)))', t)
            for x in L: x['per'] = x['per'] or (z[1].strip() if z else '')
        if key == 'kourakuen':
            for x in L: x['per'] = x['per'] or '1品当たり(公式に基準の記載なし)'
        if key == 'mondelez': got += ritz(h, u); L = []
        if key == 'koikeya': got += koikeya(t, u); L = []
        if key in MANY: got += many(key, h, u); L = []
        if L:
            name = [re.sub(r'\s+', ' ', text(x)).strip() for x in re.findall(r'(?is)<h1[^>]*>(.*?)</h1>', h) + (re.findall(r'(?is)<h[23][^>]*>(.*?)</h[23]>', h)[:3] if key in ('tirol', 'toraku', 'nihonshokken') else [])] + [re.sub(r'\s+', ' ', text(x)).strip() for x in re.findall(r'(?is)<title[^>]*>(.*?)</title>', h)[:1]]   # この3社は h1 が分類の名前。h1 が絵だけの会社は、題から
            got.append({'url': u, 'name': [x for x in name if x], 'size': re.findall(r'(?:内容総?量|規格)[^\n]{0,4}\n?[^\n]{0,40}', t)[:2], 'labels': L})
        time.sleep(max(0, 1 - (time.time() - t0)))
    json.dump(got, open(f'{out}/{key}.json', 'w'), ensure_ascii=False, indent=0)
    print(f'{key}: {n}ページ読み、栄養成分のあるページ {len(got)}。残り 一覧{len(lists)} 商品{len(items)}')
if __name__ == '__main__': main()
