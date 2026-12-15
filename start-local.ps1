$ErrorActionPreference = "Stop"

$root = $PSScriptRoot
$frontendDir = Join-Path $root "complaint-management-frontend"
$backendDir = Join-Path $frontendDir "backend"

Write-Host "Starting Smart Complaint Management System on localhost..." -ForegroundColor Cyan

if (-not (Test-Path (Join-Path $frontendDir "node_modules"))) {
    Write-Host "Installing frontend dependencies..."
    npm --prefix $frontendDir install
}
if (-not (Test-Path (Join-Path $backendDir "node_modules"))) {
    Write-Host "Installing backend dependencies..."
    npm --prefix $backendDir install
}

$backendProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev" `
    -WorkingDirectory $backendDir `
    -PassThru

$frontendProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev" `
    -WorkingDirectory $frontendDir `
    -PassThru

Write-Host ""
Write-Host "Backend API running at:  http://localhost:5000" -ForegroundColor Green
Write-Host "Frontend UI running at:  http://localhost:5173" -ForegroundColor Green
Write-Host "Press ENTER in this window to stop both servers..." -ForegroundColor Yellow

Start-Sleep -Seconds 2
Start-Process "http://localhost:5173"

try {
    Read-Host | Out-Null
} finally {
    Write-Host "Stopping local servers..."
    if ($backendProc -and -not $backendProc.HasExited) {
        Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($frontendProc -and -not $frontendProc.HasExited) {
        Stop-Process -Id $frontendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
