# -*- mode: python ; coding: utf-8 -*-
# PyInstaller spec — CODESPY Analysis Engine
# Usage: cd python && pyinstaller codespy_engine.spec

block_cipher = None

a = Analysis(
    ['main.py'],
    pathex=['.'],
    binaries=[],
    datas=[],
    hiddenimports=[
        'javalang',
        'javalang.tree',
        'javalang.tokenizer',
        'javalang.parser',
        'sqlparse',
        'sqlparse.sql',
        'sqlparse.tokens',
        'sqlparse.keywords',
        'chardet',
        'engine',
        'engine.utils',
        'engine.sql_meta',
        'engine.java_analyzer',
        'engine.processor',
        'engine.jsp_parser',
        'engine.websquare_parser',
        'engine.mybatis_parser',
        'engine.controller_parser',
        'engine.chain_builder',
        'engine.cache',
        'engine.anyframe_parser',
        'xml.etree.ElementTree',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'tkinter', 'matplotlib', 'numpy', 'pandas',
        'PIL', 'scipy', 'sklearn', 'tensorflow',
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name='codespy_engine',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=None,
)
