namespace NagamiViewer;

using System.Diagnostics;
using System.Text;
using System.Text.Json;

internal sealed class ViewerBackend(Options options, LauncherLog log) : IDisposable
{
    private Process? process;
    public event Action? ExitedUnexpectedly;

    public async Task<Uri> StartAsync(CancellationToken cancellation)
    {
        var script = Path.Combine(options.Root, "run_local.py");
        if (!File.Exists(script) || !File.Exists(Path.Combine(options.Root, "user_profile.py")))
            throw new LauncherException("Viewer files are missing. Keep desktop/bin/app inside the Viewer installation and rebuild the shortcut.", "missing-files");
        var python = await FindPythonAsync(cancellation);
        cancellation.ThrowIfCancellationRequested();
        process = Start(python, ["-u", "-X", "utf8", script, "--managed", "--profile-dir", options.Profile], true);
        process.Exited += (_, _) => ExitedUnexpectedly?.Invoke();
        process.EnableRaisingEvents = true;

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        try
        {
            var line = await process.StandardOutput.ReadLineAsync(timeout.Token);
            if (line == null)
                throw new LauncherException("Python stopped before the local server was ready. Check the Viewer files and profile directory.", "backend-exit");
            using var response = JsonDocument.Parse(line);
            var root = response.RootElement;
            if (root.TryGetProperty("error", out var error))
            {
                if (error.GetString() == "package")
                    throw new LauncherException("The local Viewer package is incomplete.\n\n" + root.GetProperty("detail").GetString(), "missing-package");
                throw new LauncherException("The local server could not start. Check the profile directory and local loopback access.", "backend-init");
            }
            if (!root.TryGetProperty("port", out var value) || !value.TryGetInt32(out var port) || port is < 1 or > 65535)
                throw new LauncherException("The local server gave an invalid startup reply.", "backend-readiness");

            var uri = new Uri($"http://127.0.0.1:{port}/");
            using var handler = new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false };
            using var http = new HttpClient(handler);
            using var probe = await http.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            probe.EnsureSuccessStatusCode();
            log.Write($"Backend ready (PID {process.Id}, port {port}).");
            return uri;
        }
        catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
        {
            throw new LauncherException("The local server did not become ready in 20 seconds. Check the Viewer files and storage access.", "backend-timeout");
        }
        catch (Exception error) when (error is JsonException or HttpRequestException)
        {
            throw new LauncherException("The local server could not be verified. Check the Viewer files and local loopback access.", "backend-readiness");
        }
    }

    private async Task<string> FindPythonAsync(CancellationToken cancellation)
    {
        var candidates = new List<(string Path, string[] Arguments)>();
        if (options.Python != null)
        {
            if (File.Exists(options.Python)) candidates.Add((options.Python, []));
        }
        else
        {
            var directories = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator)
                .Select(entry => entry.Trim('"')).Where(Path.IsPathFullyQualified);
            foreach (var directory in directories)
            {
                if (Path.GetFileName(Path.TrimEndingDirectorySeparator(directory)).Equals("WindowsApps", StringComparison.OrdinalIgnoreCase))
                    continue;
                var python = Path.Combine(directory, "python.exe");
                var launcher = Path.Combine(directory, "py.exe");
                if (File.Exists(python)) candidates.Add((python, []));
                if (File.Exists(launcher)) candidates.Add((launcher, ["-3"]));
            }
            var systemLauncher = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "py.exe");
            if (File.Exists(systemLauncher)) candidates.Add((systemLauncher, ["-3"]));
        }

        foreach (var (path, arguments) in candidates)
        {
            cancellation.ThrowIfCancellationRequested();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
            timeout.CancelAfter(TimeSpan.FromSeconds(4));
            try
            {
                using var probe = Start(path, [.. arguments, "-I", "-X", "utf8", "-c",
                    "import sys; sys.version_info >= (3, 10) and print(sys.executable)"], false);
                try
                {
                    var executable = await probe.StandardOutput.ReadLineAsync(timeout.Token);
                    await probe.WaitForExitAsync(timeout.Token);
                    if (probe.ExitCode == 0 && executable != null && File.Exists(executable)) return executable;
                }
                catch (OperationCanceledException)
                {
                    if (!probe.HasExited) KillOwned(probe);
                    cancellation.ThrowIfCancellationRequested();
                }
            }
            catch (System.ComponentModel.Win32Exception) { }
        }
        throw new LauncherException("Python 3.10 or newer was not found. Install Python with its Windows launcher or add Python to PATH, then retry.", "missing-python");
    }

    private Process Start(string executable, string[] args, bool keepInput)
    {
        var start = new ProcessStartInfo(executable)
        {
            WorkingDirectory = options.Root,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = keepInput,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
        };
        foreach (var arg in args) start.ArgumentList.Add(arg);
        var child = Process.Start(start) ?? throw new LauncherException("Could not start Python.");
        child.BeginErrorReadLine();
        return child;
    }

    private static void KillOwned(Process child)
    {
        try { child.Kill(); }
        catch (InvalidOperationException) { } // The owned child exited concurrently.
    }

    public void Dispose()
    {
        var owned = process;
        if (owned == null) return;
        process = null;
        ExitedUnexpectedly = null;
        try
        {
            if (!owned.HasExited)
            {
                owned.StandardInput.Close();
                if (!owned.WaitForExit(3500))
                {
                    log.Write("Backend missed shutdown deadline. Stopping the owned child.");
                    KillOwned(owned);
                    owned.WaitForExit(1500);
                }
            }
            log.Write(owned.HasExited ? "Backend stopped." : "Backend exit could not be confirmed.");
        }
        catch (Exception error) when (error is IOException or InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            log.Write("Backend cleanup failure: " + error.GetType().Name);
        }
        finally { owned.Dispose(); }
    }
}
