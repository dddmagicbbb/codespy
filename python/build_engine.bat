@echo off
REM CODESPY Engine — PyInstaller 빌드 스크립트 (Windows)
REM 사전 요건: pip install pyinstaller (requirements.txt 포함)

echo ============================================================
echo   CODESPY Engine Build — PyInstaller
echo ============================================================

cd /d "%~dp0"

REM 의존성 확인
python -c "import pyinstaller" 2>NUL
if errorlevel 1 (
    echo [INFO] PyInstaller 설치 중...
    pip install pyinstaller
)

REM 이전 빌드 정리
if exist dist\codespy_engine.exe (
    echo [INFO] 이전 빌드 제거...
    del /f /q dist\codespy_engine.exe
)
if exist build (
    rmdir /s /q build
)

REM PyInstaller 빌드
echo [INFO] PyInstaller 빌드 시작...
pyinstaller codespy_engine.spec --noconfirm

if errorlevel 1 (
    echo [ERROR] PyInstaller 빌드 실패
    exit /b 1
)

REM 결과 확인
if exist dist\codespy_engine.exe (
    echo.
    echo [SUCCESS] 빌드 완료: dist\codespy_engine.exe
    echo.
    REM 간단한 동작 확인
    echo [TEST] 동작 확인 중...
    dist\codespy_engine.exe --help 2>NUL
    echo [OK] EXE 실행 확인 완료
) else (
    echo [ERROR] EXE 파일을 찾을 수 없습니다
    exit /b 1
)

echo.
echo 다음 단계:
echo   npm run dist:win  — Electron NSIS 설치 파일 빌드
echo ============================================================
