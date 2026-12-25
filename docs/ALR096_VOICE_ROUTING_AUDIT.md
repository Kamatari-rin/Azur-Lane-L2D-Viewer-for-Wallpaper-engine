# ALR-096 offline voice routing audit

Run `npm run audit:resources` to run the existing Skin resource audit and the voice route audit together. `npm run audit:voice-routing` runs only the voice route report. The reports are local and ignored by Git at `reports/voice-routing-audit.json` and `reports/voice-routing-audit.md`.

The audit builds identity from `ShipSkinRepository`, joins known Dock package folders, parses each local `voice-index.json`, validates action/cue strings, and checks each resolved `sounds/<cue>.ogg` as a non-empty regular file. It then resolves effective Static voice routes using the selected Skin's rows and default Skin inheritance, and checks each recorded audio path. Ship/Skin source identities and available provenance are retained. No network requests or resource extraction are performed.

For the local snapshot at ALR-096 implementation time, all 2,539 repository Skin identities were audited. The Dock catalog identifies 464 package folders. Of those, 241 have valid voice indexes and 223 have no index file. The valid indexes contain 8,127 actions, and all 8,127 indexed OGG paths exist and are non-empty. No malformed index mappings or indexed OGG path failures were found. Verified Static fallback routes cover 2,422 Skins, including 5,802 effective action routes where an installed package index is missing or invalid. The shared/base inheritance route accounts for 29,429 verified effective action entries across non-default Skin identities.

There are 87 Skins with no confirmed voice source and 20 with unknown voice coverage. These groups are detailed per Skin in the local report. The audit does not call absent metadata proof that audio is absent. File presence does not prove codec decoding or audible playback.

No additional runtime fallback was added. The local audit found no valid-index-to-missing-OGG cases that would benefit from fallback after audio load failure. If such a route occurs in another asset set, the report labels that ALR-095's missing-index fallback cannot repair it and records whether a matching Static candidate exists. This is reported as a distinct runtime follow-up candidate, not counted as fixed.
