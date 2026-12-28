"""メーカーの公式ページから集めた控え(collect_makers.py の json)から、選んだ商品を foods.csv に足す。
使い方: python3 -I tools/add_maker_foods.py <控えフォルダー> <選んだ一覧> [--write]
選んだ一覧の1行: 会社の記号|元の名前の一部|kcal|アプリの名前|分類|言いかえ(/区切り)|1食の量|何番目の表示か|表示の基準(g)|お酒|売り場|もとの食品の名前
kcal は、同じ名前の別の大きさを取りちがえないための照らし合わせ。言いかえの頭に ! を付けると、商品名だけの言いかえを作らない(「生姜焼き定食」のように、どの店にもある料理の名前)。
1食の量・何番目・基準は、空なら表示から決める。1食の量が2つ以上なら ; で区切る(350ml缶=350;500ml缶=500)。
お酒の欄に = を書くと、公式に純アルコールの量が無い時だけ、公式の kcal と三大栄養素の差を 7kcal/g で割って出す。
--write が無ければ、表は変えずに、行と気になる所だけを出す。公式に無い栄養素は空欄のまま(推測で埋めない)。"""
import csv, datetime, io, json, os, re, sys, unicodedata
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import food_tags   # 素材・加工・味つけ を付ける規則
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); JP = os.path.join(ROOT, 'データ/元/jp')
CAT = {'S': 'おかず・菓子', 'M': '主食', 'D': '飲み物・他', 'R': '料理', 'N': '豆・乳'}
# 読み: 長い言葉から順に置きかえる。残った漢字・英字は止めて知らせる
YOMI = json.load(open(os.path.join(ROOT, 'tools/maker_yomi.json'), encoding='utf-8'))
def yomi(n):
    for k in sorted(YOMI, key=len, reverse=True): n = n.replace(k, YOMI[k])
    n = ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヴ' else c for c in n)
    n = re.sub(r'(?<= )[SMLR]$', lambda m: {'S': 'えす', 'M': 'えむ', 'L': 'える', 'R': 'あーる'}[m[0]], n)   # 大きさ
    return re.sub(r'[\s・()~&!、。.%-]', '', n)
def rows(path):
    raw = open(path, encoding='utf-8-sig', newline='').read(); return raw, list(csv.reader(io.StringIO(raw)))
def main():
    box, pick = sys.argv[1:3]; write = '--write' in sys.argv
    today = datetime.date.today().isoformat()
    mk, kd = {}, {}
    for r in csv.DictReader(open(os.path.join(JP, 'makers.csv'), encoding='utf-8-sig')): mk[r['記号']] = r['会社']; kd[r['記号']] = '外食' if r['種類'] == '外食' else '加工食品'
    f = os.path.join(JP, 'foods.csv'); raw, T = rows(f); H = T[0]; ix = {h: i for i, h in enumerate(H)}
    nut = {h.split(':')[0]: i for i, h in enumerate(H) if ':' in h}
    spell = [(r['打つ言葉'], r['言いかえ先']) for r in csv.DictReader(open(os.path.join(JP, 'words.csv'), encoding='utf-8-sig')) if r['役目'] == '書き方']   # 名前の字は、この書き方にそろえる(「海苔」→「のり」。さがす時にそろえるため)
    used = {r[ix['名前']] for r in T[1:]}; al = {a: r[ix['名前']] for r in T[1:] for a in r[ix['言いかえ']].split('|') if a}
    gen = {r[ix['名前']]: r[0] for r in T[1:] if not r[ix['会社']] and not r[ix['状態']]}
    no = max(int(r[0][3:]) for r in T[1:]); D = {}; new = []; bad = []; look = []
    for line in open(pick, encoding='utf-8'):
        line = line.rstrip('\n')
        if not line or line[0] == '#': continue
        co, q, kc, name, cat, alias, unit, nth, base, sake, shop, moto = (line.split('|') + [''] * 12)[:12]; unit = unit.replace(';', '|').replace('1食分=', '1食=')   # 言い方は「1食」にそろえる(テストあり)
        was = name
        for a, b in spell: name = name.replace(a, b)
        D.setdefault(co, json.load(open(os.path.join(box, co + '.json'), encoding='utf-8')))
        hit = [(x, l) for x in D[co] for l in x['labels'] if any(q in n for n in x['name']) and l['v'].get('kcal') == float(kc)]
        if not hit: bad.append(f'{co} {q} {kc}: 控えに見つかりません'); continue
        x, l = hit[int(nth or 0)]; per = unicodedata.normalize('NFKC', l['per']); v = l['v']
        g = [float(a) for a in re.findall(r'(\d+(?:\.\d+)?)\s*(?:g|ml|mL)', per)]
        if 'めん' in per: g = []          # めんの重さだけで、ソースの重さが無い
        b = float(base) if base else g[-1] if g else 0
        m = re.search(r'(コップ1杯|1/2袋|\d+\s*(?:小袋|袋|缶|びん|個|本|枚|人前|食|箱|カップ|粒|パック|杯|容器))', per)
        u = m.group(1).replace(' ', '') if m else ''
        if '=@' in unit:                   # 1つ分の重さは書いていないが、100gと1つ分の kcal がある: 割って出す
            o = next(y for y in x['labels'] if y is not l and '100g' not in y['per'])
            unit = unit.replace('@', f"{o['v']['kcal'] / v['kcal'] * 100:.3g}"); look.append(f'{name}: 1つ分の重さは kcal から計算 {unit}')
        if not unit: unit = f'{u or "1個"}={b:g}' if b else (re.sub('カップ|箱|容器', '個', u) or '1個') + '=100'
        known = bool(b); b = b or 100
        if b == 100 and known and unit == '1個=100': unit = f'{u}=100' if re.search(r'1(個|缶|びん|本|パック)', per) else bad.append(f'{name}: 1食の量を書いてください({per})')
        r = [''] * len(H)
        for k, a in v.items():
            if k in nut: r[nut[k]] = f'{a / b * 100:.4g}'
        if sake == '=' and 'alc' not in v and None not in (v.get('p'), v.get('f'), v.get('c')):
            v = {**v, 'alc': max(0, round((v['kcal'] - 4 * v['p'] - 9 * v['f'] - 4 * v['c']) / 7, 1))}; r[nut['alc']] = f"{v['alc'] / b * 100:.4g}"; per += '(純アルコールは kcal から計算)'
        c = v.get('c'); s, fb = v.get('sug'), v.get('fib')
        if c is None and s is not None and fb is not None: c = s + fb; r[nut['c']] = f'{c / b * 100:.4g}'
        if None in (v.get('p'), v.get('f'), c): look.append(f"{name}: たんぱく質・脂質・炭水化物のどれかが無い {v}")
        else:
            e = 4 * v['p'] + 9 * v['f'] + 4 * (c - (fb or 0)) + 2 * (fb or 0) + 7 * v.get('alc', 0)   # お酒は純アルコールも
            if abs(e - v['kcal']) > max(6, v['kcal'] * .08): look.append(f"{name}: kcal {v['kcal']:g} と三大栄養素からの計算 {e:.0f} が離れている {v} 「{per}」")
            if (v['p'] + v['f'] + c) > b * 1.02 and known: bad.append(f'{name}: 足すと重さを超える {v} {b}')
        full = f'{name}({mk[co].split("(")[0]})' if not name.endswith(')') else name[:-1] + f'・{mk[co].split("(")[0]})'
        y = yomi(name)
        if not re.match('^[ぁ-ゔー]+$', y): bad.append(f'{name}: 読みが作れません {y}')
        if full in used: bad.append(f'{full}: もうあります'); continue
        als = ([] if alias[:1] == '!' else [name.replace(' ', '')]) + [a for a in alias.lstrip('!').split('/') if a]; keep = []
        for a in dict.fromkeys(als):
            if a in al or a in used: look.append(f'{full}: 言いかえ「{a}」は {al.get(a, a)} にあるので付けない')
            elif not re.search(r'[()]', a): keep.append(a); al[a] = full
        if moto and moto not in gen: bad.append(f'{full}: もとの食品「{moto}」が表にありません'); continue
        if not shop and kd[co] != '外食': look.append(f'{full}: 売り場が空です')
        used.add(full); no += 1
        r[ix['素材']], r[ix['加工']], r[ix['味つけ']] = food_tags.tags(full, shop, unit or '', kd[co], co)
        for k, a in {'番号': f'jp-{no:04d}', '名前': full, '読み': y, '分類': CAT[cat], '種別': kd[co], '売り場': shop, '会社': co, 'もとの食品': gen.get(moto, ''), 'グループ': mk[co].split('(')[0], '1食の量': unit, '重さ': '' if known else '不明', '言いかえ': '|'.join(keep),
                     '出どころ': 'その他', '確認': f'メーカー表示と照合 {today}', '公式ページ': x['url'], 'メモ': f"{re.sub(r'栄養成分表示|[【】\[\]]', '', per).strip(' :') or (f'{b:g}{"mL" if cat == "D" else "g"}当たり' if known else '公式')}の表示から{'' if known else '。重さが公表されていないので1食分を100とした'}{'' if name == was else f'。公式の書き方は「{was}」'}"}.items(): r[ix[k]] = a
        new.append(r)
    print(f'足す行 {len(new)}'); print('\n'.join('気になる所: ' + a for a in look)); print('\n'.join('直す所: ' + a for a in bad))
    if bad: sys.exit(1)
    if write:
        o = io.StringIO(); csv.writer(o, lineterminator='\r\n' if '\r\n' in raw else '\n').writerows(T + new)
        open(f, 'w', encoding='utf-8-sig', newline='').write(o.getvalue()); print('foods.csv に書きました')
        import subprocess; subprocess.run([sys.executable, '-I', 'tools/fill_show.py', '--write'], check=True)  # 見せる栄養素の下書き
main()
