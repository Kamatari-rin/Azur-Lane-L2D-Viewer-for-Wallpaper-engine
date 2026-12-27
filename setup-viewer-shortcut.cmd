@echo off
setlocal
cd /d "%~dp0"
where dotnet >nul 2>nul
if errorlevel 1 (
    echo Install the .NET 8 SDK for Windows and run this file again.
    pause
    exit /b 1
)
dotnet publish "%~dp0desktop\NagamiViewer.csproj" -c Release -r win-x64 --self-contained false -o "%~dp0desktop\bin\app"
if errorlevel 1 (
    echo Launcher build failed. Check the .NET 8 SDK and NuGet package availability.
    pause
    exit /b 1
)
start "" /wait "%~dp0desktop\bin\app\NagamiViewer.exe" --create-shortcut %*
if errorlevel 1 pause
