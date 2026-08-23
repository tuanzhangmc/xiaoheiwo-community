@echo off
chcp 65001 >nul 2>&1
title 编译 C# 版转换工具（.NET Framework 免安装版）
cd /d "%~dp0"

set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe
if not exist "%CSC%" (
    echo.
    echo [错误] 未找到 .NET Framework 4.x 编译器
    echo 请确认系统已安装 .NET Framework 4.x（Windows 8+ 均自带）
    echo.
    pause
    exit /b 1
)

echo 正在编译 html2ctpark-net48.exe ...
"%CSC%" /nologo /target:winexe /codepage:65001 ^
    /win32manifest:app.manifest ^
    /out:html2ctpark-net48.exe ^
    /reference:System.Windows.Forms.dll ^
    /reference:System.Drawing.dll ^
    /reference:System.Web.Extensions.dll ^
    html2ctpark.cs

if %errorlevel%==0 (
    echo.
    echo [编译成功] 已生成 html2ctpark-net48.exe
    echo 双击即可运行，无需安装 .NET 8
    echo 提示：如被杀毒软件拦截，请将本目录加入白名单
) else (
    echo.
    echo [编译失败] 请根据上方错误信息检查源码
)
echo.
pause
