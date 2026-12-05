@echo off
setlocal
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
  python "%~dp0start-hakimi-pet.py" %*
  goto :check_rc
)
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 "%~dp0start-hakimi-pet.py" %*
  goto :check_rc
)
echo [error] Python 3.10+ not found in PATH.
pause
exit /b 1

:check_rc
if errorlevel 1 (
  echo [error] Failed to launch Hakimi Desktop Pet.
  pause
  exit /b 1
)
endlocal
