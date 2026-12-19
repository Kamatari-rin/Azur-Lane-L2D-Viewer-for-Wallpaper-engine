Azur Lane Live2D Viewer (Wallpaper Engine)
==========================================

Voraussetzungen
---------------
- Windows 10 oder Windows 11 (curl.exe ist vorinstalliert)
- Python 3 (ohne zusaetzliche pip-Pakete)
  Falls Python fehlt: https://python.org
  Bei der Installation "Add python.exe to PATH" aktivieren.

Alle Skins & Hintergruende laden / aktualisieren
------------------------------------------------
1. Doppelklick auf update.bat
   (oder im Projektordner: py get_all_skins.py bzw. python get_all_skins.py)
2. Beim ersten Lauf werden fehlende Modelle, Texturen, states.json,
   Voicelines und Hintergruende geladen sowie js/charData.js und
   js/backgroundData.js aktualisiert.
3. Spaetere Laeufe pruefen ueber assets\.last_changelog_run automatisch
   auf neue Patches und laden nur aktualisierte Skins neu.

Einzelnen Skin gezielt suchen & laden
-------------------------------------
Im Projektordner ausfuehren:
  py get_skin.py
(oder: python get_skin.py)

Hinweise vor dem Veroeffentlichen
---------------------------------
- Keine alten .bak-Dateien mitpacken.
- Wenn assets\ leer ausgeliefert wird, auch keine alte
  assets\.last_changelog_run beilegen (wird beim ersten Start neu erzeugt).
- Falls Voicelines in Wallpaper Engine stumm bleiben, in den
  Display-Einstellungen ("Choose Display") pruefen, ob der Monitor
  stummgeschaltet ist.
