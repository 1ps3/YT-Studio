# Build script for YT Studio (Windows x64 / ARM64)
$ErrorActionPreference = "Stop"

Push-Location $PSScriptRoot
try {
    Write-Host "Checking Tauri CLI..." -ForegroundColor Cyan
    if (-not (Get-Command cargo-tauri -ErrorAction SilentlyContinue)) {
        Write-Host "Installing tauri-cli..." -ForegroundColor Yellow
        cargo install tauri-cli --version "^2.0"
    }

    Write-Host "Generating monochrome studio icons..." -ForegroundColor Cyan
    cargo tauri icon icon-source.png

    Write-Host "Building YT Studio native Windows installer..." -ForegroundColor Cyan
    cargo tauri build

    Write-Host "`nDone! Output binaries:" -ForegroundColor Green
    Write-Host "  src-tauri\target\release\yt-studio.exe"
    Write-Host "  src-tauri\target\release\bundle\nsis\"
} finally {
    Pop-Location
}
