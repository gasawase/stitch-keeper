@echo off
rem Double-click this, paste a pattern web address, and press Enter.
rem The PDF is saved in the Patterns folder and opens when done.
python "%~dp0web_to_pdf.py" --open %*
pause
