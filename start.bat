@echo off
cd /d "%~dp0"
if not exist .env (
  copy .env.example .env
  echo Paste your Gemini key after GEMINI_API_KEY= then save and close Notepad.
  notepad .env
)
call npm install || goto :end
call npx playwright install chromium || goto :end
start "" http://127.0.0.1:5173
call npm run dev
:end
pause
