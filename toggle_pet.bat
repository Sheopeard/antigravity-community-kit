@echo off
setlocal
cd /d "%~dp0"
echo ============================================================
echo   Hakimi 3D Desktop Pet Manager (v3.3.1)
echo ============================================================
echo.
where python >nul 2>nul
if %errorlevel%==0 (
  python toggle_pet.py %*
  goto :done
)
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 toggle_pet.py %*
  goto :done
)
echo [error] Python 3.9+ not found in PATH.
:done
echo.
pause
endlocal
