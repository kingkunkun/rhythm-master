$ErrorActionPreference = "Stop"
$srcDir = Join-Path (Split-Path $PSScriptRoot -Parent) "web"
$dstDir = Join-Path $PSScriptRoot "app\src\main\assets\www"

New-Item -ItemType Directory -Force -Path $dstDir | Out-Null
Copy-Item "$srcDir\index.html","$srcDir\style.css","$srcDir\audioEngine.js","$srcDir\songs.js","$srcDir\dancer.js","$srcDir\game.js" $dstDir -Force

Push-Location $PSScriptRoot
try {
    .\gradlew.bat assembleDebug --max-workers=2
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}

Write-Host "APK Ready: $PSScriptRoot\app\build\outputs\apk\debug\app-debug.apk"
