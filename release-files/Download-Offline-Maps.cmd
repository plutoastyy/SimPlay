@echo off
setlocal
set "SIMPLAY_MAP_DIR=%LOCALAPPDATA%\SimPlay\maps"
if not exist "%SIMPLAY_MAP_DIR%\" mkdir "%SIMPLAY_MAP_DIR%"
for %%M in (world ets2 ats) do (
    call :download %%M
    if errorlevel 1 (
        echo Download failed. Run this file again to retry.
        pause
        exit /b 1
    )
)
echo Offline maps are ready. Open or reload SimPlay.
pause
exit /b 0

:download
set "SIMPLAY_MAP_FILE=%SIMPLAY_MAP_DIR%\%~1.pmtiles"
if exist "%SIMPLAY_MAP_FILE%" exit /b 0
set "SIMPLAY_MAP_PART=%SIMPLAY_MAP_FILE%.%RANDOM%-%RANDOM%.part"
echo Downloading %~1 ...
curl.exe --fail --location --proto "=https" --retry 2 --connect-timeout 15 --max-time 300 --output "%SIMPLAY_MAP_PART%" "https://maps.truckermudgeon.com/%~1.pmtiles?download=1"
if errorlevel 1 goto :failed
powershell.exe -NoProfile -NonInteractive -Command "$file=[IO.File]::OpenRead($env:SIMPLAY_MAP_PART); try { $bytes=New-Object byte[] 127; if ($file.Read($bytes,0,127) -ne 127 -or [Text.Encoding]::ASCII.GetString($bytes,0,7) -ne 'PMTiles' -or $bytes[7] -ne 3) { exit 1 }; $end=[BitConverter]::ToUInt64($bytes,56)+[BitConverter]::ToUInt64($bytes,64); if ($end -ne $file.Length -or $end -le 127) { exit 1 } } finally { $file.Dispose() }"
if errorlevel 1 goto :failed
move /y "%SIMPLAY_MAP_PART%" "%SIMPLAY_MAP_FILE%" >nul
if errorlevel 1 goto :failed
exit /b 0

:failed
if exist "%SIMPLAY_MAP_PART%" del /q "%SIMPLAY_MAP_PART%"
exit /b 1
