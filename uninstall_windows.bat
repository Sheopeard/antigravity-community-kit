@echo off
setlocal
cd /d "%~dp0"
echo ============================================================
echo   Antigravity Community Kit - Restore Official App
echo ============================================================
echo.
where python >nul 2>nul
if %errorlevel%==0 (
  python uninstall.py %*
  goto :done
)
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 uninstall.py %*
  goto :done
)
echo [error] Python 3.9+ not found in PATH.
:done
echo.
pause
endlocal
