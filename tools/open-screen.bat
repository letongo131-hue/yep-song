@echo off
set /p URL=Paste the audience screen link: 
start "" chrome --kiosk --autoplay-policy=no-user-gesture-required --user-data-dir="%TEMP%\yep-screen" "%URL%"
