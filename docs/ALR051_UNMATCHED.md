# ALR-051 unmatched installed groups

The local Dock contains 165 ship groups. The JP source used for the full preparation contains no record whose `id` starts with any of these ten installed `shipId` values. Exact ID and prefix checks were performed against all 3,944 source records. No alternate row form was found, so no names, rarity or decoration routes were invented.

| shipId | local display name | result |
| --- | --- | --- |
| 30409 | Azuchi - Testing Courage in Crimson | absent from source |
| 10720 | Bennington - Sunshine Chaser | absent from source |
| 81801 | Cherbourg - What's Inside the Bear | absent from source |
| 40507 | Götz von Berlichingen - Rapture Beneath the Blood Moon | absent from source |
| 80110 | Le Fantasque - Fantastic Cinderella | absent from source |
| 960017 | Merkuriy - Envoy Angel of Love | absent from source |
| 70213 | Molotov - A Vacation Worth Every Last Point | absent from source |
| 80504 | Normandie - Who Shall be Conquered Tonight? | absent from source |
| 960019 | Selimiye - Seer in a Bind | absent from source |
| 40815 | U-2501 - Treasure Behind the Water Curtain | absent from source |

Coverage remains 155/165 because this local JP metadata snapshot does not include these records. The viewer keeps their English names and neutral Dock fallback. A newer JP `ships.json` or equivalent metadata containing these `groupId` records can be passed to the same preparation command later.
