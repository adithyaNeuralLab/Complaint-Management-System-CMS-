# Standalone Windows Installer (`installer/`)

This folder provides a **self-contained Windows `.exe` installer** for the **Smart Complaint Management System (Campus CMS v3.3.0)** — no manual `npm install` or Node.js installation required.

## Files in This Folder

| File | Purpose |
| :--- | :--- |
| **`Campus-CMS-Setup.exe`** | Self-contained Windows GUI Setup Wizard (~34.9 MB) bundling the Node.js runtime, Express 5 REST API, security-hardened dependencies, and compiled React 19 UI |
| **`Campus-CMS.exe`** | Installed Desktop/Start Menu Launcher & Control Center (starts/stops the local server, shows live logs, opens browser, seeds sample data) |
| **`src/InstallerApp.cs`** | C# WinForms source for `Campus-CMS-Setup.exe` |
| **`src/LauncherApp.cs`** | C# WinForms source for `Campus-CMS.exe` |
| **`src/UninstallerApp.cs`** | C# source for `Uninstall-Campus-CMS.exe` |
| **`src/build-installer.ps1`** | Reproducible PowerShell build script using `csc.exe` & `vite build` |

## Quick Installation (Windows 10 / 11)

1. Download **`Campus-CMS-Setup.exe`** from the [`installer/`](./) folder (or clone the repository).
2. Double-click **`Campus-CMS-Setup.exe`**.
   - Choose your install folder (defaults to `%LOCALAPPDATA%\CampusCMS`).
   - Optionally customize the server port (default `5000`) and MongoDB URI (default `mongodb://localhost:27017/complaint_management`).
   - Click **Install Now**.
3. **Campus CMS** creates Desktop & Start Menu shortcuts, registers an entry in Windows **Installed Apps** (`Uninstall-Campus-CMS.exe`), and launches automatically at `http://localhost:5000`.
   - If MongoDB is running locally, all data persists directly to MongoDB.
   - If MongoDB is not installed on the target PC, click **Launch Demo Mode** in the web UI to explore every feature in browser memory.

## Silent Installation (IT / Lab Deployment)

```powershell
.\Campus-CMS-Setup.exe --silent --dir="C:\Program Files\CampusCMS"
```

## Rebuilding the Installer from Source

```powershell
powershell -ExecutionPolicy Bypass -File .\installer\src\build-installer.ps1
```
