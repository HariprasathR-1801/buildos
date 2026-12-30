# Start the BuildOS Next.js frontend (Windows PowerShell)
$ErrorActionPreference = "Stop"
$webDir = Join-Path $PSScriptRoot "..\web"
Set-Location $webDir

if (-not (Test-Path "node_modules")) {
    Write-Host "Installing npm dependencies..." -ForegroundColor Cyan
    npm install
}

npm run dev
