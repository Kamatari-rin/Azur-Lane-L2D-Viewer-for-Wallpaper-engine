namespace NagamiViewer;

using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class ViewerWindow : Form
{
    private readonly Options options;
    private readonly LauncherLog log;
    private readonly SingleInstance instance;
    private readonly ViewerBackend backend;
    private readonly WebView2 web = new() { Dock = DockStyle.Fill, Visible = false, DefaultBackgroundColor = Color.FromArgb(17, 21, 28) };
    private readonly Label status = new() { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
        Text = "Starting local Viewer…", ForeColor = Color.White, BackColor = Color.FromArgb(17, 21, 28) };
    private readonly CancellationTokenSource startupCancellation = new();
    private Task? startup;
    private Uri? origin;
    private string? closeId;
    private TaskCompletionSource<bool>? closeReply;
    private bool closing;
    private bool canClose;
    private bool disposed;
    private bool failed;
    private bool restored;
    private bool fullScreen;
    private bool changingLayout;
    private FormWindowState previousState;
    private FormWindowState lastWindowState;
    private static readonly Size InitialSize = new(1150, 750);
    private Size normalSize = InitialSize;
    public int ExitCode => failed ? 1 : 0;

    public ViewerWindow(Options options, LauncherLog log, SingleInstance instance)
    {
        this.options = options;
        this.log = log;
        this.instance = instance;
        backend = new(options, log);
        Text = Program.Title;
        ShowIcon = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        Size = normalSize;
        MinimumSize = new Size(480, 360);
        Controls.Add(web);
        Controls.Add(status);
        Resize += (_, _) => CaptureNormalSize();
        backend.ExitedUnexpectedly += () => OnWindowThread(() =>
        {
            if (origin != null && !canClose)
                Fail("The local server stopped. Pending changes might not have been saved. Close the Viewer and start it again.");
        });
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        RestoreLayout(JsonSerializer.SerializeToElement(new { width = InitialSize.Width, height = InitialSize.Height }));
        instance.Listen(() => OnWindowThread(ActivateWindow), log);
        startup = StartAsync();
    }

    private async Task StartAsync()
    {
        try
        {
            log.Write($"Starting Windows launcher (PID {Environment.ProcessId}).");
            string runtime;
            try { runtime = CoreWebView2Environment.GetAvailableBrowserVersionString(); }
            catch (Exception error) when (error is WebView2RuntimeNotFoundException or COMException)
            {
                throw new LauncherException("Microsoft Edge WebView2 Runtime is missing or unavailable. Install the Evergreen WebView2 Runtime and retry.", "webview-runtime");
            }
            log.Write("WebView2 runtime " + runtime);
            origin = await backend.StartAsync(startupCancellation.Token);
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(options.Data, "webview"))
                .WaitAsync(TimeSpan.FromSeconds(20), startupCancellation.Token);
            await web.EnsureCoreWebView2Async(environment).WaitAsync(TimeSpan.FromSeconds(20), startupCancellation.Token);
            var core = web.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.NavigationStarting += (_, args) => args.Cancel = !IsViewerPage(args.Uri);
            core.FrameNavigationStarting += (_, args) => args.Cancel = !IsViewerPage(args.Uri);
            core.NewWindowRequested += (_, args) => args.Handled = true;
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (_, args) =>
            {
                if (!IsLocalResource(args.Request.Uri))
                    args.Response = environment.CreateWebResourceResponse(null, 403, "Local Viewer only", "");
            };
            core.WebMessageReceived += ReceiveMessage;
            core.NavigationCompleted += (_, args) =>
            {
                if (args.IsSuccess)
                {
                    if (canClose) return;
                    status.Visible = false;
                    web.Visible = true;
                    web.Focus();
                    log.Write("Viewer document loaded.");
                }
                else if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    Fail("The local Viewer page could not load. Restart the launcher and check its diagnostics.");
            };
            core.ProcessFailed += (_, args) =>
            {
                log.Write("WebView2 process failure: " + args.ProcessFailedKind);
                if (args.ProcessFailedKind is CoreWebView2ProcessFailedKind.BrowserProcessExited
                    or CoreWebView2ProcessFailedKind.RenderProcessExited
                    or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                    Fail("The Viewer renderer stopped responding. Pending changes might not have been saved. Close the Viewer and start it again.");
            };
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "if (window === window.top) Object.defineProperty(window, 'nagamiDesktop', { value: true });");
            startupCancellation.Token.ThrowIfCancellationRequested();
            core.Navigate(origin.AbsoluteUri);
        }
        catch (OperationCanceledException) when (startupCancellation.IsCancellationRequested) { }
        catch (Exception error)
        {
            log.Write("Startup failure: " + (error is LauncherException failure ? failure.DiagnosticCode : error.GetType().Name));
            backend.Dispose();
            Fail(error is LauncherException ? error.Message :
                "The Viewer window could not initialize. Check the WebView2 Runtime and the local diagnostics.");
        }
    }

    private bool IsLocalResource(string uri) =>
        Uri.TryCreate(uri, UriKind.Absolute, out var address) &&
        (address.Scheme is "data" or "blob" || IsOrigin(address));

    private bool IsOrigin(Uri uri) => origin != null && uri.Scheme == origin.Scheme &&
        uri.Host == origin.Host && uri.Port == origin.Port && uri.UserInfo.Length == 0;

    private bool IsViewerPage(string uri) => Uri.TryCreate(uri, UriKind.Absolute, out var address) &&
        IsOrigin(address) && address.AbsolutePath is "/" or "/index.html";

    private void ReceiveMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (!IsViewerPage(args.Source) || args.WebMessageAsJson.Length > 1024) return;
        try
        {
            using var json = JsonDocument.Parse(args.WebMessageAsJson);
            var message = json.RootElement;
            if (!message.TryGetProperty("type", out var type)) return;
            switch (type.GetString())
            {
                case "ready":
                    if (!restored)
                    {
                        restored = true;
                        if (message.TryGetProperty("window", out var layout)) RestoreLayout(layout);
                    }
                    break;
                case "toggleFullscreen":
                    if (closeReply == null) ToggleFullscreen();
                    break;
                case "leaveFullscreen":
                    if (fullScreen && closeReply == null) ToggleFullscreen();
                    break;
                case "closed":
                    if (closeReply != null && message.TryGetProperty("requestId", out var id) && id.GetString() == closeId &&
                        message.TryGetProperty("saved", out var saved) && saved.ValueKind is JsonValueKind.True or JsonValueKind.False)
                        closeReply.TrySetResult(saved.GetBoolean());
                    break;
            }
        }
        catch (Exception error) when (error is JsonException or InvalidOperationException) { }
    }

    private void OnWindowThread(Action action)
    {
        try
        {
            if (!IsDisposed && IsHandleCreated) BeginInvoke(action);
        }
        catch (InvalidOperationException) { }
    }

    private void ActivateWindow()
    {
        if (WindowState == FormWindowState.Minimized) ShowWindow(Handle, 9); // SW_RESTORE
        Activate();
        if (!SetForegroundWindow(Handle)) FlashWindow(Handle, true);
    }

    private void CaptureNormalSize()
    {
        if (changingLayout || fullScreen || WindowState == FormWindowState.Minimized) return;
        lastWindowState = WindowState;
        if (WindowState == FormWindowState.Normal)
            normalSize = new Size(Size.Width * 96 / DeviceDpi, Size.Height * 96 / DeviceDpi);
    }

    private void RestoreLayout(JsonElement layout)
    {
        if (layout.ValueKind != JsonValueKind.Object || !layout.TryGetProperty("width", out var width) ||
            !layout.TryGetProperty("height", out var height) || !width.TryGetInt32(out var w) ||
            !height.TryGetInt32(out var h) || w is < 320 or > 8192 || h is < 240 or > 8192)
            return;
        var area = Screen.FromHandle(Handle).WorkingArea;
        var size = new Size(Math.Min(area.Width, w * DeviceDpi / 96), Math.Min(area.Height, h * DeviceDpi / 96));
        Bounds = new Rectangle(area.X + (area.Width - size.Width) / 2, area.Y + (area.Height - size.Height) / 2,
            size.Width, size.Height);
        if (!layout.TryGetProperty("state", out var state)) return;
        if (state.GetString() == "maximized") WindowState = FormWindowState.Maximized;
        if (state.GetString() == "fullscreen") ToggleFullscreen();
    }

    private void ToggleFullscreen()
    {
        changingLayout = true;
        if (!fullScreen)
        {
            previousState = WindowState;
            var screen = Screen.FromHandle(Handle);
            WindowState = FormWindowState.Normal;
            fullScreen = true;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = screen.Bounds;
        }
        else
        {
            fullScreen = false;
            FormBorderStyle = FormBorderStyle.Sizable;
            RestoreLayout(JsonSerializer.SerializeToElement(new { width = normalSize.Width, height = normalSize.Height }));
            WindowState = previousState;
        }
        changingLayout = false;
        CaptureNormalSize();
        web.Focus();
    }

    protected override bool ProcessCmdKey(ref Message message, Keys keys)
    {
        if (closeReply == null && keys == Keys.F11)
        {
            ToggleFullscreen();
            return true;
        }
        return base.ProcessCmdKey(ref message, keys);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (canClose || e.CloseReason == CloseReason.WindowsShutDown) return;
        e.Cancel = true;
        if (!closing) _ = RequestCloseAsync();
    }

    private async Task RequestCloseAsync()
    {
        closing = true;
        if (failed || web.CoreWebView2 == null || !web.Visible)
        {
            startupCancellation.Cancel();
            if (startup != null) await startup;
            FinishClose();
            return;
        }

        closeId = Guid.NewGuid().ToString("N");
        closeReply = new(TaskCreationOptions.RunContinuationsAsynchronously);
        var state = fullScreen ? "fullscreen" : lastWindowState == FormWindowState.Maximized ? "maximized" : "normal";
        var layout = new { version = 1, width = Math.Clamp(normalSize.Width, 320, 8192),
            height = Math.Clamp(normalSize.Height, 240, 8192), state };
        web.Enabled = false;
        Text = Program.Title + " — saving…";
        var saved = false;
        try
        {
            web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "close", requestId = closeId, window = layout }));
            saved = await closeReply.Task.WaitAsync(TimeSpan.FromSeconds(18));
        }
        catch (Exception error) when (error is TimeoutException or InvalidOperationException or COMException)
        {
            log.Write("Close acknowledgement unavailable: " + error.GetType().Name);
        }
        if (saved)
        {
            log.Write("Profile flush confirmed.");
            FinishClose();
            return;
        }

        log.Write("Close requested with an unconfirmed profile write.");
        var choice = MessageBox.Show(this,
            "The profile could not confirm all pending changes. Choose Cancel to keep the Viewer open and use User profile → Retry Saving or export the settings. Choose OK to close anyway.",
            Program.Title, MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
        closeId = null;
        closeReply = null;
        if (choice == DialogResult.OK) FinishClose();
        else
        {
            closing = false;
            Text = Program.Title;
            web.Enabled = true;
            web.Focus();
        }
    }

    private void FinishClose()
    {
        canClose = true;
        BeginInvoke(Close);
    }

    private void Fail(string message)
    {
        if (failed || canClose || startupCancellation.IsCancellationRequested) return;
        if (closeReply != null)
        {
            closeReply.TrySetResult(false);
            return;
        }
        failed = true;
        status.Text = "Viewer unavailable. Close the window to end this session.";
        if (!web.Visible) status.Visible = true;
        MessageBox.Show(this, message + "\n\nDiagnostics: " + log.FilePath,
            Program.Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        if (!web.Visible) FinishClose();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && !disposed)
        {
            disposed = true;
            startupCancellation.Cancel();
            web.Dispose();
            backend.Dispose();
            startupCancellation.Dispose();
        }
        base.Dispose(disposing);
    }

    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool FlashWindow(IntPtr window, bool invert);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr window, int command);
}
