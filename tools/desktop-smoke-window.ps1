$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class ViewerWindowTest {
    public delegate bool Visit(IntPtr hwnd, IntPtr parameter);
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct MonitorInfo { public int Size; public Rect Monitor, Work; public int Flags; }
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, int flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int action);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wparam, IntPtr lparam);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] public static extern bool EnumWindows(Visit visit, IntPtr parameter);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hwnd, Visit visit, IntPtr parameter);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int length);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int length);
    public static object[] Dialog(int pid) {
        IntPtr dialog = IntPtr.Zero;
        var text = new StringBuilder(2048);
        EnumWindows((hwnd, _) => {
            uint owner;
            GetWindowThreadProcessId(hwnd, out owner);
            if (owner != pid) return true;
            var name = new StringBuilder(64);
            GetClassName(hwnd, name, 64);
            if (name.ToString() != "#32770") return true;
            dialog = hwnd;
            EnumChildWindows(hwnd, (child, __) => {
                var caption = new StringBuilder(2048);
                GetWindowText(child, caption, 2048);
                text.AppendLine(caption.ToString());
                return true;
            }, IntPtr.Zero);
            return false;
        }, IntPtr.Zero);
        return new object[] { dialog.ToInt64(), text.ToString() };
    }
}
'@
[void][ViewerWindowTest]::SetThreadDpiAwarenessContext([IntPtr](-4))
[Console]::WriteLine('{}')
while ($line = [Console]::ReadLine()) {
    try {
        $request = ConvertFrom-Json $line
        $process = Get-Process -Id $request.process -ErrorAction Stop
        $window = $process.MainWindowHandle
        $result = @{}
        switch ($request.action) {
            'close' { $result.ok = [ViewerWindowTest]::PostMessage($window, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
            'minimize' { [void][ViewerWindowTest]::ShowWindow($window, 6) }
            'maximize' { [void][ViewerWindowTest]::ShowWindow($window, 3) }
            'resize' {
                $result.ok = [ViewerWindowTest]::SetWindowPos($window, [IntPtr]::Zero, 0, 0, $request.width, $request.height, 0x16)
            }
            'dialog' { $result.text = ([ViewerWindowTest]::Dialog($process.Id))[1] }
            'dismiss' {
                $dialog = [IntPtr](([ViewerWindowTest]::Dialog($process.Id))[0])
                $result.ok = [ViewerWindowTest]::PostMessage($dialog, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
            }
            'inspect' {
                $rect = New-Object ViewerWindowTest+Rect
                [void][ViewerWindowTest]::GetWindowRect($window, [ref]$rect)
                $info = New-Object ViewerWindowTest+MonitorInfo
                $info.Size = 40
                [void][ViewerWindowTest]::GetMonitorInfo([ViewerWindowTest]::MonitorFromWindow($window, 2), [ref]$info)
                $result = @{ dpi = [ViewerWindowTest]::GetDpiForWindow($window)
                    width = $rect.Right - $rect.Left; height = $rect.Bottom - $rect.Top
                    monitorWidth = $info.Monitor.Right - $info.Monitor.Left; monitorHeight = $info.Monitor.Bottom - $info.Monitor.Top
                    minimized = [ViewerWindowTest]::IsIconic($window); maximized = [ViewerWindowTest]::IsZoomed($window)
                    foreground = ([ViewerWindowTest]::GetForegroundWindow() -eq $window) }
            }
            'backend' {
                $result.pid = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $($process.Id) AND Name = 'python.exe'").ProcessId
            }
        }
        [Console]::WriteLine((ConvertTo-Json $result -Compress))
    } catch { [Console]::WriteLine((ConvertTo-Json @{ error = $_.Exception.Message } -Compress)) }
}
