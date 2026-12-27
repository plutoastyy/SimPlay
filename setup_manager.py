"""Detect ETS2/ATS installations, check required plugins & offline maps, and install them."""
import asyncio
import ctypes
import hashlib
import json
import logging
import os
import re
import shutil
import string
import struct
import time
from pathlib import Path
from tempfile import NamedTemporaryFile

import httpx
import psutil

from local_service import local_app_data
from scs_telemetry import GAME_FOLDERS, GAME_PROCESSES, documents_folder

try:
    import winreg
except ImportError:
    winreg = None

log = logging.getLogger(__name__)

STATIC_DIR = Path(__file__).resolve().parent / "static"
PLUGINS_DIR = STATIC_DIR / "plugins"
ETS2LA_DIR = PLUGINS_DIR / "ets2la"

GAME_META = {
    "ets2": {
        "name": "欧洲卡车模拟 2",
        "short": "欧卡 2",
        "folder": "Euro Truck Simulator 2",
        "exe": "eurotrucks2.exe",
        "app_id": "227300",
    },
    "ats": {
        "name": "美国卡车模拟",
        "short": "美卡",
        "folder": "American Truck Simulator",
        "exe": "amtrucks.exe",
        "app_id": "270880",
    },
}

MAP_META = {
    "world": {"name": "世界基础底图", "size_mb": 1.1},
    "ets2": {"name": "欧卡 2 离线道路图", "size_mb": 93.0},
    "ats": {"name": "美卡离线道路图", "size_mb": 70.0},
}

MAP_URL_TEMPLATE = "https://maps.truckermudgeon.com/{name}.pmtiles?download=1"
STEAM_PATH_RE = re.compile(r'"path"\s+"([^"]+)"', re.IGNORECASE)
LOG_VER_RE = re.compile(r"(?:init ver\.|version:\s*)(\d+\.\d+(?:\.\d+)*)", re.IGNORECASE)


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest().lower()


def _config_file() -> Path:
    return local_app_data() / "SimPlay" / "setup-config.json"


def _load_config() -> dict:
    try:
        data = json.loads(_config_file().read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_config(data: dict) -> None:
    cfg = _config_file()
    cfg.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile("w", encoding="utf-8", dir=cfg.parent, delete=False) as tmp:
        json.dump(data, tmp, ensure_ascii=False, indent=2)
        tmp_path = Path(tmp.name)
    try:
        os.replace(tmp_path, cfg)
    finally:
        tmp_path.unlink(missing_ok=True)


def bundled_ets2la_versions() -> dict[str, Path]:
    versions: dict[str, Path] = {}
    if not ETS2LA_DIR.is_dir():
        return versions
    for entry in sorted(ETS2LA_DIR.iterdir()):
        dll = entry / "ets2la_plugin.dll"
        if entry.is_dir() and dll.is_file():
            versions[entry.name] = dll
    return versions


def _pe_file_version(exe_path: Path) -> str | None:
    """Read Windows VS_FIXEDFILEINFO FileVersion/ProductVersion from an executable."""
    try:
        version_dll = ctypes.windll.version
        version_dll.GetFileVersionInfoSizeW.argtypes = [ctypes.c_wchar_p, ctypes.POINTER(ctypes.c_uint32)]
        version_dll.GetFileVersionInfoSizeW.restype = ctypes.c_uint32
        version_dll.GetFileVersionInfoW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p]
        version_dll.GetFileVersionInfoW.restype = ctypes.c_int
        version_dll.VerQueryValueW.argtypes = [
            ctypes.c_void_p, ctypes.c_wchar_p,
            ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(ctypes.c_uint32),
        ]
        version_dll.VerQueryValueW.restype = ctypes.c_int

        path_str = str(exe_path)
        dummy = ctypes.c_uint32(0)
        size = version_dll.GetFileVersionInfoSizeW(path_str, ctypes.byref(dummy))
        if not size:
            return None
        buf = ctypes.create_string_buffer(size)
        if not version_dll.GetFileVersionInfoW(path_str, 0, size, buf):
            return None
        lp_buf = ctypes.c_void_p()
        pu_len = ctypes.c_uint32(0)
        if not version_dll.VerQueryValueW(buf, "\\", ctypes.byref(lp_buf), ctypes.byref(pu_len)):
            return None
        if pu_len.value < 52 or not lp_buf.value:
            return None
        raw = ctypes.string_at(lp_buf.value, 52)
        sig, _struc, file_ms, file_ls, prod_ms, prod_ls = struct.unpack_from("<6I", raw, 0)
        if sig != 0xFEEF04BD:
            return None
        for ms, ls in ((file_ms, file_ls), (prod_ms, prod_ls)):
            major = (ms >> 16) & 0xFFFF
            minor = ms & 0xFFFF
            patch = (ls >> 16) & 0xFFFF
            build = ls & 0xFFFF
            if major > 0 or minor > 0:
                return f"{major}.{minor}.{patch}.{build}"
        return None
    except Exception:
        return None


def _log_game_version(game: str) -> str | None:
    log_file = documents_folder() / GAME_FOLDERS[game] / "game.log.txt"
    try:
        with log_file.open("rb") as f:
            head = f.read(16384).decode("utf-8", errors="replace")
        match = LOG_VER_RE.search(head)
        return match.group(1) if match else None
    except OSError:
        return None


def detect_game_version(exe_path: Path, game: str) -> tuple[str | None, str | None]:
    full = _pe_file_version(exe_path) or _log_game_version(game)
    if not full:
        return None, None
    parts = full.split(".")
    major_minor = f"{parts[0]}.{parts[1]}" if len(parts) >= 2 else full
    return major_minor, full


def normalize_game_root(game: str, raw_path: str | Path) -> Path | None:
    """Resolve user-provided or discovered path to game root containing bin/win_x64/<exe>."""
    if not raw_path:
        return None
    exe_name = GAME_META[game]["exe"]
    candidate = Path(str(raw_path).strip().strip('"'))
    if candidate.is_file() and candidate.name.casefold() == exe_name.casefold():
        candidate = candidate.parent
    # Walk up at most 3 levels (handles selecting plugins/, win_x64/, bin/, or root).
    checks = [candidate, *list(candidate.parents)[:3]]
    for root in checks:
        exe = root / "bin" / "win_x64" / exe_name
        if exe.is_file():
            return root
    return None


def _steam_roots() -> list[Path]:
    roots: list[Path] = []
    if winreg is not None:
        reg_paths = [
            (winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath"),
        ]
        for hive, key_path, value_name in reg_paths:
            try:
                with winreg.OpenKey(hive, key_path) as key:
                    val, _ = winreg.QueryValueEx(key, value_name)
                    if val:
                        roots.append(Path(val))
            except OSError:
                continue
    for drive in string.ascii_uppercase:
        root_drive = Path(f"{drive}:\\")
        if not root_drive.exists():
            continue
        for rel in (
            r"Program Files (x86)\Steam",
            r"Program Files\Steam",
            "Steam",
            "SteamLibrary",
            r"Games\Steam",
            r"Games\SteamLibrary",
        ):
            p = root_drive / rel
            if p.is_dir():
                roots.append(p)
    # Deduplicate preserving order
    seen = set()
    unique = []
    for p in roots:
        key = str(p).casefold()
        if key not in seen:
            seen.add(key)
            unique.append(p)
    return unique


def _steam_library_folders() -> list[Path]:
    libraries: list[Path] = []
    for steam_root in _steam_roots():
        libraries.append(steam_root)
        vdf = steam_root / "steamapps" / "libraryfolders.vdf"
        if vdf.is_file():
            try:
                text = vdf.read_text(encoding="utf-8", errors="replace")
                for match in STEAM_PATH_RE.finditer(text):
                    raw = match.group(1).replace("\\\\", "\\")
                    lib = Path(raw)
                    if lib.is_dir():
                        libraries.append(lib)
            except OSError:
                pass
    seen = set()
    unique = []
    for p in libraries:
        key = str(p).casefold()
        if key not in seen:
            seen.add(key)
            unique.append(p)
    return unique


def _registry_uninstall_path(app_id: str) -> Path | None:
    if winreg is None:
        return None
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        for prefix in (
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ):
            try:
                with winreg.OpenKey(hive, f"{prefix}\\Steam App {app_id}") as key:
                    val, _ = winreg.QueryValueEx(key, "InstallLocation")
                    if val:
                        return Path(val)
            except OSError:
                continue
    return None


def _running_game_exes() -> dict[str, Path]:
    found: dict[str, Path] = {}
    exe_to_game = {exe.casefold(): game for game, exe in GAME_PROCESSES.items()}
    try:
        for proc in psutil.process_iter(["name", "exe"]):
            name = (proc.info.get("name") or "").casefold()
            if name in exe_to_game:
                exe = proc.info.get("exe")
                if exe:
                    found[exe_to_game[name]] = Path(exe)
    except psutil.Error:
        pass
    return found


def is_valid_pmtiles(path: Path) -> bool:
    try:
        if not path.is_file():
            return False
        size = path.stat().st_size
        if size <= 127:
            return False
        with path.open("rb") as f:
            hdr = f.read(127)
        if len(hdr) != 127 or hdr[:7] != b"PMTiles" or hdr[7] != 3:
            return False
        tile_off, tile_len = struct.unpack_from("<QQ", hdr, 56)
        return tile_off + tile_len == size
    except OSError:
        return False


def discover_games() -> dict[str, dict]:
    config = _load_config()
    saved_paths = config.get("game_paths") if isinstance(config.get("game_paths"), dict) else {}
    running_exes = _running_game_exes()
    libraries = _steam_library_folders()
    result: dict[str, dict] = {}

    for game, meta in GAME_META.items():
        root = None
        source = None

        # 1. User configured path
        if saved_paths.get(game):
            root = normalize_game_root(game, saved_paths[game])
            if root:
                source = "custom"

        # 2. Currently running game process
        if root is None and game in running_exes:
            root = normalize_game_root(game, running_exes[game])
            if root:
                source = "process"

        # 3. Direct Steam Uninstall registry
        if root is None:
            reg_dir = _registry_uninstall_path(meta["app_id"])
            if reg_dir:
                root = normalize_game_root(game, reg_dir)
                if root:
                    source = "registry"

        # 4. Steam library folders
        if root is None:
            for lib in libraries:
                candidate = lib / "steamapps" / "common" / meta["folder"]
                root = normalize_game_root(game, candidate)
                if root:
                    source = "steam"
                    break

        # 5. Common standalone / non-Steam folders on local drives
        if root is None:
            for drive in string.ascii_uppercase:
                drive_root = Path(f"{drive}:\\")
                if not drive_root.exists():
                    continue
                for rel in (meta["folder"], f"Games\\{meta['folder']}", f"Game\\{meta['folder']}"):
                    root = normalize_game_root(game, drive_root / rel)
                    if root:
                        source = "scan"
                        break
                if root:
                    break

        version, full_version = (None, None)
        if root is not None:
            exe_path = root / "bin" / "win_x64" / meta["exe"]
            version, full_version = detect_game_version(exe_path, game)

        result[game] = {
            "id": game,
            "name": meta["name"],
            "short": meta["short"],
            "found": root is not None,
            "source": source,
            "path": str(root) if root else "",
            "plugins_dir": str(root / "bin" / "win_x64" / "plugins") if root else "",
            "version": version,
            "full_version": full_version,
            "running": game in running_exes,
        }
    return result


class SetupManager:
    """Inspect environment readiness and perform atomic plugin & map installations."""

    def __init__(self, map_directories: list[Path], primary_map_dir: Path):
        self.map_directories = map_directories
        self.primary_map_dir = primary_map_dir
        self._lock = asyncio.Lock()
        self._bundled_hashes: dict[str, str] = {}
        self.task_state = {
            "active": False,
            "label": "",
            "percent": 0,
            "error": "",
            "needs_restart": False,
            "installed_plugins": False,
            "updated_maps": False,
            "finished_at": 0.0,
        }

    def _get_bundled_hash(self, path: Path) -> str:
        key = str(path)
        if key not in self._bundled_hashes and path.is_file():
            self._bundled_hashes[key] = _sha256_file(path)
        return self._bundled_hashes.get(key, "")

    def set_custom_game_path(self, game: str, raw_path: str) -> dict:
        if game not in GAME_META:
            raise ValueError("不支持的游戏类型")
        root = normalize_game_root(game, raw_path)
        if root is None:
            exe = GAME_META[game]["exe"]
            raise ValueError(f"未在该目录找到 bin\\win_x64\\{exe}，请选择正确的游戏根目录。")
        config = _load_config()
        paths = config.get("game_paths") if isinstance(config.get("game_paths"), dict) else {}
        paths[game] = str(root)
        config["game_paths"] = paths
        _save_config(config)
        return self.get_status()

    def _inspect_telemetry_plugin(self, plugins_dir: Path) -> dict:
        bundled = PLUGINS_DIR / "scs-telemetry.dll"
        if not plugins_dir.is_dir():
            return {
                "status": "missing",
                "can_install": bundled.is_file(),
                "installed_file": "",
                "detail": "未安装（提供车速、油量、货物与车辆定位）",
            }
        # Recognize standard scs-telemetry.dll or compatible SCS telemetry plugins.
        target = plugins_dir / "scs-telemetry.dll"
        if target.is_file():
            return {
                "status": "installed",
                "can_install": bundled.is_file(),
                "installed_file": target.name,
                "detail": "已安装（开源 scs-telemetry.dll）",
            }
        for existing in plugins_dir.glob("*.dll"):
            lower = existing.name.casefold()
            if "scs-telemetry" in lower or "scs_telemetry" in lower or "ets2telemetry" in lower:
                return {
                    "status": "installed",
                    "can_install": bundled.is_file(),
                    "installed_file": existing.name,
                    "detail": f"已检测到兼容插件（{existing.name}）",
                }
        return {
            "status": "missing",
            "can_install": bundled.is_file(),
            "installed_file": "",
            "detail": "未安装（提供车速、油量、货物与车辆定位）",
        }

    def _inspect_signal_plugin(self, plugins_dir: Path, game_version: str | None) -> dict:
        versions = bundled_ets2la_versions()
        supported = sorted(versions.keys())
        target_dll = plugins_dir / "ets2la_plugin.dll" if plugins_dir else None
        installed_exists = bool(target_dll and target_dll.is_file())
        installed_ver = None

        if installed_exists:
            try:
                cur_hash = _sha256_file(target_dll)
                for ver, bpath in versions.items():
                    if self._get_bundled_hash(bpath) == cur_hash:
                        installed_ver = ver
                        break
            except OSError:
                pass

        if not game_version:
            if installed_exists:
                return {
                    "status": "installed",
                    "can_install": False,
                    "installed_version": installed_ver or "已安装",
                    "target_version": None,
                    "supported_versions": supported,
                    "detail": f"已安装（{installed_ver or '本地版本'}）",
                }
            return {
                "status": "unsupported_version",
                "can_install": False,
                "installed_version": None,
                "target_version": None,
                "supported_versions": supported,
                "detail": "未能识别游戏版本，请至少启动一次游戏后再检查",
            }

        if game_version not in versions:
            ver_range = f"{supported[0]}–{supported[-1]}" if supported else "暂无"
            return {
                "status": "unsupported_version",
                "can_install": False,
                "installed_version": installed_ver,
                "target_version": game_version,
                "supported_versions": supported,
                "detail": f"当前游戏 v{game_version}，内置开源插件支持 {ver_range}",
            }

        if installed_exists:
            if installed_ver == game_version:
                return {
                    "status": "installed",
                    "can_install": True,
                    "installed_version": installed_ver,
                    "target_version": game_version,
                    "supported_versions": supported,
                    "detail": f"已安装（v{installed_ver} · MIT 开源红绿灯、道闸与 GPS 导航路线）",
                }
            return {
                "status": "outdated",
                "can_install": True,
                "installed_version": installed_ver or "其他版本",
                "target_version": game_version,
                "supported_versions": supported,
                "detail": f"当前插件为 {installed_ver or '其他版本'}，需更新至 v{game_version} 以匹配游戏",
            }

        return {
            "status": "missing",
            "can_install": True,
            "installed_version": None,
            "target_version": game_version,
            "supported_versions": supported,
            "detail": f"未安装（支持一键安装 v{game_version} · 红绿灯倒计时与 GPS 导航路线）",
        }

    def _find_valid_map(self, name: str) -> Path | None:
        for directory in self.map_directories:
            candidate = directory / f"{name}.pmtiles"
            if is_valid_pmtiles(candidate):
                return candidate
        return None

    def get_status(self) -> dict:
        discovered = discover_games()
        any_game_found = any(g["found"] for g in discovered.values())
        games_list = []
        missing_count = 0

        for game_id in ("ets2", "ats"):
            info = discovered[game_id]
            plugins_dir = Path(info["plugins_dir"]) if info["plugins_dir"] else Path()
            if info["found"]:
                telemetry = self._inspect_telemetry_plugin(plugins_dir)
                signal = self._inspect_signal_plugin(plugins_dir, info["version"])
                if telemetry["status"] != "installed" and telemetry["can_install"]:
                    missing_count += 1
                if signal["status"] in {"missing", "outdated"} and signal["can_install"]:
                    missing_count += 1
            else:
                telemetry = {"status": "no_game", "can_install": False, "detail": "未检测到游戏目录"}
                signal = {"status": "no_game", "can_install": False, "detail": "未检测到游戏目录"}
            games_list.append({**info, "telemetry": telemetry, "signal": signal})

        maps_list = []
        for map_id in ("world", "ets2", "ats"):
            found_path = self._find_valid_map(map_id)
            installed = found_path is not None
            recommended = (
                map_id == "world"
                or (map_id == "ets2" and (discovered["ets2"]["found"] or not any_game_found))
                or (map_id == "ats" and discovered["ats"]["found"])
            )
            if recommended and not installed:
                missing_count += 1
            maps_list.append({
                "id": map_id,
                "name": MAP_META[map_id]["name"],
                "size_mb": MAP_META[map_id]["size_mb"],
                "installed": installed,
                "recommended": recommended,
            })

        return {
            "games": games_list,
            "maps": maps_list,
            "any_game_found": any_game_found,
            "supported_signal_versions": sorted(bundled_ets2la_versions().keys()),
            "missing_count": missing_count,
            "task": dict(self.task_state),
        }

    def _copy_dll_atomic(self, src: Path, dst: Path) -> None:
        if not src.is_file():
            raise RuntimeError(f"内置插件文件缺失：{src.name}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        temp_dst = dst.with_name(f".{dst.name}.simplay.tmp")
        try:
            shutil.copyfile(src, temp_dst)
            os.replace(temp_dst, dst)
        except PermissionError as exc:
            temp_dst.unlink(missing_ok=True)
            raise RuntimeError("插件文件正在被游戏占用，请先关闭欧卡/美卡后再点安装。") from exc
        except OSError as exc:
            temp_dst.unlink(missing_ok=True)
            raise RuntimeError(f"写入游戏插件目录失败：{exc}") from exc

    def _install_plugin_sync(self, game: str, kind: str) -> bool:
        discovered = discover_games()
        info = discovered.get(game)
        if not info or not info["found"]:
            raise RuntimeError(f"未找到{GAME_META[game]['name']}安装目录，请先手动指定目录。")
        plugins_dir = Path(info["plugins_dir"])
        if kind == "telemetry":
            src = PLUGINS_DIR / "scs-telemetry.dll"
            dst = plugins_dir / "scs-telemetry.dll"
            self._copy_dll_atomic(src, dst)
        elif kind == "signal":
            version = info["version"]
            versions = bundled_ets2la_versions()
            if not version or version not in versions:
                raise RuntimeError(f"当前游戏版本（{version or '未知'}）暂无匹配的内置开源信号插件。")
            src = versions[version]
            dst = plugins_dir / "ets2la_plugin.dll"
            self._copy_dll_atomic(src, dst)
        else:
            raise RuntimeError("未知的插件类型")
        return bool(info["running"])

    def uninstall_plugin(self, game: str, kind: str) -> dict:
        if game not in GAME_META or kind not in {"telemetry", "signal"}:
            raise ValueError("参数无效")
        discovered = discover_games()
        info = discovered[game]
        if not info["found"]:
            raise RuntimeError("未找到游戏安装目录")
        filename = "scs-telemetry.dll" if kind == "telemetry" else "ets2la_plugin.dll"
        target = Path(info["plugins_dir"]) / filename
        if target.is_file():
            try:
                target.unlink()
            except PermissionError as exc:
                raise RuntimeError("插件正在被游戏占用，请先关闭游戏再卸载。") from exc
        return self.get_status()

    async def _download_map(self, name: str, base_pct: int, span_pct: int) -> None:
        if name not in MAP_META:
            raise RuntimeError("未知的地图名称")
        self.primary_map_dir.mkdir(parents=True, exist_ok=True)
        dest = self.primary_map_dir / f"{name}.pmtiles"
        part = self.primary_map_dir / f".{name}.pmtiles.part"
        url = MAP_URL_TEMPLATE.format(name=name)
        label = MAP_META[name]["name"]
        try:
            async with httpx.AsyncClient(follow_redirects=True, timeout=httpx.Timeout(20.0, read=120.0)) as client:
                async with client.stream("GET", url) as resp:
                    resp.raise_for_status()
                    total = int(resp.headers.get("content-length") or 0)
                    received = 0
                    with part.open("wb") as out:
                        async for chunk in resp.aiter_bytes(chunk_size=131072):
                            out.write(chunk)
                            received += len(chunk)
                            if total > 0:
                                frac = min(1.0, received / total)
                                self.task_state["percent"] = int(base_pct + frac * span_pct)
                                self.task_state["label"] = (
                                    f"正在下载 {label}（{received / 1048576:.1f} / {total / 1048576:.1f} MB）"
                                )
            if not is_valid_pmtiles(part):
                raise RuntimeError(f"{label}校验失败，请重试下载。")
            os.replace(part, dest)
            self.task_state["updated_maps"] = True
        except Exception as exc:
            part.unlink(missing_ok=True)
            raise RuntimeError(f"下载 {label} 失败：{exc}") from exc

    async def run_install(self, items: list[dict]) -> dict:
        """Install requested items: {kind: 'telemetry'|'signal'|'map', target: 'ets2'|'ats'|'world'}."""
        if not items:
            return self.get_status()
        if self._lock.locked():
            raise RuntimeError("已有安装任务正在进行中，请稍候。")

        async with self._lock:
            self.task_state = {
                "active": True,
                "label": "正在准备安装…",
                "percent": 2,
                "error": "",
                "needs_restart": False,
                "installed_plugins": False,
                "updated_maps": False,
                "finished_at": 0.0,
            }
            try:
                total = len(items)
                needs_restart = False
                installed_plugins = False
                for idx, item in enumerate(items):
                    kind = item.get("kind")
                    target = item.get("target")
                    base_pct = int(idx / total * 100)
                    span_pct = max(1, int(100 / total))
                    if kind in {"telemetry", "signal"}:
                        if target not in GAME_META:
                            raise RuntimeError("未知的游戏标识")
                        plugin_title = "基础遥测插件" if kind == "telemetry" else "红绿灯与道闸插件"
                        self.task_state["label"] = f"正在为{GAME_META[target]['short']}安装{plugin_title}…"
                        self.task_state["percent"] = min(95, base_pct + span_pct // 2)
                        running = await asyncio.to_thread(self._install_plugin_sync, target, kind)
                        installed_plugins = True
                        needs_restart = needs_restart or running
                    elif kind == "map":
                        self.task_state["label"] = f"正在连接地图服务器下载 {MAP_META.get(target, {}).get('name', target)}…"
                        await self._download_map(target, base_pct, span_pct)
                    else:
                        raise RuntimeError("不支持的安装项")

                self.task_state["percent"] = 100
                self.task_state["label"] = "安装完成"
                self.task_state["installed_plugins"] = installed_plugins
                self.task_state["needs_restart"] = needs_restart
            except Exception as exc:
                self.task_state["error"] = str(exc)
                log.warning("Setup installation failed: %s", exc)
            finally:
                self.task_state["active"] = False
                self.task_state["finished_at"] = time.time()
        return self.get_status()

    def collect_missing_items(self) -> list[dict]:
        status = self.get_status()
        items: list[dict] = []
        for g in status["games"]:
            if not g["found"]:
                continue
            if g["telemetry"]["status"] != "installed" and g["telemetry"]["can_install"]:
                items.append({"kind": "telemetry", "target": g["id"]})
            if g["signal"]["status"] in {"missing", "outdated"} and g["signal"]["can_install"]:
                items.append({"kind": "signal", "target": g["id"]})
        for m in status["maps"]:
            if m["recommended"] and not m["installed"]:
                items.append({"kind": "map", "target": m["id"]})
        return items
