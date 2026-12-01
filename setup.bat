@echo off
rem Pull the latest changes from GitHub, then start the GrappleWiki server.
cd /d "%~dp0"

rem Study guide ticks and order save straight to study-guide.json, so it often has
rem changes here that aren't on GitHub yet. Set them aside, pull, then combine them
rem with GitHub's copy (study-guide-merge.js) so neither side's changes are lost.
set "SG_BASE=%TEMP%\grapplewiki-study-guide-base.json"
set "SG_LOCAL=%TEMP%\grapplewiki-study-guide-local.json"
set "SG_CHANGED="
git diff --quiet -- study-guide.json
if errorlevel 1 (
    set "SG_CHANGED=1"
    copy /y study-guide.json "%SG_LOCAL%" >nul
    git show HEAD:study-guide.json > "%SG_BASE%"
    git checkout -- study-guide.json
)

echo Pulling latest changes from GitHub...
git pull --ff-only
if errorlevel 1 (
    if defined SG_CHANGED copy /y "%SG_LOCAL%" study-guide.json >nul
    echo.
    echo git pull failed. You may have local changes that clash with GitHub.
    echo Run finish.bat to commit them, or sort it out with git, then try again.
    pause
    exit /b 1
)
if defined SG_CHANGED node study-guide-merge.js "%SG_BASE%" "%SG_LOCAL%"

echo.
echo Starting server at http://localhost:8417  (close this window or press Ctrl+C to stop)
start "" http://localhost:8417
node server.js
pause
