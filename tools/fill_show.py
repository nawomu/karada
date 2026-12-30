#!/usr/bin/env python3
"""食品の表(foods.csv)の「見せる栄養素」の下書きを作る。

見せる栄養素 = 記録の行で、量の横に出す栄養素。記号(nutrients.csv)を、出す順に3つまで | で区切る。
空欄と「-」 = その人がいつも見る栄養素(今までどおり)。「-」は、下書きも入れないと人が決めた印。画面は表を読むだけで、数字の大きさでは決めない。
この道具が書くのは、列が空の行だけ。手で直した所は変えない。やり直す行は、先に空欄にする。

  python3 -I tools/fill_show.py            … 何が入るかを見るだけ
  python3 -I tools/fill_show.py --write    … 書きこむ
  python3 -I tools/fill_show.py --redo-side [--write] … 小さいおかずの決まりを変えた時だけ。前の下書きのままの行を、作り直す
"""
import csv, io, sys, re, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
COL, AFTER = '見せる栄養素', '食べない所'
rd = lambda p: list(csv.reader(io.StringIO(open(p, encoding='utf-8-sig', newline='').read())))
N = rd('データ/元/nutrients.csv'); H = N[0]
NEED = {r[0]: float(r[H.index('目標の下限')]) for r in N[1:] if r[H.index('目標の下限')]}  # 1日の目安
# 名前を見て、体に何がよいか思いうかぶ物だけ。ビタミンK・銅・モリブデンなどは、多くても下書きには入れない(手で書くのはよい)
MICRO = ['ca', 'mg', 'fe', 'zn', 'a', 'd', 'b1', 'b2', 'b6', 'b12', 'vc', 've', 'fol', 'nia', 'pot', 'fib', 'n3']
WEIGHT = {'pot': .6, 'nia': .6, 'mg': .8, 've': .7}  # どの食品にも少しずつある物は、後ろへ回す
PLANT, ANIMAL = {'野菜', '果物・種', 'きのこ'}, {'肉・卵', '魚', '豆・乳'}
DISH = {'ca', 'fe', 'zn', 'a', 'd', 'b1', 'b12', 'vc', 'fib', 'fol'}  # 料理・菓子・主食で出す物。揚げ油から来るビタミンEなどは、体によさそうに見せない
LOW, HIGH = .04, .3  # 1食で1日の目安の何割あれば出すか(野菜・果物・きのこ/そのほか)

SIDE = 200  # 料理のうち、1食がこの kcal までで、たんぱく質が多くない物は「小さいおかず」とみる(きんぴらごぼう・おひたし・煮物・汁。阿部さん 2026-12-30)
side = lambda cat, serving, v: cat == '料理' and 0 < (v.get('kcal') or 0) * serving / 100 <= SIDE

def pick(cat, groups, serving, v, old=False):
    supp = 'サプリメント' in groups
    share = lambda k: v[k] * serving / 100 / NEED[k] if v.get(k) else 0
    rank = lambda low: [k for k in sorted(MICRO, key=lambda k: -share(k) * WEIGHT.get(k, 1)) if share(k) >= low and (k != 'n3' or cat in ('魚', '果物・種') or supp)]
    g = lambda k: v.get(k) or 0
    if supp: return rank(.1)[:3]
    if cat in PLANT:
        one = lambda k: g(k) * serving / 100  # 1食で何g
        lead = 'f' if g('f') >= 15 and one('f') >= 3 else 'p' if g('p') >= 8 and one('p') >= 3 else 'sug' if g('sug') >= 12 and one('sug') >= 8 else ''
        out = [k for k in [lead] if k] + (rank(LOW) if len(rank(LOW)) > 1 else rank(.005))  # わかめ・のりのように1食が軽い物は、低くても出す
        return out[:3]
    if g('p') >= 15 and not g('sug') > g('p'): cat = '肉・卵'  # ローストビーフ・焼き鳥など、おかずの分類でも肉や魚と同じに見る
    macro = sorted([k for k in ('p', 'f', 'sug') if g(k)], key=lambda k: -g(k) * (9 if k == 'f' else 4))
    if not old and side(cat, serving, v): return [k for k in rank(LOW) if k in DISH][:3]  # 小さいおかず(副菜):その品に多い物を、多い順に3つ。足りない分は、画面が★の項目で埋める
    top = rank(.2) if cat in ANIMAL else [k for k in rank(HIGH) if k in DISH]
    if not top: return macro[:3]  # 飛びぬけて多い物が無い時は、たんぱく質・脂質・糖質を、カロリーの多い順に3つ(阿部さん 2026-12-30「基本は上から3つでいいのでは」)
    if cat in ANIMAL: return (['p'] + top[:1 if g('f') >= 10 else 2] + ['f'] * (g('f') > 0))[:3] if g('p') else top[:3]
    return (macro[:1] + top[:2] + macro[1:])[:3] if cat == '主食' else (top[:1] + macro)[:3]

def run(path, write, redo=False):
    raw = open(path, encoding='utf-8-sig', newline='').read(); T = rd(path); h = T[0]
    if COL not in h:
        at = h.index(AFTER) + 1
        for r in T: r.insert(at, COL if r is h else '')
    base = {r[0]: r[1] for r in rd('データ/元/jp/categories.csv')[1:]}  # 記号 → 日本の表の分類
    cats = {r[1]: base.get(r[0], '') for r in rd(os.path.join(os.path.dirname(path), 'categories.csv'))[1:]}  # アメリカの分類も、同じ見方にそろえる
    ix = {re.sub(':.*', '', c): i for i, c in enumerate(h)}; made = []
    for r in T[1:]:
        if r[ix['状態']] == '廃止' or (r[ix[COL]] and not redo): continue
        v = {k: float(r[ix[k]]) for k in [*MICRO, 'kcal', 'p', 'f', 'c', 'sug'] if k in ix and r[ix[k]] not in ('', None)}
        if 'c' in v and 'fib' in v: v['sug'] = max(0, round(v['c'] - v['fib'], 2))  # アプリの carbOf と同じ
        m = re.match(r'[^=|]+=([\d.]+)', r[ix['1食の量']]); s = float(m[1]) if m else 100
        cat, grp = cats.get(r[ix['分類']], r[ix['分類']]), r[ix['グループ']].split('|')
        if r[ix[COL]] and (r[ix[COL]] != '|'.join(pick(cat, grp, s, v, True)) or not side(cat, s, v)): continue  # --redo-side:前の決まりの下書きのままの、小さいおかずだけ作り直す(手で直した行は変えない)
        out = pick(cat, grp, s, v)
        if r[ix[COL]] == '|'.join(out): continue
        if out: r[ix[COL]] = '|'.join(out); made.append((r[ix['名前']], r[ix['分類']], r[ix[COL]]))
    print(f'{path}: 新しく {len(made)} 品 / {len(T) - 1} 品')
    if write:
        o = io.StringIO(); csv.writer(o, lineterminator='\r\n' if '\r\n' in raw else '\n').writerows(T)
        open(path, 'w', encoding='utf-8-sig', newline='').write(o.getvalue())
    return made

if __name__ == '__main__':
    MADE = [x for p in ('jp', 'us') for x in run(f'データ/元/{p}/foods.csv', '--write' in sys.argv, '--redo-side' in sys.argv)]
    for q in [a for a in sys.argv[1:] if not a.startswith('--')]:
        for x in [x for x in MADE if q in x[0]][:4]: print('  ', *x)
