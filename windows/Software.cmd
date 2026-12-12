@echo off
setlocal
set "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--disable-gpu"
start "" "%~dp0luma-music.exe"
