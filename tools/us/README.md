# US food table (prototype)

Status 2026-12-25: the script is written and run only against a small synthetic input.
It has NOT been run on real USDA data, so there are no us_foods*.json files yet.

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
- pa and mn are filled from SR Legacy only for single-ingredient foods with a matching ingredient code.
