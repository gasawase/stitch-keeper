@echo off
rem Drop a scanned pattern PDF onto this file (or double-click it and drag the PDF in).
rem The new PDF, with text and flags, is saved in the Patterns folder and opens when done.
python "%~dp0ocr_pattern.py" --open %*
pause
