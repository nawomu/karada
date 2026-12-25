# US food table (prototype)

Status 2026-12-25: built from the real USDA files. Prototype: the app does not load these files yet.

| File | Foods | Bytes | Gzipped |
|---|---|---|---|
| `us_foods.json` (all FNDDS foods) | 5,432 | 2,024,159 | 349,594 |
| `us_foods_core.json` (diary subset) | 1,238 | 429,469 | 106,358 |

Check: `python3 tools/us/check.py`

## Where the source of truth is (2026-12-25)
The editable table is `データ/元/us/foods.csv`, in the same columns as Japan (`データ/元/jp/foods.csv`).
`us_foods_core.json` is only the intermediate output of `build_us.py`; edit the CSV, not the JSON.
`import_us.js` made the first CSV from it. It refuses to overwrite an existing CSV without `--overwrite`
(see "Rebuilding the CSV" below). Niacin and `sug` are left blank in the CSV because the app's columns are defined
differently; see データの決まり.md.

    node tools/build_foods.js --region us            # validate
    node tools/build_foods.js --print --region us    # tools/out/us.js

## Rebuilding the CSV
`node tools/us/import_us.js --overwrite`, then `node tools/build_foods.js --write` (records the numbers in `データ/元/ids.lock`).

Hand edits to the CSV (names, portions, values, `確認` and so on) are discarded. What is kept:

- **Numbers (`us-0001`)**, because food logs refer to them. Foods are matched by `成分表番号` (the FDC id);
  the FNDDS description in `メモ` is used when ids are duplicated or the id has changed.
- **Search aliases (`言いかえ`)**, such as `coke` for Cola. They are only in the CSV.
- A new food gets the number after the highest one in the CSV and `ids.lock`. Numbers are never reused.
- A food that is gone from the JSON keeps its row, with `状態` = `廃止`. If it comes back it gets the same number.
- `前の名前`. When a name changes, the previous one is added (also when the previous one was a hand edit).
- Existing rows stay in place; new foods are appended.

It stops without writing anything when it cannot decide which food is which (duplicates; same short name but
different FDC id and description), when the CSV is missing numbers that `ids.lock` has, or when the result would
not pass validation (for example, two foods swapping names). Same food under a new id and description: set
`成分表番号` of the current row to the new id. Different foods: give one another name (`staples.txt`).

Test: `node tests/us_import.js`

## Row shape
`{meta, keys, cats, foods}`; each food is `{id (fdcId), n (short name), d (FNDDS description), c (index into cats),
p ([[portion label, grams]]), def ([label, grams]), v (37 values per 100 g), tsug (total sugars), sr (keys filled from SR Legacy)}`.

## Source
USDA FoodData Central, https://fdc.nal.usda.gov/download-datasets/ (public domain, CC0 1.0).
Suggested citation: U.S. Department of Agriculture, Agricultural Research Service.
FoodData Central, [year of release used]. fdc.nal.usda.gov.

| File | Release | Zipped bytes |
|---|---|---|
| https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_survey_food_json_2024-10-31.zip | FNDDS, 10/2024 | 3,835,292 |
| https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_json_2018-04.zip | SR Legacy, 04/2018 | 13,456,312 |

## Rebuild
Put the zips in their own directory outside the repo (do not unzip; the script reads them in memory), then:

    python3 -I tools/us/build_us.py --fndds <fndds.zip> --sr <sr.zip> --out <outdir>

Options: `--core-size 1200`, `--sug net|total`.

## Mapping notes
- Values are per 100 g, in karada's N order; null means no value.
- `sug` defaults to carbohydrate minus fibre. karada's column is Japanese 糖質 (available carbohydrate),
  not total sugars. Total sugars are kept separately as `tsug`.
- salt = sodium mg x 2.54 / 1000. Vitamin A is RAE. Niacin is mg niacin, not niacin equivalents.
- Vitamin E is alpha-tocopherol; vitamin K is phylloquinone only.
- n-3 / n-6 are sums of fatty acids. FNDDS 18:3 and 20:4 are not split by isomer, so these are approximate.
- pa and mn are filled from SR Legacy only for single-ingredient foods with a matching ingredient code whose
  energy, protein and fat also agree within 10% (so a cooked food does not take a raw ingredient's values).

## Core list
- First the 228 hand-picked foods in `staples.txt` (short name and default portion). This is a judgement, not usage data.
- Then each WWEIA category is filled up by a heuristic to 1,200. These names and choices have not been reviewed one by one.
- 2026-12-26: 38 often-eaten foods the first pick missed (cherries, asparagus, zucchini, edamame, beef jerky, kiwi ...) were copied by hand
  from `us_foods.json` into `us_foods_core.json` (values unchanged) and appended to `staples.txt`. A full rebuild with
  `--core-size 1200` would keep them as staples but drop 38 heuristic picks instead, so rebuild with `--core-size 1238`.
- Left out: human milk (no nutrient values), "Not included in a food category" and other survey-only ingredient rows
  (this also empties "Vegetables on a sandwich").

## Coverage (percent of rows with a value)
31 of 37 keys: 100% (human milk, the one food without values, rounds away).

| Key | FNDDS alone | All, after SR Legacy | Core |
|---|---|---|---|
| pa | 0 | 21 (1,137 foods) | 28 (339) |
| mn | 0 | 21 (1,150 foods) | 28 (338) |
| bio, iod, cr, mo | 0 | 0 | 0 |

FNDDS values are largely calculated from ingredients, so 100% coverage does not mean 100% measured.

## Known problems
- Identical nutrient values: 571 groups (758 extra rows) in the full file, 83 groups (92 extra rows) in core. No duplicate descriptions.
- "1 serving" (FNDDS "Quantity not specified" weight, no matching label) is the default for 2,654 foods (522 in core).
- 131 rows (46 in core) are raw foods, which include things rarely eaten raw (e.g. raw egg). 508 (301 in core) are generic "NFS / NS" entries.
- 961 full-file names are longer than 50 characters (14 in core). 10 full-file names still contain "NS as to".
- FNDDS "french fries, NFS" equals "from frozen, fried" (225 kcal), far below fast food (312). The staple "French fries" is the fast food one.
- Lard is 902 kcal per 100 g (full file only).

## 30 sample rows (name | category | default portion | kcal p f c salt)
```
Banana | Bananas | ['1 banana', 126] | [97, 0.7, 0.3, 22.7, 0]
Fried rice | Fried rice and lo/chow mein | ['1 cup', 198] | [174, 3.8, 3.2, 32.5, 0.92]
Multigrain bread | Yeast breads | ['1 medium or regular slice', 36] | [265, 13.4, 4.2, 43.3, 0.91]
Scrambled eggs, with butter | Eggs and omelets | ['1 egg', 55] | [182, 11.6, 14.6, 0.9, 0.67]
Yogurt, low fat, fruit | Yogurt, regular | ['1 6 oz container', 170] | [93, 4.6, 1.3, 15.7, 0.17]
Mayonnaise | Mayonnaise | ['1 tablespoon', 13.8] | [680, 1, 74.8, 0.6, 1.61]
Pancake syrup | Jams, syrups, toppings | ['1 tablespoon', 20] | [265, 0, 0.1, 69.6, 0.15]
Beef, ground | Ground beef | ['1 serving', 85] | [261, 25.6, 16.8, 0, 0.97]
Shrimp, boiled | Shellfish | ['1 serving', 85] | [90, 17.2, 1.3, 1.1, 0.63]
Green beans | String beans | ['1 cup', 145] | [55, 1.5, 2.9, 5.7, 0.52]
Cheese pizza slice, thin crust | Pizza | ['1 piece, NFS', 86] | [266, 11.4, 9.7, 33.3, 1.37]
Nachos | Nachos | ['1 serving', 125] | [265, 7.6, 15.8, 23.8, 1.24]
Salmon nigiri | Egg rolls, dumplings, sushi | ['1 piece', 35] | [107, 8.9, 1.7, 13.4, 0.81]
Chocolate cake | Cakes and pies | ['1 regular or small piece/slice, 2+ layer cake', 175] | [345, 3.3, 15.2, 52.2, 0.75]
Sweet tea | Tea | ['1 cup (8 fl oz)', 248] | [32, 0, 0, 7.9, 0.01]
Apple cider | Apple juice | ['1 serving', 248] | [46, 0.1, 0.1, 11.3, 0.01]
Water, bottled, plain | Bottled water | ['1 bottle (12 fl oz)', 360] | [0, 0, 0, 0, 0.01]
Cereal or granola bar (Quaker Granola Bites) | Cereal bars | ['1 pouch', 20] | [451, 7.2, 17.5, 66.3, 0.42]
Venison sausage | Cold cuts and cured meats | ['1 patty', 35] | [312, 20.2, 25.1, 0, 2.11]
Sports drink, low calorie (Gatorade G2) | Diet sport and energy drinks | ['1 serving', 480] | [8, 0.1, 0, 1.9, 0.11]
Imitation crab meat | Fish | ['1 serving', 85] | [95, 7.6, 0.5, 15, 1.34]
Coconut water, sweetened | Fruit drinks | ['1 can', 360] | [37, 0.2, 0, 9.1, 0.06]
Macaroni or noodles with cheese and tomato | Macaroni and cheese | ['1 cup', 230] | [148, 3.9, 6.5, 18.7, 0.33]
Milk | Milk, reduced fat | ['1 cup', 244] | [52, 3.3, 2.1, 4.8, 0.1]
Vegetable and fruit juice drink, with high vitamin C, diet | Other diet drinks | ['1 serving', 240] | [4, 0, 0, 1.1, 0.04]
Lasagna with chicken or turkey | Pasta mixed dishes, excludes macaroni and cheese | ['1 cup', 250] | [205, 13.7, 10.4, 14, 0.98]
Potato chips, plain | Potato chips | ['1 small single serving bag', 28] | [532, 6.4, 34, 53.8, 1.34]
Rice croquette | Rice mixed dishes | ['1 croquette (1-1/2" dia, 2" high)', 62] | [154, 3.4, 6.6, 20.1, 1.06]
Atole de chocolate | Smoothies and grain drinks | ['1 cup', 248] | [103, 1.8, 1.8, 20.3, 0.08]
Taco sauce | Tomato-based condiments | ['1 packet', 9] | [11, 1.2, 0.7, 0.7, 1.45]
```
