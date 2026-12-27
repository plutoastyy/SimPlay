@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title SimPlay 0.3.6.1

if exist ".venv\Scripts\python.exe" (
    .venv\Scripts\python.exe -c "import sys; sys.exit(not (sys.version_info[:2] in ((3,12),(3,13)) and sys.maxsize > 2**32))" >nul 2>&1
    if not errorlevel 1 goto install
    echo 现有 Python 环境无法使用。请将 .venv 文件夹改名后再运行安装。
    goto failed
)

py -3.13 -c "import sys; sys.exit(sys.maxsize <= 2**32)" >nul 2>&1
if not errorlevel 1 (
    py -3.13 -m venv .venv
    if errorlevel 1 goto failed
    goto install
)
py -3.12 -c "import sys; sys.exit(sys.maxsize <= 2**32)" >nul 2>&1
if not errorlevel 1 (
    py -3.12 -m venv .venv
    if errorlevel 1 goto failed
    goto install
)
python -c "import sys; sys.exit(not (sys.version_info[:2] in ((3,12),(3,13)) and sys.maxsize > 2**32))" >nul 2>&1
if errorlevel 1 (
    echo 请先安装 64 位 Python 3.12 或 3.13，再运行此脚本。
    goto failed
)
python -m venv .venv
if errorlevel 1 goto failed

:install
.venv\Scripts\python.exe -m pip install -r requirements.txt --index-url https://pypi.org/simple --timeout 10 --retries 1
if errorlevel 1 (
    echo 正在改用清华镜像重试……
    .venv\Scripts\python.exe -m pip install -r requirements.txt --index-url https://pypi.tuna.tsinghua.edu.cn/simple --timeout 10 --retries 1
    if errorlevel 1 goto failed
)
.venv\Scripts\python.exe -B -c "import webview, uvicorn, server, pycaw, cryptography; from smtc_service import SessionManager; assert SessionManager is not None"
if errorlevel 1 goto failed
echo 安装完成。双击「2_启动SimPlay.vbs」打开 SimPlay。
pause
exit /b 0

:failed
echo 安装未完成，请查看上方提示。
pause
exit /b 1
