"""Use the Windows volume mixer for the native player behind a media session."""
import logging
import re
from contextlib import contextmanager
from pathlib import PureWindowsPath
from threading import Lock

import comtypes
import psutil
from pycaw.api.audiopolicy import IAudioSessionControl2
from pycaw.constants import DEVICE_STATE, EDataFlow
from pycaw.utils import AudioSession, AudioUtilities

log = logging.getLogger(__name__)
RPC_E_CHANGED_MODE = -2147417850
PLAYER_EXECUTABLES = {
    "applemusic": {"applemusic.exe", "applemusicwin.exe"},
    "spotify": {"spotify.exe", "spotify"},
    "cloudmusic": {"cloudmusic.exe", "cloudmusic"},
    "qqmusic": {"qqmusic.exe", "qqmusic"},
    "kugou": {"kugou.exe", "kugoumusic.exe"},
    "kuwo": {"kwmusic.exe", "kuwomusic.exe"},
    "qishui": {"qishui.exe", "sodamusic.exe"},
    "lxmusic": {"lx-music-desktop.exe"},
    "yesplaymusic": {"yesplaymusic.exe"},
    "musicbee": {"musicbee.exe"},
    "aimp": {"aimp.exe"},
    "itunes": {"itunes.exe"},
    "foobar2000": {"foobar2000.exe"},
    "vlc": {"vlc.exe"},
}


@contextmanager
def com_context():
    """Initialize COM on the current thread, tolerating an existing MTA apartment."""
    initialized = False
    try:
        comtypes.CoInitialize()
        initialized = True
    except OSError as exc:
        if getattr(exc, "winerror", None) != RPC_E_CHANGED_MODE:
            raise
    try:
        yield
    finally:
        if initialized:
            comtypes.CoUninitialize()


def player_executables(source):
    # Match recognizable native SMTC source IDs, including Store package IDs.
    source = source.casefold().strip()
    filename = source.replace("\\", "/").rsplit("/", 1)[-1]
    if source.startswith("appleinc.applemusicwin_"):
        return PLAYER_EXECUTABLES["applemusic"]
    if source.startswith("spotifyab.spotifymusic_"):
        return PLAYER_EXECUTABLES["spotify"]
    for brand, names in PLAYER_EXECUTABLES.items():
        if filename in names or re.search(rf"(?:^|[.!]){brand}(?:app)?(?:[._!]|$)", source):
            return names
    if filename.startswith("netease") and "cloudmusic" in filename:
        return PLAYER_EXECUTABLES["cloudmusic"]
    return set()


def is_player_process(process, executables):
    name = process.name().casefold()
    if name in executables:
        return True
    if name != "amplibraryagent.exe" or executables != PLAYER_EXECUTABLES["applemusic"]:
        return False
    # The helper name is shared by Apple apps. Match its Music Store package.
    return any(
        part.startswith("appleinc.applemusicwin_") and part.endswith("__nzyj5cx40ttqa")
        for part in PureWindowsPath(process.exe().casefold()).parts[:-1]
    )


def matching_sessions(executables):
    devices = AudioUtilities.GetAllDevices(EDataFlow.eRender.value, DEVICE_STATE.ACTIVE.value)
    for device in devices:
        try:
            sessions = device.AudioSessionManager.GetSessionEnumerator()
            count = sessions.GetCount()
        except (AttributeError, OSError, comtypes.COMError):
            continue
        for index in range(count):
            try:
                session = AudioSession(sessions.GetSession(index).QueryInterface(IAudioSessionControl2))
                process = session.Process
                if session.State != 2 and process and is_player_process(process, executables):
                    yield session
            except (psutil.Error, OSError, AttributeError, comtypes.COMError):
                continue


def app_volume(source, value=None, changes=None):
    executables = player_executables(source)
    if not executables:
        return None
    try:
        with com_context():
            readback = None
            for session in matching_sessions(executables):
                try:
                    volume = session.SimpleAudioVolume
                    current = float(volume.GetMasterVolume())
                    if value is not None:
                        key = (source, session.InstanceIdentifier) if changes is not None else None
                        original, _ = changes.get(key, (current, current)) if key else (current, current)
                        volume.SetMasterVolume(value, None)
                        if key:
                            if abs(original - value) < .0001:
                                changes.pop(key, None)
                            else:
                                changes[key] = (original, value)
                        current = float(volume.GetMasterVolume())
                    if readback is None or session.State == 1:
                        readback = current
                except (OSError, comtypes.COMError):
                    log.debug("Audio session closed while adjusting volume", exc_info=True)
            return readback
    except Exception:
        log.debug("Application mixer unavailable", exc_info=True)
        return None


class VolumeChanges:
    """Track changes to each audio session until the desktop window exits."""

    def __init__(self):
        self._lock = Lock()
        self._changes = {}
        self._closing = False

    def set(self, source, value):
        with self._lock:
            if self._closing:
                return False
            return app_volume(source, value, self._changes) is not None

    def begin_exit(self):
        with self._lock:
            self._closing = True
            return bool(self._changes)

    def cancel_exit(self):
        with self._lock:
            self._closing = False

    def restore(self):
        with self._lock:
            failed = False
            seen_keys = set()
            try:
                with com_context():
                    for source in {source for source, _ in self._changes}:
                        for session in matching_sessions(player_executables(source)):
                            try:
                                key = (source, session.InstanceIdentifier)
                                if key not in self._changes:
                                    continue
                                seen_keys.add(key)
                                original, last = self._changes[key]
                                volume = session.SimpleAudioVolume
                                if abs(float(volume.GetMasterVolume()) - last) < .0001:
                                    volume.SetMasterVolume(original, None)
                                # Respect a subsequent manual change in the Windows mixer.
                                self._changes.pop(key, None)
                            except (OSError, comtypes.COMError):
                                failed = True
                                log.debug("Cannot restore an audio session", exc_info=True)
            except Exception:
                log.debug("Cannot enumerate audio sessions to restore", exc_info=True)
                return False
            # Sessions that are no longer active belonged to players already closed by the user.
            for key in [k for k in self._changes if k not in seen_keys]:
                self._changes.pop(key, None)
            return not failed and not self._changes
