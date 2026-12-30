# Start the BuildOS FastAPI backend (Windows PowerShell)
$ErrorActionPreference = "Stop"
$backendDir = Join-Path $PSScriptRoot "..\backend"
Set-Location $backendDir

if (-not (Test-Path ".env")) {
    Write-Host "Missing backend\.env — copy .env.example to .env and configure it first." -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path ".venv\Scripts\Activate.ps1")) {
    Write-Host "Creating Python virtual environment..." -ForegroundColor Cyan
    python -m venv .venv
}

& ".\.venv\Scripts\Activate.ps1"
uvicorn main:app --reload --port 8000
