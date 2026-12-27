# Windows application launcher

Run **setup-viewer-shortcut.cmd** once from the Viewer installation. It builds the x64 launcher and creates **Azur Lane Viewer** on your desktop. Double-click that shortcut for normal use. The Windows window starts its own local Python backend without a console and opens the existing Viewer inside WebView2.

The one-time build requires the .NET 8 SDK and access to the pinned WebView2 SDK package, either through NuGet or a local package cache. A built launcher requires the x64 .NET 8 Desktop Runtime, Microsoft Edge Evergreen WebView2 Runtime, Python 3.10+ and the local Viewer packages. Run **setup-napoli.bat** if the existing local Napoli package needs preparation. Once those prerequisites are present, opening the app uses local resources.

Keep the published files in `desktop/bin/app` relative to the installation. After moving the installation, run **setup-viewer-shortcut.cmd** again to point the desktop shortcut at the new location. The shortcut and launcher use absolute paths and support Windows paths with spaces and Cyrillic. The existing `run_local.py` and direct `index.html` workflows are still available.

## Window and profile

The launcher uses the same `%LOCALAPPDATA%\NagamiViewer\profile\profile.json` as `run_local.py`. Dock State, favorites, preferred skins and model transforms are carried over through that file. Normal window width and height in device-independent units and the Normal, Maximized or Fullscreen state are also saved in the file profile. A saved normal size is fitted to the current monitor work area. The window opens centered. The standard title bar supports maximize and restore. Press **F11** to enter or leave full screen, or **Escape** to leave it.

Launching the same profile again restores the existing window and requests foreground activation. Windows can deny the foreground request, in which case the app flashes its taskbar entry. Each Windows session can have a separate instance, and explicitly selected profiles can be tested independently. The launcher's mutex and same-user activation pipe identify the session and profile. Each backend uses a fresh loopback port and reports it to its parent over a private pipe.

To run a synthetic acceptance profile, create a separate shortcut from the same installation. For example, from a command prompt:

```bat
setup-viewer-shortcut.cmd --profile-dir "%LOCALAPPDATA%\NagamiViewer\ALR-111 test profile" --shortcut-name "Azur Lane Viewer - ALR-111"
```

The published executable accepts the same `--profile-dir` option and `--python` with an absolute path to a Python executable. It also accepts `--create-shortcut` with an optional `--shortcut-name` if a new build is already available.

## Closing

Use the window's close button or **Alt+F4**. The host asks the Viewer to capture the latest Dock search and visible scroll anchor and to finish any profile writes, including favorites and transformations submitted with **Save**. It keeps Python running until the Viewer acknowledges the file write. If confirmation fails, the window offers to stay open. Use the profile status, **Retry Saving** or the profile export to preserve your work. Closing anyway is an explicit choice.

When the window closes, its WebView is disposed and its private pipe to Python closes. Python shuts down on EOF even if the host process is terminated. On a normal close the host waits, then stops only the Python process it started if it exceeds the cleanup deadline. Forced termination or Windows shutdown can interrupt unconfirmed writes. The file profile retains its atomic revision and backup behavior. An open Adjust Model draft still requires **Save**.

## Diagnostics and host choice

Startup errors are shown in the application window. Check the message for missing Python, incomplete Viewer files, WebView2 availability or loopback startup. Diagnostic logs are under `%LOCALAPPDATA%\NagamiViewer\desktop\<instance>\launcher.log`. They record lifecycle events, runtime version, the owned process and port, and failure categories. Profile values, request contents and per-skin settings are excluded.

The Edge App Mode probe opened a standalone WebGL Viewer window on the local backend. The WebView2 probe loaded the same page and exposed a direct host messaging channel. WinForms with WebView2 provides a native close event and explicit save confirmation before teardown, while keeping the existing HTTP profile and rendering paths. Its WebView permits requests to the launcher-owned loopback origin. WebView2 maintains its own browser cache and uses the installed Evergreen runtime. [WebView2 WinForms integration](https://learn.microsoft.com/en-us/microsoft-edge/webview2/get-started/winforms)

Run `node tools/smoke-desktop-launcher.cjs` after publishing on an interactive Windows desktop with the local JP packages. It creates a synthetic profile and a temporary relocated installation, and uses WebView2 debugging only for the test process. [Local examples for each renderer](skin-transforms.md)
