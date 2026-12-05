$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$installerDir = Join-Path $repoRoot "installer"
$srcDir = Join-Path $installerDir "src"
$frontendDir = Join-Path $repoRoot "complaint-management-frontend"
$backendDir = Join-Path $frontendDir "backend"
$distDir = Join-Path $frontendDir "dist"

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "C# compiler not found at $csc"
}

$nodeBin = (Get-Command node).Source
if (-not (Test-Path $nodeBin)) {
    throw "node.exe not found in PATH"
}

Write-Host "[1/5] Building frontend production bundle..."
npm --prefix $frontendDir run build
if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }

$stage = Join-Path $env:TEMP "campus-cms-installer-stage"
$payloadZip = Join-Path $env:TEMP "campus-cms-payload.zip"
Remove-Item $stage, $payloadZip -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path "$stage\runtime", "$stage\app" | Out-Null

Write-Host "[2/5] Compiling Campus-CMS.exe launcher and Uninstall-Campus-CMS.exe..."
$launcherOut = Join-Path $stage "Campus-CMS.exe"
$uninstallerOut = Join-Path $stage "Uninstall-Campus-CMS.exe"

& $csc /nologo /target:winexe /optimize+ /out:$launcherOut `
    /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
    (Join-Path $srcDir "LauncherApp.cs")
if ($LASTEXITCODE -ne 0) { throw "Launcher compilation failed" }

& $csc /nologo /target:winexe /optimize+ /out:$uninstallerOut `
    /r:System.dll /r:System.Windows.Forms.dll `
    (Join-Path $srcDir "UninstallerApp.cs")
if ($LASTEXITCODE -ne 0) { throw "Uninstaller compilation failed" }

# Also place standalone Campus-CMS.exe copy in installer\
Copy-Item $launcherOut (Join-Path $installerDir "Campus-CMS.exe") -Force

Write-Host "[3/5] Staging standalone Node.js runtime, backend, and built client..."
Copy-Item $nodeBin (Join-Path $stage "runtime\node.exe") -Force
Copy-Item $distDir (Join-Path $stage "app\client") -Recurse -Force
Copy-Item $backendDir (Join-Path $stage "app\backend") -Recurse -Force
Remove-Item (Join-Path $stage "app\backend\uploads") -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "[4/5] Compressing standalone payload archive..."
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $stage,
    $payloadZip,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
)

Write-Host "[5/5] Compiling self-contained Campus-CMS-Setup.exe..."
$setupOut = Join-Path $installerDir "Campus-CMS-Setup.exe"
& $csc /nologo /target:winexe /optimize+ /out:$setupOut `
    /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:Microsoft.CSharp.dll `
    /resource:"$payloadZip,CampusCMS.payload.zip" `
    (Join-Path $srcDir "InstallerApp.cs")
if ($LASTEXITCODE -ne 0) { throw "Setup installer compilation failed" }

Remove-Item $stage, $payloadZip -Recurse -Force -ErrorAction SilentlyContinue

$setupSizeMb = "{0:N2}" -f ((Get-Item $setupOut).Length / 1MB)
Write-Host "Build complete! Created $setupOut ($setupSizeMb MB)"
