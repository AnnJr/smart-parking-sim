@echo off
cd /d "%~dp0"
start "" /b node "node_modules\vite\bin\vite.js" preview --port 5173 --host 127.0.0.1 >nul 2>&1
timeout /t 1 /nobreak >nul
start http://127.0.0.1:5173
exit
