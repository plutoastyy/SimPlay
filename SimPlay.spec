from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs, collect_submodules
from PyInstaller.utils.win32.versioninfo import (
    FixedFileInfo, StringFileInfo, StringStruct, StringTable,
    VarFileInfo, VarStruct, VSVersionInfo,
)

root = Path(SPECPATH)
version = VSVersionInfo(
    ffi=FixedFileInfo(
        filevers=(0, 3, 6, 1), prodvers=(0, 3, 6, 1),
        mask=0x3F, flags=0, OS=0x40004, fileType=1, subtype=0, date=(0, 0),
    ),
    kids=[
        StringFileInfo([StringTable("040904B0", [
            StringStruct("FileDescription", "SimPlay"),
            StringStruct("FileVersion", "0.3.6.1"),
            StringStruct("OriginalFilename", "SimPlay.exe"),
            StringStruct("ProductName", "SimPlay"),
            StringStruct("ProductVersion", "0.3.6.1"),
        ])]),
        VarFileInfo([VarStruct("Translation", [1033, 1200])]),
    ],
)

analysis = Analysis(
    [str(root / "app.py")],
    binaries=collect_dynamic_libs("clr_loader"),
    datas=[(str(file), str(file.parent.relative_to(root)))
           for file in (root / "static").rglob("*") if file.is_file() and file.suffix != ".pmtiles"]
    + collect_data_files("winrt", includes=["**/_table.pywinrt"])
    + collect_data_files("pythonnet", includes=["runtime/*.dll", "runtime/*.json"]),
    hiddenimports=collect_submodules("winrt") + ["webview.platforms.edgechromium"],
)
archive = PYZ(analysis.pure)
exe = EXE(
    archive, analysis.scripts, analysis.binaries, analysis.datas, [],
    name="SimPlay", console=False, upx=False, version=version,
    icon=str(root / "static" / "brand" / "simplay.ico"),
)
