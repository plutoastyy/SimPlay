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
VERSION_FALLBACK = "0.3.6.1"
ES_CONTINUOUS = 0x80000000
ES_DISPLAY_REQUIRED = 0x00000002


def request_display_awake(enabled: bool) -> bool:
    set_state = ctypes.windll.kernel32.SetThreadExecutionState
    set_state.argtypes = (ctypes.c_uint32,)
    set_state.restype = ctypes.c_uint32
    flags = ES_CONTINUOUS | ES_DISPLAY_REQUIRED if enabled else ES_CONTINUOUS
    return bool(set_state(flags))


def show_window(webview, port, version, volume_changes):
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

        window = webview.create_window(
            f"SimPlay {version}", f"http://127.0.0.1:{port}/?desktop", width=1280, height=760,
            min_size=(760, 520), background_color="#101112",
        )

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

        window.expose(set_display_awake, get_volume_restore, set_volume_restore, pick_game_folder)

        def confirm_close():
            confirmed = False
            try:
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
        try:
            webview.start(gui="edgechromium", private_mode=False,
                          icon=str(Path(__file__).resolve().parent / "static" / "brand" / "simplay.ico"),
                          storage_path=str(_local_app_data() / "SimPlay" / "webview"))
        finally:
            clear_display_request()


def run(demo=False):
    import webview
    from local_service import HTTPS_PORT, LocalService
    from server import PORT, VERSION, app, sim, smtc

    if demo:
        sim.configure(enabled=True, scenario="full_drive")

    with LocalService(app, PORT, HTTPS_PORT) as service:
        worker = threading.Thread(target=service.run, daemon=True)
        worker.start()
        try:
            deadline = time.monotonic() + 8
            while not service.started and worker.is_alive() and time.monotonic() < deadline:
                time.sleep(0.05)
            if not service.started:
                raise RuntimeError("SimPlay 本地服务启动失败。")
            show_window(webview, service.http_port, VERSION, smtc.volume_changes)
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
        run(demo="--demo" in sys.argv[1:])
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
