#!/usr/bin/env python3
"""公式の栄養成分が、PDF か JSON の1つの表に載っている会社を読む道具。使い方と控えの形は collect_makers.py と同じ。
   使い方: python3 tools/collect_others.py <控えのフォルダー> <会社の記号>
   PDF を読むので pypdf が要る(無ければ python3 -m pip install --user pypdf)。PDF の場所は月で変わるので、入口のページ(makers.csv の「メモ」)で見直す。"""
import csv, glob, io, json, os, re, sys, unicodedata, urllib.parse as U, urllib.request as Q, urllib.robotparser as RP
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
sys.path.insert(0, ROOT + '/tools'); sys.path += glob.glob(os.path.expanduser('~/Library/Python/*/lib/python/site-packages'))
from collect_makers import AGENT
N = r'(\d[\d,]*(?:\.\d+)?)'; KEYS = ('kcal', 'p', 'f', 'c', 'salt')
nk = lambda s: re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', s)).strip()
def get(u):
    s = U.urlsplit(u); ask = lambda x: Q.urlopen(Q.Request(x, headers={'User-Agent': AGENT}), timeout=40).read()
    rp = RP.RobotFileParser()
    try: rp.parse(ask(f'{s.scheme}://{s.netloc}/robots.txt').decode('utf-8', 'replace').splitlines())
    except Exception as e:
        if getattr(e, 'code', None) == 403: sys.exit('robots.txt が 403。読まない')
        rp.parse([])
    if not rp.can_fetch(AGENT, u): sys.exit('robots.txt が断っている。読まない')
    return ask(u)
def item(u, name, vals, per='1食当たり'):
    return {'url': u, 'name': [nk(name)], 'size': [], 'labels': [{'per': per, 'v': {k: float(x.replace(',', '')) for k, x in zip(KEYS, vals)}}]}
def lines(u):
    import pypdf
    for p in pypdf.PdfReader(io.BytesIO(get(u))).pages: yield (p.extract_text(extraction_mode='layout') or '').split('\n')
def torikizoku(u):
    for L in lines(u):
        if any('Renewal date' in l for l in L): return
        for l in L:
            m = re.match(r'(\S+)\s{2,}(.+?)\s{2,}' + r'\s+'.join([N] * 5) + r'(?:\s+[^\d\s].*)?$', re.sub('●', ' ', l).strip())
            if m: yield item(u, m[2], m.groups()[2:], '1人前当たり')
def hokkahokka(u):
    for L in lines(u):
        for l in L:
            m = re.match(r'\s*(?:\d+/\d+\s+)?(\S.*?)\s*(?<![\d.+-])' + r'\s+'.join([N] * 5) + r'(?=\s|$)', l)
            if m: yield item(u, m[1], m.groups()[1:])
def kappa(u):
    for t in json.loads(get(U.urljoin(u, '/master_data/json/tables/element/ja.json')).decode('utf-8-sig'))['tables']:
        assert [h['text'] for h in t['header'][1]] == ['エネルギー', 'たんぱく質', '脂質', '炭水化物', '食塩相当量'], t['title']
        for r in t['rows']:
            if all(re.fullmatch(N, x.strip()) for x in r[-5:]): yield item(u, r[1], r[-5:])
if __name__ == '__main__':
    out, key = sys.argv[1:3]; m = next(r for r in csv.DictReader(open(ROOT + '/データ/元/jp/makers.csv', encoding='utf-8-sig')) if r['記号'] == key)
    got = list({json.dumps([x['name'], x['labels']], ensure_ascii=False): x for x in {'torikizoku': torikizoku, 'hokkahokka': hokkahokka, 'kappa': kappa}[key](m['はじめのページ'])}.values())
    os.makedirs(out, exist_ok=True); json.dump(got, open(f'{out}/{key}.json', 'w'), ensure_ascii=False, indent=0); print(f'{key}: 栄養成分のある品 {len(got)}')
