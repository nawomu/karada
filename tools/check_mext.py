#!/usr/bin/env python3
"""食品の元の表(データ/元/jp/foods.csv)を、日本食品標準成分表(八訂)増補2023年の Excel と照らす。
使い方: python3 tools/check_mext.py <本表の.xlsx>
Excel は文部科学省のサイトにある。リポジトリには入れない。見るだけで、表は変えない。
Tr・(0)・- は 0 として比べる。糖質と n-3・n-6・飽和脂肪酸は、本表だけでは決まらないので見ない。"""
import csv, os, re, sys, zipfile
import xml.etree.ElementTree as E
N = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
KEYS = dict(kcal='ENERC_KCAL', p='PROT-', f='FAT-', c='CHOCDF-', ca='CA', mg='MG', fe='FE', zn='ZN', a='VITA_RAE', d='VITD',
  b1='THIA', b2='RIBF', b6='VITB6A', vc='VITC', fib='FIB-', salt='NACL_EQ', nia='NE', pa='PANTAC', bio='BIOT', fol='FOL',
  b12='VITB12', ve='TOCPHA', vk='VITK', pot='K', phos='P', iod='ID', se='SE', cu='CU', mn='MN', cr='CR', mo='MO', chol='CHOLE', alc='ALC')

def text(si):  # ふりがな(rPh)は読まない
    return ''.join(t.text or '' for c in si if c.tag != N + 'rPh' for t in c.iter(N + 't'))
def col(ref):
    i = 0
    for ch in re.match(r'[A-Z]+', ref).group(): i = i * 26 + ord(ch) - 64
    return i - 1
def biggest_sheet(path):
    z = zipfile.ZipFile(path); ss = [text(si) for si in E.fromstring(z.read('xl/sharedStrings.xml'))]; best = []
    for n in z.namelist():
        if not re.match(r'xl/worksheets/sheet\d+\.xml$', n): continue
        rows = []
        for r in E.fromstring(z.read(n)).iter(N + 'row'):
            d = {}
            for c in r.iter(N + 'c'):
                v = c.find(N + 'v')
                if v is not None: d[col(c.get('r'))] = ss[int(v.text)] if c.get('t') == 's' else v.text
            rows.append(d)
        if len(rows) > len(best): best = rows
    return best
def num(s):
    try: return float(s.strip().strip('()'))
    except ValueError: return 0.0

rows = biggest_sheet(sys.argv[1])
ix = {v.strip(): i for i, v in next(r for r in rows if 'ENERC_KCAL' in r.values()).items()}
off = {r[1]: r for r in rows if re.match(r'\d{5}$', r.get(1, ''))}
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'データ', '元', 'jp', 'foods.csv')
n = bad = 0
for a in csv.DictReader(open(here, encoding='utf-8-sig')):
    if a['出どころ'] != '成分表' or a['状態'] == '廃止': continue
    n += 1; o = off.get(a['成分表番号'])
    if not o: bad += 1; print(a['番号'], a['名前'], '成分表の番号が無い'); continue
    for h, v in a.items():
        k = (h or '').split(':')[0]
        if k not in KEYS or v == '': continue
        w = num(o.get(ix[KEYS[k]], ''))
        if abs(float(v) - w) > max(0.006, abs(w) * 0.006): bad += 1; print(a['番号'], a['名前'], h, '表', v, '成分表', w)
print(f'{n}品を照らした。違い {bad}件')
sys.exit(1 if bad else 0)
