@echo off
chcp 65001 >nul 2>&1
title HTML 转 CTPARK 插件工具
cd /d "%~dp0"

REM ===== 优先使用 C# 版（.NET 8 桌面运行时，界面更流畅）=====
if exist "html2ctpark.exe" (
    start "" "html2ctpark.exe"
    exit /b 0
)

REM ===== 备选：Python 版 =====
REM 依次尝试常见的 Python 命令
where python >nul 2>&1
if %errorlevel%==0 (
    python "html2ctpark.py"
    goto :end
)

where py >nul 2>&1
if %errorlevel%==0 (
    py "html2ctpark.py"
    goto :end
)

where python3 >nul 2>&1
if %errorlevel%==0 (
    python3 "html2ctpark.py"
    goto :end
)

echo.
echo [错误] 未找到 C# 版程序，也未找到 Python，请选择：
echo   1. 安装 .NET 8 桌面运行时: https://dotnet.microsoft.com/download/dotnet/8.0
echo   2. 安装 Python 3.7+: https://www.python.org/downloads/
echo      安装 Python 时请勾选 "Add Python to PATH"
echo.
pause
exit /b 1

:end
if %errorlevel% neq 0 (
    echo.
    echo [程序异常退出] 错误代码: %errorlevel%
    pause
)
