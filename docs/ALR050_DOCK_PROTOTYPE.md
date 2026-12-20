# ALR-050 Dock prototype

The Dock prototype applies confirmed Nagami JP card decoration to Napoli (69902) and Golden Hind (960003) only. Each card keeps its existing local skin portrait and adds optional local layers for the card background, frame, rarity icon, hull icon and faction icon. Missing layers are removed without hiding the card or affecting Live2D.

The preparation command downloads the small confirmed set once into the ignored assets/dock-ui directory:

    py get_dock_assets.py

Use py get_dock_assets.py --dry-run to inspect routes without downloading. The generated assets/dock-ui/manifest.json records the source URL and local status. The viewer reads only these local paths when opening Dock, so an offline restart does not request the Nagami origin for decoration layers.

The prototype is deliberately limited to the two confirmed ship IDs. Other ships retain their existing card layout. Portrait choice, selected skin, navigation, animations and voice handling use their existing paths.
