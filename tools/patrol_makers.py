"""メーカーの公式ページの見回り。新しく出た品を見つけて、履歴に残す。
使い方:
  python3 -I tools/patrol_makers.py                       今日見る会社と、まだ調べていない会社を並べる(何も読まない)
  python3 -I tools/patrol_makers.py --run <控えフォルダー> [会社の記号...]   読みに行く。記号が無ければ、今日見る会社を全部
  python3 -I tools/patrol_makers.py --take <控えフォルダー> <会社の記号...>  読みに行かず、もう集めた控え(json)だけを表に入れる
  python3 -I tools/patrol_makers.py --done <会社の記号...>   新しい品を見終わった(足すか決めた)印をつける
表: makers.csv = 会社(1行1社)、maker_log.csv = 調べた履歴(1行1回、足すだけ)、maker_seen.csv = 公式で見つけた品(1行1品)。
見つけた品を食品の表に足すのは add_maker_foods.py。ここでは足さない。
読めない会社・断る会社には行かない。1つの会社へは1秒に1ページ(読む道具の決まり)。会社が違えば、同時に読む。"""
import collections, concurrent.futures as F, csv, datetime, io, json, os, re, subprocess, sys, unicodedata
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); JP = os.path.join(ROOT, 'データ/元/jp')
TODAY = datetime.date.today().isoformat(); SAME = 8   # 同時に読む会社の数
def read(name): return list(csv.DictReader(open(os.path.join(JP, name), encoding='utf-8-sig', newline='')))
def write(name, rows, head):
    o = io.StringIO(); w = csv.DictWriter(o, head, lineterminator='\n'); w.writeheader(); w.writerows(rows)
    p = os.path.join(JP, name); open(p + '.tmp', 'w', encoding='utf-8-sig', newline='').write(o.getvalue()); os.replace(p + '.tmp', p)   # 途中で止まっても、表が半分にならない
def title(items):
    """1品の名前。見出し(h1)から順に候補を見て、何ページにも同じ字が出る物(会社名・分類・「ブランドサイトへ」)なら、いちばん出てくるページの少ない候補を使う"""
    plain = lambda s: re.split(r'\s*[|｜│]|\s[–-]\s', re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', s)).strip())[0].strip()
    cand = [list(dict.fromkeys(n for n in map(plain, x['name']) if n)) for x in items]; pages = collections.Counter(n for c in cand for n in c)
    return ['' if not c else c[0] if pages[c[0]] < 3 else min(c, key=lambda n: pages[n]) for c in cand]   # 同じ数なら先の候補
def take(box, key, seen):
    """控えを見て、まだ表に無い品だけを返す"""
    items = json.load(open(os.path.join(box, key + '.json'), encoding='utf-8')); have = {(r['記号'], r['ページ'], r['商品名']) for r in seen}; new = []
    for x, n in zip(items, title(items)):
        k = (key, x['url'], n)
        if n and k not in have: have.add(k); new.append({'記号': key, '商品名': n, 'ページ': x['url'], '初めて見た日': TODAY, '見終わった日': ''})
    return len(items), new
def due(makers, log):
    last = {}
    for r in log: last[r['記号']] = max(last.get(r['記号'], ''), r['日'])
    out = []
    for m in makers:
        if m['状態'] != '読める' or not m['読む道具']: continue
        l = last.get(m['記号']); nxt = '' if not l else (datetime.date.fromisoformat(l) + datetime.timedelta(int(m['見る間隔(日)'] or 30))).isoformat()
        if nxt <= TODAY: out.append((m, nxt))
    return out
def main():
    a = sys.argv[1:]; makers, log, seen = read('makers.csv'), read('maker_log.csv'), read('maker_seen.csv'); by = {m['記号']: m for m in makers}
    LOG, SEEN = ['日', '記号', 'した事', '見つけた品', '新しい品', 'メモ'], ['記号', '商品名', 'ページ', '初めて見た日', '見終わった日']
    if not a:
        d = due(makers, log); print(f'今日見る会社 {len(d)}'); [print(f"  {m['記号']} {m['会社']}({m['種類']})") for m, _ in d]
        n = [m for m in makers if m['状態'] == 'まだ調べていない']; print(f'まだ調べていない会社 {len(n)}'); print('  ' + '、'.join(m['会社'] for m in n))
        w = collections.Counter(r['記号'] for r in seen if not r['見終わった日']); print(f'まだ見終わっていない新しい品 {sum(w.values())}'); [print(f"  {by[k]['会社']} {c}") for k, c in w.items()]; return
    mode, rest = a[0], a[1:]
    if mode == '--done':
        for r in seen:
            if r['記号'] in rest and not r['見終わった日']: r['見終わった日'] = TODAY
        return write('maker_seen.csv', seen, SEEN)
    if mode not in ('--run', '--take') or not rest: sys.exit(__doc__)
    box, keys = rest[0], rest[1:] or ([m['記号'] for m, _ in due(makers, log)] if mode == '--run' else [])
    for k in keys:
        if k not in by: sys.exit(f'{k}: makers.csv にありません')
        if mode == '--run' and by[k]['状態'] != '読める': sys.exit(f"{by[k]['会社']}: {by[k]['状態']}。読みに行きません")
    def go(k):
        if mode == '--take': return k, ''
        r = subprocess.run([sys.executable, '-I', os.path.join(ROOT, 'tools', by[k]['読む道具'] + '.py'), box, k], capture_output=True, text=True)
        return k, '' if r.returncode == 0 else ((r.stderr.strip().split('\n') or [''])[-1][:80] or '止まった')
    with F.ThreadPoolExecutor(SAME) as ex:
        for k, err in ex.map(go, keys):
            n, new = (0, []) if err else take(box, k, seen); old = any(r['記号'] == k for r in seen)
            memo = err or ('' if n else '1品も読めなかった。ページの作りが変わったかもしれない')
            seen += new; log.append({'日': TODAY, '記号': k, 'した事': '見回った' if mode == '--run' else '控えを入れた', '見つけた品': n, '新しい品': len(new) if old else '', 'メモ': memo})
            write('maker_seen.csv', seen, SEEN); write('maker_log.csv', log, LOG)   # 1社ごとに書く。途中で止めても、そこまでは残る
            print(f"{by[k]['会社']}: {n}品、新しい品 {len(new)} {memo}")
if __name__ == '__main__': main()
