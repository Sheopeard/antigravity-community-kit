@echo off
setlocal
cd /d "%~dp0"
echo ============================================================
echo   Antigravity Community Kit v3.3.1 - Full Install
echo ============================================================
echo.
where python >nul 2>nul
if %errorlevel%==0 (
  python install.py %*
  goto :done
)
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 install.py %*
  goto :done
)
echo [error] Python 3.9+ not found in PATH.
:done
echo.
pause
endlocal
