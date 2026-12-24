#!/usr/bin/env python3
"""Sanity check of us_foods_core.json.  usage: python3 tools/us/check.py"""
import json, os

d = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'us_foods_core.json'), encoding='utf-8'))
assert len(d['keys']) == 37
names = set()
for r in d['foods']:
    who = (r['id'], r['n'])
    assert len(r['v']) == 37, who
    assert all(x is None or x >= 0 for x in r['v']), who
    assert r['v'][0] is not None and 0 <= r['v'][0] <= 900, who
    assert r['n'] and r['n'].lower() not in names, who
    names.add(r['n'].lower())
    assert 0 <= r['c'] < len(d['cats']) and d['cats'][r['c']], who
    assert r['def'] and r['def'][0] and r['def'][1] > 0, who
print(f"ok: {len(d['foods'])} foods, {len(d['cats'])} categories")
