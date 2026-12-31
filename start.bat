@echo off
cd /d "%~dp0"
python backend\server.py
if errorlevel 1 (
  echo.
  echo The server did not start. Read the message above (Python missing, or no free network port).
  pause
)
