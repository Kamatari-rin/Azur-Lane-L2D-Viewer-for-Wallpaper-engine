namespace NagamiViewer;

using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;

internal sealed record Options(string Root, string Profile, string Data, string InstanceName,
    string? Python, bool CreateShortcut, string ShortcutName)
{
    public static Options Parse(string[] args)
    {
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", ".."));
        var local = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NagamiViewer");
        var profile = Path.Combine(local, "profile");
        var shortcutName = "Azur Lane Viewer";
        string? python = null;
        var shortcut = false;
        for (var index = 0; index < args.Length; index++)
        {
            string Value() => ++index < args.Length ? args[index] : throw new ArgumentException("Missing launcher argument.");
            switch (args[index])
            {
                case "--profile-dir": profile = Path.GetFullPath(Value()); break;
                case "--python": python = Path.GetFullPath(Value()); break;
                case "--create-shortcut": shortcut = true; break;
                case "--shortcut-name": shortcutName = Value(); break;
                default: throw new ArgumentException("Unknown launcher argument.");
            }
        }
        if (string.IsNullOrWhiteSpace(shortcutName) || shortcutName.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
            throw new ArgumentException("Choose a valid Windows shortcut name.");
        profile = Path.TrimEndingDirectorySeparator(profile);
        using var user = WindowsIdentity.GetCurrent();
        var identity = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(user.User!.Value + "\n" + profile.ToUpperInvariant())));
        return new(root, profile, Path.Combine(local, "desktop", identity), "NagamiViewer-" + identity,
            python, shortcut, shortcutName);
    }

    public void WriteShortcut()
    {
        var shellType = Type.GetTypeFromProgID("WScript.Shell") ?? throw new InvalidOperationException("Windows shortcuts are unavailable.");
        dynamic shell = Activator.CreateInstance(shellType)!;
        var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        if (desktop.Length == 0) throw new LauncherException("Windows could not locate your Desktop folder.");
        dynamic link = shell.CreateShortcut(Path.Combine(desktop, ShortcutName + ".lnk"));
        link.TargetPath = Environment.ProcessPath!;
        link.WorkingDirectory = Root;
        link.Description = "Open the local Azur Lane Viewer";
        link.Arguments = $"--profile-dir \"{Profile}\"" + (Python == null ? "" : $" --python \"{Python}\"");
        link.Save();
    }
}

internal sealed class LauncherLog(string directory)
{
    private readonly object gate = new();
    public string FilePath { get; } = Path.Combine(directory, "launcher.log");

    public void Write(string entry)
    {
        lock (gate)
        {
            try
            {
                Directory.CreateDirectory(directory);
                var file = new FileInfo(FilePath);
                if (file.Exists && file.Length > 256 * 1024) File.Move(FilePath, FilePath + ".previous", true);
                File.AppendAllText(FilePath, $"{DateTimeOffset.UtcNow:O} {entry}{Environment.NewLine}");
            }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException) { }
        }
    }
}

internal static class Program
{
    public const string Title = "Azur Lane Viewer";

    [STAThread]
    private static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        LauncherLog? log = null;
        try
        {
            var options = Options.Parse(args);
            if (options.CreateShortcut)
            {
                options.WriteShortcut();
                return 0;
            }

            using var instance = new SingleInstance(options.InstanceName);
            if (!instance.IsOwner && !instance.ActivateOrTakeOwnership())
                return 0;
            log = new LauncherLog(options.Data);
            using var window = new ViewerWindow(options, log, instance);
            Application.Run(window);
            return window.ExitCode;
        }
        catch (Exception error)
        {
            log?.Write("Launcher failure: " + error.GetType().Name);
            var message = error is ArgumentException or LauncherException ? error.Message :
                "The Windows launcher could not start.";
            if (log != null) message += "\n\nDiagnostics: " + log.FilePath;
            MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}

internal sealed class LauncherException(string message, string diagnosticCode = "configuration") : Exception(message)
{
    public string DiagnosticCode { get; } = diagnosticCode;
}
