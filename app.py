"""Launch SimPlay in a native WebView2 window and own the service lifetime."""
import ctypes
import json
import logging
from logging.handlers import RotatingFileHandler
import os
import socket
import ssl
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import HTTPSHandler, ProxyHandler, build_opener


def _local_app_data():
    return Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))


FROZEN = getattr(sys, "frozen", False)
LOG_DIR = _local_app_data() / "SimPlay" / "logs" if FROZEN else Path(__file__).resolve().parent
LOG = LOG_DIR / "simplay.log"
VOLUME_PREFERENCE = _local_app_data() / "SimPlay" / "restore-volume"
WINDOW_STATE_FILE = _local_app_data() / "SimPlay" / "window-state.json"
VERSION_FALLBACK = "0.3.7.1"
ES_CONTINUOUS = 0x80000000
ES_DISPLAY_REQUIRED = 0x00000002
SM_XVIRTUALSCREEN = 76
SM_YVIRTUALSCREEN = 77
SM_CXVIRTUALSCREEN = 78
SM_CYVIRTUALSCREEN = 79
HWND_TOPMOST = ctypes.c_void_p(-1)
HWND_NOTOPMOST = ctypes.c_void_p(-2)
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOACTIVATE = 0x0010
SWP_ASYNCWINDOWPOS = 0x4000


def _find_process_hwnd(title_prefix: str = "SimPlay") -> int:
    """Locate this process's visible top-level Win32 HWND without touching WinForms cross-thread."""
    user32 = ctypes.windll.user32
    pid = os.getpid()
    found = []
    EnumWindowsProc = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

    def _cb(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        win_pid = ctypes.c_uint32(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(win_pid))
        if win_pid.value != pid:
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length > 0:
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            if buf.value.startswith(title_prefix):
                found.insert(0, int(hwnd))
                return False
        found.append(int(hwnd))
        return True

    try:
        user32.EnumWindows(EnumWindowsProc(_cb), 0)
    except Exception:
        logging.debug("EnumWindows failed", exc_info=True)
    return found[0] if found else 0


def _apply_win32_topmost(hwnd: int, enabled: bool) -> bool:
    """Thread-safe Win32 topmost toggle avoiding pywebview winforms cross-thread Form.TopMost crash."""
    if not hwnd:
        return False
    user32 = ctypes.windll.user32
    user32.SetWindowPos.argtypes = (
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
        ctypes.c_uint,
    )
    user32.SetWindowPos.restype = ctypes.c_bool
    insert_after = HWND_TOPMOST if enabled else HWND_NOTOPMOST
    flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS
    return bool(user32.SetWindowPos(ctypes.c_void_p(hwnd), insert_after, 0, 0, 0, 0, flags))


def _load_window_state() -> dict:
    try:
        data = json.loads(WINDOW_STATE_FILE.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return {}
        return data
    except (OSError, ValueError):
        return {}


def _save_window_state(state: dict) -> None:
    try:
        WINDOW_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        WINDOW_STATE_FILE.write_text(json.dumps(state, indent=2), encoding="utf-8")
    except OSError:
        logging.debug("Unable to save window state", exc_info=True)


def _clamp_window_geometry(state: dict) -> dict:
    width = int(state.get("width") or 1280)
    height = int(state.get("height") or 760)
    width = max(460, min(3840, width))
    height = max(320, min(2160, height))
    result = {
        "width": width,
        "height": height,
        "on_top": bool(state.get("on_top", False)),
    }
    x = state.get("x")
    y = state.get("y")
    if isinstance(x, int) and isinstance(y, int):
        try:
            u32 = ctypes.windll.user32
            vx = u32.GetSystemMetrics(SM_XVIRTUALSCREEN)
            vy = u32.GetSystemMetrics(SM_YVIRTUALSCREEN)
            vw = u32.GetSystemMetrics(SM_CXVIRTUALSCREEN)
            vh = u32.GetSystemMetrics(SM_CYVIRTUALSCREEN)
            if vw > 0 and vh > 0:
                if vx - 80 <= x <= vx + vw - 120 and vy - 40 <= y <= vy + vh - 80:
                    result["x"] = x
                    result["y"] = y
        except Exception:
            pass
    return result


def request_display_awake(enabled: bool) -> bool:
    set_state = ctypes.windll.kernel32.SetThreadExecutionState
    set_state.argtypes = (ctypes.c_uint32,)
    set_state.restype = ctypes.c_uint32
    flags = ES_CONTINUOUS | ES_DISPLAY_REQUIRED if enabled else ES_CONTINUOUS
    return bool(set_state(flags))


def show_window(webview, port, version, volume_changes, start_relay=False):
    def get_volume_restore():
        try:
            return VOLUME_PREFERENCE.read_text(encoding="ascii").strip() == "on"
        except (OSError, UnicodeError):
            return False

    def set_volume_restore(enabled):
        if type(enabled) is not bool:
            return False
        try:
            VOLUME_PREFERENCE.parent.mkdir(parents=True, exist_ok=True)
            VOLUME_PREFERENCE.write_text("on" if enabled else "off", encoding="ascii")
            return True
        except OSError:
            logging.warning("Cannot save the volume restoration preference", exc_info=True)
            return False

    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="simplay-window") as display:
        def set_display_awake(enabled):
            if not isinstance(enabled, bool):
                return False
            # Windows associates the request with the thread that sets it.
            return display.submit(request_display_awake, enabled).result()

        saved_state = _load_window_state()
        geom = _clamp_window_geometry(saved_state)
        window_state = dict(geom)
        cached_hwnd = {"value": 0}
        window_title = f"SimPlay {version}"

        create_kwargs = dict(
            width=geom["width"], height=geom["height"],
            min_size=(460, 320), background_color="#101112",
            on_top=geom["on_top"],
        )
        if "x" in geom and "y" in geom:
            create_kwargs["x"] = geom["x"]
            create_kwargs["y"] = geom["y"]

        start_url = f"http://127.0.0.1:{port}/?desktop" + ("&relay=1" if start_relay else "")
        window = webview.create_window(window_title, start_url, **create_kwargs)

        def resolve_hwnd():
            if cached_hwnd["value"] and ctypes.windll.user32.IsWindow(ctypes.c_void_p(cached_hwnd["value"])):
                return cached_hwnd["value"]
            hwnd = _find_process_hwnd(window_title)
            if hwnd:
                cached_hwnd["value"] = hwnd
            return hwnd

        def persist_geometry():
            try:
                w = int(getattr(window, "width", 0) or 0)
                h = int(getattr(window, "height", 0) or 0)
                if w >= 460 and h >= 320:
                    window_state["width"] = w
                    window_state["height"] = h
                x = getattr(window, "x", None)
                y = getattr(window, "y", None)
                if isinstance(x, int) and isinstance(y, int) and x > -16000 and y > -16000:
                    window_state["x"] = x
                    window_state["y"] = y
                _save_window_state(window_state)
            except Exception:
                logging.debug("Unable to persist window geometry", exc_info=True)

        def get_always_on_top():
            return bool(window_state.get("on_top", False))

        def set_always_on_top(enabled):
            if type(enabled) is not bool:
                return False
            try:
                hwnd = resolve_hwnd()
                if not hwnd or not _apply_win32_topmost(hwnd, enabled):
                    return False
                window_state["on_top"] = enabled
                _save_window_state(window_state)
                return True
            except Exception:
                logging.warning("Cannot toggle always-on-top", exc_info=True)
                return False

        def pick_game_folder():
            try:
                folder_dialog = getattr(webview, "FileDialog", None)
                dialog_type = folder_dialog.FOLDER if folder_dialog else webview.FOLDER_DIALOG
                selected = window.create_file_dialog(dialog_type)
                if selected and len(selected) > 0:
                    return str(selected[0])
            except Exception:
                logging.warning("Folder selection dialog failed", exc_info=True)
            return ""

        window.expose(
            set_display_awake,
            get_volume_restore,
            set_volume_restore,
            get_always_on_top,
            set_always_on_top,
            pick_game_folder,
        )

        def confirm_close():
            confirmed = False
            try:
                persist_geometry()
                if not volume_changes.begin_exit():
                    confirmed = True
                    return True
                automatic = get_volume_restore()
                if automatic and display.submit(volume_changes.restore).result():
                    confirmed = True
                    return True
                message = ("部分播放器的音量未能恢复。" if automatic else "SimPlay 调整过播放器音量，退出时会保留当前音量。")
                confirmed = window.create_confirmation_dialog(
                    "退出 SimPlay", message + "\n\n你可以在 Windows 音量混合器中手动调回。现在退出吗？"
                )
                return confirmed
            finally:
                if not confirmed:
                    volume_changes.cancel_exit()

        def clear_display_request():
            if not set_display_awake(False):
                logging.warning("Could not clear the Windows display request")

        window.events.before_load += clear_display_request
        window.events.closing += confirm_close
        if hasattr(window.events, "shown"):
            window.events.shown += lambda *_a: resolve_hwnd()
        if hasattr(window.events, "resized"):
            window.events.resized += lambda *_a: persist_geometry()
        if hasattr(window.events, "moved"):
            window.events.moved += lambda *_a: persist_geometry()
        try:
            webview.start(gui="edgechromium", private_mode=False,
                          icon=str(Path(__file__).resolve().parent / "static" / "brand" / "simplay.ico"),
                          storage_path=str(_local_app_data() / "SimPlay" / "webview"))
        finally:
            clear_display_request()


def run(demo=False, relay=False, headless=False):
    from local_service import HTTPS_PORT, LocalService
    from server import PORT, VERSION, app, sim, smtc

    if demo:
        sim.configure(enabled=True, scenario="full_drive")

    if headless:
        with LocalService(app, PORT, HTTPS_PORT) as service:
            logging.info("SimPlay %s headless relay started (HTTP:%s HTTPS:%s)", VERSION, service.http_port, service.https_port)
            try:
                service.run()
            except KeyboardInterrupt:
                service.stop()
        return

    import webview
    with LocalService(app, PORT, HTTPS_PORT) as service:
        worker = threading.Thread(target=service.run, daemon=True)
        worker.start()
        try:
            deadline = time.monotonic() + 8
            while not service.started and worker.is_alive() and time.monotonic() < deadline:
                time.sleep(0.05)
            if not service.started:
                raise RuntimeError("SimPlay 本地服务启动失败。")
            show_window(webview, service.http_port, VERSION, smtc.volume_changes, start_relay=relay)
        finally:
            service.stop()
            worker.join(timeout=5)


def service_self_test():
    from local_service import LocalService
    from server import VERSION, app

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as reservation:
        reservation.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        reservation.bind(("0.0.0.0", 0))
        occupied_port = reservation.getsockname()[1]
        service = LocalService(app, occupied_port, 0)
        with service:
            worker = threading.Thread(target=service.run, daemon=True)
            worker.start()
            try:
                deadline = time.monotonic() + 8
                while not service.started and worker.is_alive() and time.monotonic() < deadline:
                    time.sleep(0.05)
                if not service.started:
                    raise RuntimeError("SimPlay 的本机 HTTP 或 HTTPS 服务未能启动。")
                if service.http_port == occupied_port or service.http_port == service.https_port:
                    raise RuntimeError("SimPlay 未能切换到空闲端口。")
                ca_pem = ssl.DER_cert_to_PEM_cert(app.state.public_certificate)
                opener = build_opener(ProxyHandler({}),
                                      HTTPSHandler(context=ssl.create_default_context(cadata=ca_pem)))
                with opener.open(f"http://127.0.0.1:{service.http_port}/api/info", timeout=3) as reply:
                    info = json.load(reply)
                if info.get("version") != VERSION:
                    raise RuntimeError("SimPlay 本机 HTTP 服务返回了错误版本。")
                with opener.open(f"http://127.0.0.1:{service.http_port}/api/setup/status", timeout=3) as reply:
                    setup_info = json.load(reply)
                if not setup_info.get("desktop") or "1.61" not in setup_info.get("supported_signal_versions", []):
                    raise RuntimeError("SimPlay 内置开源插件资源不完整。")
                with opener.open(f"https://127.0.0.1:{service.https_port}/", timeout=3) as reply:
                    if b"id=\"mapGame\"" not in reply.read():
                        raise RuntimeError("SimPlay 本机 HTTPS 页面内容不完整。")
                with opener.open(f"https://127.0.0.1:{service.https_port}/mobile-worker.js", timeout=3) as reply:
                    if b"addEventListener('fetch'" not in reply.read():
                        raise RuntimeError("SimPlay 手机网页安装组件不完整。")
                if info.get("lan_url") and not info["lan_url"].endswith(f":{service.https_port}"):
                    raise RuntimeError("SimPlay 副屏地址没有更新为实际 HTTPS 端口。")
                logging.info("SimPlay %s HTTP/HTTPS endpoint and occupied-port self-test passed", VERSION)
            finally:
                service.stop()
                worker.join(timeout=5)
            if worker.is_alive():
                raise RuntimeError("SimPlay 服务自检未能正常结束。")
    return 0


def _configure_logging():
    handlers = []
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        handlers.append(RotatingFileHandler(LOG, maxBytes=1_000_000, backupCount=2, encoding="utf-8"))
    except OSError:
        pass
    if sys.stderr is not None:
        handlers.append(logging.StreamHandler(sys.stderr))
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=handlers or None)


def main():
    try:
        _configure_logging()
        if sys.argv[1:] == ["--service-self-test"]:
            return service_self_test()
        args = set(sys.argv[1:])
        run(demo="--demo" in args, relay="--relay" in args, headless="--headless" in args)
    except Exception as exc:
        logging.exception("SimPlay startup failed")
        if sys.argv[1:] == ["--service-self-test"]:
            return 1
        if isinstance(exc, ImportError) and not FROZEN:
            message = "运行依赖缺失，请重新运行「1_首次运行点我安装依赖.bat」。"
        else:
            message = f"{exc}\n\n详细记录：{LOG}"
        ctypes.windll.user32.MessageBoxW(None, message, f"SimPlay {VERSION_FALLBACK}", 0x10)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
