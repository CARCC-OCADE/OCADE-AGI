@echo off
REM ============================================================================
REM OCADE Installer for Windows (CMD wrapper)
REM ============================================================================
REM This batch file launches the PowerShell installer for users running CMD.
REM
REM Usage:
REM   curl -fsSL https://raw.githubusercontent.com/CARCC-OCADE/OCADE-AGI/main/scripts/install.cmd -o install.cmd && install.cmd && del install.cmd
REM
REM Or if you're already in PowerShell, use the direct command instead:
REM   iex (irm https://ocade.carcc.com/install.ps1)
REM ============================================================================

echo.
echo  OCADE Installer
echo  Launching PowerShell installer...
echo.

powershell -NoProfile -Command "iex (irm https://ocade.carcc.com/install.ps1)"

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo  Installation failed. Read the error above, fix the cause, and run this installer again.
    echo.
    pause
    exit /b 1
)
