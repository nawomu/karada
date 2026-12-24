#!/usr/bin/env python3
"""Build US food tables for karada from USDA FoodData Central JSON downloads.

usage: python3 -I build_us.py --fndds <zip|json> [--sr <zip|json>] --out <dir>
                              [--core-size 1200] [--sug net|total]
Archives are read in memory; nothing is extracted or executed. Stdlib only.
"""
import argparse, gzip, json, math, os, re, zipfile
from collections import defaultdict

# karada N order
KEYS = "kcal p f c ca mg fe zn a d b1 b2 b6 vc fib sat salt nia pa bio fol b12 ve vk pot phos iod se cu mn cr mo sug chol alc n3 n6".split()
# key -> FDC nutrient ids, first present wins
IDS = dict(kcal=[1008, 2048, 2047], p=[1003], f=[1004, 1085], c=[1005, 1050], ca=[1087], mg=[1090], fe=[1089], zn=[1095],
           a=[1106], d=[1114], b1=[1165], b2=[1166], b6=[1175], vc=[1162], fib=[1079], sat=[1258], nia=[1167],
           pa=[1170], bio=[1176], fol=[1177], b12=[1178], ve=[1109], vk=[1185], pot=[1092], phos=[1091], iod=[1100],
           se=[1103], cu=[1098], mn=[1101], cr=[1096], mo=[1102], chol=[1253], alc=[1018])
SUGARS, SODIUM, D_IU = [2000, 1063], 1093, 1110
# Each inner list is one fatty acid: isomer-specific id first, undifferentiated id as fallback.
N3 = [[1404, 1270], [1276], [1405], [1278], [1280], [1272]]
N6 = [[1316, 1269], [1321], [1313], [1406], [1408, 1271]]
DIGITS = dict(kcal=0, ca=0, mg=0, a=0, pot=0, phos=0, chol=0, fol=0, salt=2, b1=2, b2=2, b6=2, cu=2, mn=2, n3=2, n6=2)


def load(path, key):
    if path.lower().endswith('.zip'):
        with zipfile.ZipFile(path) as z:
            names = [n for n in z.namelist() if n.lower().endswith('.json')]
            if len(names) != 1:
                raise SystemExit(f'{path}: expected one .json, found {names}')
            data = json.loads(z.read(names[0]).decode('utf-8-sig'))
    else:
        with open(path, encoding='utf-8-sig') as fh:
            data = json.load(fh)
    if key not in data:
        raise SystemExit(f'{path}: no "{key}" array (keys: {list(data)[:5]})')
    return [x for x in data[key] if x]


def amounts(food):
    out = {}
    for fn in food.get('foodNutrients', []):
        nid = (fn.get('nutrient') or {}).get('id')
        if nid is not None and fn.get('amount') is not None:
            out[nid] = fn['amount']
    return out


def first(a, ids):
    return next((a[i] for i in ids if i in a), None)


def values(food, sug_mode):
    a = amounts(food)
    v = {k: first(a, ids) for k, ids in IDS.items()}
    if v['d'] is None and D_IU in a:
        v['d'] = a[D_IU] / 40
    v['salt'] = a[SODIUM] * 2.54 / 1000 if SODIUM in a else None
    tsug = first(a, SUGARS)
    # karada's "sug" column is Japanese toushitsu (available carbohydrate), not total sugars.
    if sug_mode == 'total':
        v['sug'] = tsug
    else:
        v['sug'] = None if v['c'] is None or v['fib'] is None else max(0, v['c'] - v['fib'])
    for key, groups in (('n3', N3), ('n6', N6)):
        got = [x for x in (first(a, g) for g in groups) if x is not None]
        v[key] = sum(got) if got else None
    return [rnd(k, v.get(k)) for k in KEYS], rnd('sug', tsug)


def rnd(k, x):
    if x is None:
        return None
    r = round(x, DIGITS.get(k, 1))
    return int(r) if r == int(r) else r


NOISE = [r',\s*NFS\b', r',\s*NS (as to|for)[^,]*', r',\s*not specified[^,]*']
SUBS = [(r'\bskin(/coating)? not eaten\b', 'skinless'), (r'\bskin(/coating)? eaten\b', 'with skin'),
        (r'\bfat not added in cooking\b', 'no added fat'), (r'\bfat added in cooking\b', 'with fat'),
        (r'\bmade with no added fat\b', 'no added fat'), (r'\bfrom fast food / restaurant\b', 'restaurant'),
        (r'\bfrom fast food\b', 'fast food'), (r'\bfrom restaurant\b', 'restaurant'),
        (r'\bbaked or broiled\b', 'baked'), (r'\bbroiled or baked\b', 'baked')]


def shorten(desc):
    s = desc
    for p in NOISE:
        s = re.sub(p, '', s, flags=re.I)
    for p, r in SUBS:
        s = re.sub(p, r, s, flags=re.I)
    return re.sub(r'\s+', ' ', s).strip(' ,')


def unique_names(foods):
    """Keep the original description wherever shortening makes two foods collide."""
    seen = defaultdict(list)
    for f in foods:
        seen[f['n'].lower()].append(f)
    n = 0
    for group in seen.values():
        if len(group) > 1:
            n += len(group)
            for f in group:
                f['n'] = f['d']
    return n


def portions(food):
    """-> ([[label, grams]], default [label, grams] or None, default source)"""
    out, unspecified = [], None
    for p in sorted(food.get('foodPortions', []), key=lambda p: p.get('sequenceNumber') or 999):
        g = p.get('gramWeight')
        if not g:
            continue
        label = p.get('portionDescription')
        if not label:  # SR Legacy shape
            unit = (p.get('measureUnit') or {}).get('name', '')
            label = ' '.join(str(x) for x in (p.get('amount'), '' if unit == 'undetermined' else unit, p.get('modifier')) if x)
        g = rnd('p', g)
        if label.lower().startswith('quantity not specified'):
            unspecified = g
        elif label and [label, g] not in out:
            out.append([label, g])
    if unspecified:  # FNDDS default amount when the respondent gave none
        same = next((p for p in out if p[1] == unspecified), None)
        return out, same or ['1 serving', unspecified], 'fndds-unspecified'
    if out:
        return out, out[0], 'first-portion'
    return out, None, 'none'


def build(raw, sug_mode, src):
    foods = []
    for x in raw:
        v, tsug = values(x, sug_mode)
        ps, dflt, how = portions(x)
        cat = (x.get('wweiaFoodCategory') or {}).get('wweiaFoodCategoryDescription') \
            or (x.get('foodCategory') or {}).get('description') or 'Unknown'
        foods.append(dict(id=x.get('fdcId'), n=shorten(x['description']), d=x['description'], c=cat,
                          p=ps, def_=dflt, how=how, v=v, tsug=tsug, src=src, _raw=x))
    return foods


def fill_from_sr(foods, sr_raw):
    """pantothenic acid / manganese for single-ingredient FNDDS foods whose ingredient is an SR Legacy food."""
    sr = {str(x.get('ndbNumber')): amounts(x) for x in sr_raw}
    n = 0
    for f in foods:
        ing = f['_raw'].get('inputFoods') or []
        if len(ing) != 1:
            continue
        a = sr.get(str(ing[0].get('ingredientCode') or ing[0].get('srCode')))
        if not a:
            continue
        hit = []
        for k in ('pa', 'mn'):
            i = KEYS.index(k)
            val = first(a, IDS[k])
            if f['v'][i] is None and val is not None:
                f['v'][i] = rnd(k, val)
                hit.append(k)
        if hit:
            f['sr'] = hit
            n += 1
    return n


POPULAR = """coffee|latte|cappuccino|tea, hot|tea, iced|milk|cheese|yogurt|egg|omelet|bacon|sausage|oatmeal|cereal|bagel|
toast|bread|muffin|pancake|waffle|banana|apple|orange|strawberr|blueberr|grape|avocado|chicken breast|chicken thigh|
chicken wing|chicken nugget|ground beef|steak|pork chop|turkey|ham|salmon|tuna|shrimp|rice|pasta|spaghetti|macaroni|
pizza|burger|cheeseburger|hot dog|sandwich|burrito|taco|quesadilla|salad|soup|french fries|potato|broccoli|carrot|
spinach|lettuce|tomato|cucumber|corn|beans|peanut butter|almond|peanut|chips|crackers|pretzel|popcorn|cookie|brownie|
cake|ice cream|doughnut|chocolate|soft drink|juice|beer|wine|whiskey|smoothie|protein|granola|hummus|salsa|
ranch|mayonnaise|ketchup|butter|olive oil|sugar|honey|sushi|ramen|curry|burrito bowl|water""".replace('\n', '').split('|')
POP_RE = [re.compile(r'\b' + re.escape(w), re.I) for w in POPULAR]
PENALTY = [(r'\bbaby food\b|\bformula\b|human milk', 40), (r'reduced sodium|low sodium|no salt', 8),
           (r'made with (oil|butter|margarine|animal fat|cooking spray)', 6), (r'school|child', 8),
           (r'\bfrom (frozen|canned|dried|recipe|home|restaurant)\b', 4), (r'\breduced|low ?fat|fat.free|diet\b|light\b', 3)]


def score(f):
    d = f['d']
    s = -2.0 * d.count(',') - len(d) / 25
    if re.search(r',\s*NFS\b', d):
        s += 14  # generic entry, the best diary default
    elif re.search(r'\bNS (as to|for)\b', d):
        s += 5
    head = d.split(',')[0]
    for r in POP_RE:
        if r.search(head):
            s += 6
            break
    for p, w in PENALTY:
        if re.search(p, d, re.I):
            s -= w
    return s


def curate(foods, size):
    """Every category gets a sqrt-proportional quota; at most 4 variants per leading term."""
    cats = defaultdict(list)
    for f in foods:
        cats[f['c']].append(f)
    weight = {c: math.sqrt(len(v)) for c, v in cats.items()}

    def pick(scale):
        out = []
        for c, items in sorted(cats.items()):
            low = 1 if re.search(r'baby|formula|human milk', c, re.I) else 3
            quota = min(len(items), max(low, round(weight[c] * scale)))
            if low == 1:
                quota = min(quota, 2)
            heads, got = defaultdict(int), []
            for f in sorted(items, key=lambda f: (-score(f), f['d'])):
                h = f['d'].split(',')[0].lower()
                if heads[h] < 4 and len(got) < quota:
                    heads[h] += 1
                    got.append(f)
            out += got
        return out

    lo, hi = 0.0, 100.0
    for _ in range(40):
        mid = (lo + hi) / 2
        if len(pick(mid)) <= size:
            lo = mid
        else:
            hi = mid
    return pick(lo)


def write(path, foods, meta):
    cats = sorted({f['c'] for f in foods})
    idx = {c: i for i, c in enumerate(cats)}
    rows = []
    for f in foods:
        r = dict(id=f['id'], n=f['n'], d=f['d'], c=idx[f['c']], p=f['p'], def_=f['def_'], v=f['v'], tsug=f['tsug'])
        r['def'] = r.pop('def_')
        if 'sr' in f:
            r['sr'] = f['sr']
        rows.append(r)
    b = json.dumps(dict(meta=meta, keys=KEYS, cats=cats, foods=rows), ensure_ascii=False, separators=(',', ':')).encode()
    with open(path, 'wb') as fh:
        fh.write(b)
    print(f'{path}: {len(rows)} foods, {len(cats)} categories, {len(b)} bytes, {len(gzip.compress(b, 9))} gzipped')


def report(label, foods):
    n = len(foods) or 1
    print(f'\n== {label}: {len(foods)} foods')
    print('coverage %: ' + ', '.join(f'{k} {100 * sum(f["v"][i] is not None for f in foods) / n:.0f}' for i, k in enumerate(KEYS)))
    how = defaultdict(int)
    for f in foods:
        how[f['how']] += 1
    print('default portion source:', dict(how))
    names = defaultdict(int)
    for f in foods:
        names[f['d'].lower()] += 1
    print('duplicate descriptions:', sum(c - 1 for c in names.values()))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fndds', required=True)
    ap.add_argument('--sr')
    ap.add_argument('--out', required=True)
    ap.add_argument('--core-size', type=int, default=1200)
    ap.add_argument('--sug', choices=['net', 'total'], default='net')
    a = ap.parse_args()
    foods = build(load(a.fndds, 'SurveyFoods'), a.sug, 'fndds')
    print('shortened names that collided (kept long):', unique_names(foods))
    if a.sr:
        print('foods given pa/mn from SR Legacy:', fill_from_sr(foods, load(a.sr, 'SRLegacyFoods')))
    core = curate(foods, a.core_size)
    meta = dict(source='USDA FoodData Central (FNDDS' + (', SR Legacy' if a.sr else '') + ')', licence='CC0 1.0',
                per='100 g', sug=a.sug)
    os.makedirs(a.out, exist_ok=True)
    report('all', foods)
    report('core', core)
    write(os.path.join(a.out, 'us_foods.json'), foods, meta)
    write(os.path.join(a.out, 'us_foods_core.json'), core, meta)
    print('\n== 30 sample rows (name | category | default portion | kcal p f c salt)')
    for f in core[::max(1, len(core) // 30)][:30]:
        print(f['n'], '|', f['c'], '|', f['def_'], '|', [f['v'][i] for i in (0, 1, 2, 3, 16)])


if __name__ == '__main__':
    main()
