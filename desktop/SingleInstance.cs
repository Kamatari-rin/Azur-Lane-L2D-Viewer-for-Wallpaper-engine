namespace NagamiViewer;

using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Diagnostics;

internal sealed class SingleInstance : IDisposable
{
    private readonly string name;
    private readonly Mutex mutex;
    private readonly CancellationTokenSource stop = new();
    private Task? listener;
    private static readonly byte[] Activate = [1];
    public bool IsOwner { get; private set; }

    public SingleInstance(string name)
    {
        this.name = name + "-" + Process.GetCurrentProcess().SessionId;
        mutex = new Mutex(false, "Local\\" + this.name);
        IsOwner = TryAcquire();
    }

    private bool TryAcquire()
    {
        try { return mutex.WaitOne(0); }
        catch (AbandonedMutexException) { return true; }
    }

    // Called on the STA that owns the mutex. An abandoned launch can be replaced
    // while a healthy launch acknowledges activation through its private pipe.
    public bool ActivateOrTakeOwnership()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        while (!timeout.IsCancellationRequested)
        {
            if (TryAcquire()) return IsOwner = true;
            using var pipe = new NamedPipeClientStream(".", name, PipeDirection.InOut,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
            try
            {
                pipe.Connect(200);
                var pid = new byte[sizeof(int)];
                pipe.ReadExactlyAsync(pid, timeout.Token).AsTask().GetAwaiter().GetResult();
                AllowSetForegroundWindow(BitConverter.ToInt32(pid));
                pipe.Write(Activate);
                if (pipe.ReadAsync(pid.AsMemory(0, 1), timeout.Token).AsTask().GetAwaiter().GetResult() == 1 && pid[0] == 1)
                    return false;
            }
            catch (Exception error) when (error is TimeoutException or IOException or OperationCanceledException) { }
        }
        throw new LauncherException("Viewer is already running and did not answer the activation request. Check its window or restart it from Task Manager.");
    }

    public void Listen(Action activate, LauncherLog log)
    {
        listener = Task.Run(async () =>
        {
            try
            {
                while (!stop.IsCancellationRequested)
                {
                    using var pipe = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                        PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                    await pipe.WaitForConnectionAsync(stop.Token);
                    using var request = CancellationTokenSource.CreateLinkedTokenSource(stop.Token);
                    request.CancelAfter(TimeSpan.FromSeconds(2));
                    try
                    {
                        await pipe.WriteAsync(BitConverter.GetBytes(Environment.ProcessId), request.Token);
                        var command = new byte[1];
                        if (await pipe.ReadAsync(command, request.Token) == 1 && command[0] == 1)
                        {
                            activate();
                            await pipe.WriteAsync(Activate, request.Token);
                        }
                    }
                    catch (Exception error) when (error is IOException or OperationCanceledException) { }
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception error) { log.Write("Activation listener failure: " + error.GetType().Name); }
        });
    }

    public void Dispose()
    {
        stop.Cancel();
        listener?.GetAwaiter().GetResult();
        if (IsOwner) mutex.ReleaseMutex();
        mutex.Dispose();
        stop.Dispose();
    }

    [DllImport("user32.dll")]
    private static extern bool AllowSetForegroundWindow(int processId);
}
