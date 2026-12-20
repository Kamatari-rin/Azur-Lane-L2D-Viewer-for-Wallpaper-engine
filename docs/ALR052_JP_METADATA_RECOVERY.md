# ALR-052 JP metadata recovery

The source used by ALR-051 was the older local `JP/sharecfgdata/ship_data_statistics.json` snapshot. It had 3,944 rows but no entries for ten installed groups. Current Nagami data is schema version 4 at `https://data.nagami.moe/ships/JP/ships.json`, selected by `datasets.ships` in `https://data.nagami.moe/current.json`. It has 913 ship records and carries explicit `groupId`, `name`, `rarity`, `hullType`, `nationality` and `handbookType` fields.

Preparation is reproducible with one command. It fetches the current JP data only when explicitly run, caches the source locally under ignored assets, and joins metadata strictly by `groupId` to installed `dock-catalog.json` ship IDs:

    py get_dock_assets.py --fetch-current

For an already downloaded current file, use `py get_dock_assets.py --metadata assets/dock-source/ships-JP.json`. Dock runtime reads only local generated metadata and PNG paths.

The run matched all 165 installed ship groups, including all ten that were unmatched in ALR-051. Names, rarity metadata, frame, background, class and faction routes were generated from the explicit JP fields and the verified Nagami route tables. Existing shared PNG cache was reused. No downloaded JP catalogue or game images are tracked.

Recovered IDs and Japanese names

| shipId | JP name | rarity | hullType | nationality |
| --- | --- | --- | ---: | ---: |
| 30409 | 安土 | 6 | 4 | 3 |
| 10720 | ベニントン | 5 | 7 | 1 |
| 81801 | シェルブール | 5 | 18 | 8 |
| 40507 | ゲッツ・フォン・ベルリヒンゲン | 6 | 5 | 4 |
| 80110 | ル・ファンタスク | 6 | 1 | 8 |
| 960017 | メルクーリィ | 5 | 23 | 96 |
| 70213 | モロトフ | 5 | 2 | 7 |
| 80504 | ノルマンディー | 6 | 5 | 8 |
| 960019 | セリミエ | 5 | 24 | 96 |
| 40815 | U-2501 | 6 | 8 | 4 |
