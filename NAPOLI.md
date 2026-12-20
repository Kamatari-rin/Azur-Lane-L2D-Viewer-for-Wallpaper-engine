# Napoli JP local viewer

This fork adds a local Nagami setup for Napoli `nabulesi_3`. All game-derived assets are prepared on the owner's machine. The generated `assets/nabulesi_3` folder and skin-list JavaScript files are ignored by Git and must remain private.

## Prepare the local package

Requirements are Windows, Python 3.10 or newer, an internet connection during preparation, the extracted Napoli directory, and the locally prepared Japanese WAV files. The default batch paths match sibling `AzurLaneResearch` and `AzurLaneLocalData` checkouts.

From Explorer, run `setup-napoli.bat`, accept the shown paths, and wait for the verification summary. Or from PowerShell run:

```powershell
python setup_napoli.py `
  --local-assets "C:\Projects\AzurLaneResearch\extracted\nabulesi_3" `
  --voice-root "C:\Projects\AzurLaneLocalData\JP\Napoli\cue_extracted"
```

The setup validates pinned JP model, animator and state JSON; fetches the 102 referenced JP motion files; copies MOC3, three textures and physics from the local extracted package; and copies readable WAVs from the three recognized Napoli cue banks. Conflicting existing files are left untouched and reported. No game-derived assets, voices or extra runtime libraries belong in a commit.

## Launch offline

After setup, disconnect from the internet if desired. Run `run-local.bat`, or from PowerShell run:

```powershell
python run_local.py
```

The launcher checks the local files, starts an HTTP server bound only to `127.0.0.1`, and opens Microsoft Edge. Press Ctrl+C in the console to stop the server. No server is installed as a service.

In **Viewer**, Napoli starts with its login motion and returns to idle. Nagami's existing pointer controller handles taps and forwards pointer movement; the **Animations** tab lists its motion groups for manual playback. In **Quotes**, select a motion or select one of the **Local Japanese voices** buttons. Voice buttons show the source cue and bank only. The original Japanese cue-to-motion relationship is not known for every line, so other WAVs are intentionally left unbound. Only the existing confirmed `touch_head → cv-69902/touch_head_2` mapping can play automatically. The viewer currently exposes 102 JP motion groups/files and 77 local Japanese WAV cues.

## Verification

The launcher and package preparation have automated Python tests in `tests/`. The Windows Edge check used a loopback-only page with external hosts blocked. It loaded the local MOC3, textures, physics and motion data, started idle, completed `idle → touch_idle1 → idle1 → touch_idle2 → idle2` using pointer events, triggered `touch_body` and `touch_special` with pointer taps, played manual `touch_head` and `touch_drag3`, and advanced playback for WAVs from all three banks. A short drag ending over the tested `TouchIdle1` area returned to idle without starting another action, so physical drag-to-motion routing remains unverified. This Edge smoke test confirmed decoded playback progressing in the browser. Audible output through a physical audio device was not assessed in headless mode.
