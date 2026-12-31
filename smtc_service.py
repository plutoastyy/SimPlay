"""Read and control the current Windows media session."""
import asyncio
import hashlib
import logging
import math
import re
import time
from collections import OrderedDict
from contextlib import suppress

import httpx

from app_volume import VolumeChanges, app_volume

log = logging.getLogger(__name__)
MAX_COVER = 8 * 1024 * 1024
try:
    from winrt.windows.media import MediaPlaybackAutoRepeatMode as RepeatMode
    from winrt.windows.media.control import (
        GlobalSystemMediaTransportControlsSessionManager as SessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
    )
    from winrt.windows.storage.streams import Buffer, InputStreamOptions
except ImportError:
    SessionManager = None

CONTROLS = {
    "next": "is_next_enabled",
    "prev": "is_previous_enabled",
    "seek": "is_playback_position_enabled",
    "shuffle": "is_shuffle_enabled",
    "repeat": "is_repeat_enabled",
}
SOURCES = {
    "applemusic": "Apple Music", "apple.music": "Apple Music",
    "spotify": "Spotify", "cloudmusic": "网易云音乐", "qqmusic": "QQ 音乐",
    "kugou": "酷狗音乐", "kuwo": "酷我音乐", "kwmusic": "酷我音乐",
    "qishui": "汽水音乐", "sodamusic": "汽水音乐",
    "lxmusic": "洛雪音乐", "lx-music": "洛雪音乐",
    "yesplaymusic": "YesPlayMusic", "musicbee": "MusicBee",
    "aimp": "AIMP", "itunes": "iTunes", "foobar2000": "foobar2000", "vlc": "VLC",
    "chrome": "Chrome", "msedge": "Edge", "firefox": "Firefox",
}
REPEAT_MODES = {0: "off", 1: "track", 2: "list"}


def seconds(value):
    return value.total_seconds() if value is not None else 0.0


def image_type(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    return ""


def source_name(app_id):
    return next((name for key, name in SOURCES.items() if key in app_id.lower()),
                app_id.split("!")[-1].removesuffix(".exe")[:40] or "Windows 媒体")


def capabilities(playback, playing, duration):
    controls = playback.controls
    result = {action: bool(getattr(controls, name, False)) for action, name in CONTROLS.items()}
    result["toggle_play"] = controls.is_play_pause_toggle_enabled or (
        controls.is_pause_enabled if playing else controls.is_play_enabled
    )
    result["seek"] = result["seek"] and duration > 0
    return result


def track_id(session, props):
    metadata = (session.source_app_user_model_id, props.title, props.artist,
                props.album_title, props.track_number)
    return hashlib.sha256(repr(metadata).encode()).hexdigest()[:24]


class SMTCController:
    def __init__(self, on_cover_ready=None):
        self.manager = None
        self.covers = OrderedDict()
        self.cover_task = None
        self.cover_key = ""
        self.track = ""
        self.thumbnail_attempted = False
        self.itunes_attempted = False
        self.on_cover_ready = on_cover_ready
        self.anchor = None
        self.volume_changes = VolumeChanges()
        self._vol_cache = (None, None, -math.inf)  # (source_id, value, cached_at)

    async def session(self):
        if self.manager is None:
            self.manager = await asyncio.wait_for(SessionManager.request_async(), 2)
        return self.manager.get_current_session()

    async def close(self):
        if self.cover_task is not None:
            self.cover_task.cancel()
            with suppress(asyncio.CancelledError):
                await self.cover_task

    def prepare_cover(self, key, props=None):
        if key == self.track:
            # Players often populate props.thumbnail slightly after title/artist change.
            if (
                not self.cover_key
                and props is not None
                and props.thumbnail is not None
                and not self.thumbnail_attempted
                and (self.cover_task is None or self.cover_task.done())
            ):
                self.cover_task = asyncio.create_task(self.load_cover(key, props))
            return
        self.track = key
        self.cover_key = ""
        self.thumbnail_attempted = False
        self.itunes_attempted = False
        if self.cover_task is not None:
            self.cover_task.cancel()
        self.cover_task = asyncio.create_task(self.load_cover(key, props)) if props else None

    async def load_cover(self, key, props):
        data = b""
        try:
            if props.thumbnail is not None:
                self.thumbnail_attempted = True
                stream = await asyncio.wait_for(props.thumbnail.open_read_async(), 2)
                with stream:
                    size = int(stream.size)
                    if 0 < size <= MAX_COVER:
                        buffer = await asyncio.wait_for(
                            stream.read_async(Buffer(size), size, InputStreamOptions.NONE), 2
                        )
                        data = bytes(memoryview(buffer)[:buffer.length])
        except Exception:
            log.debug("Unable to read the Windows thumbnail", exc_info=True)
        mime = image_type(data)
        if not mime and props.title and props.artist and not self.itunes_attempted:
            self.itunes_attempted = True
            data = await self.fetch_artwork(props)
            mime = image_type(data)
        if not mime or key != self.track:
            return
        cover = hashlib.sha256(data).hexdigest()[:32]
        self.covers[cover] = (mime, data)
        self.covers.move_to_end(cover)
        if len(self.covers) > 6:
            self.covers.popitem(last=False)
        self.cover_key = cover
        if self.on_cover_ready is not None:
            self.on_cover_ready(key, cover)

    async def fetch_artwork(self, props):
        def normalized(value):
            return re.sub(r"[\W_]+", "", (value or "").casefold())

        try:
            async with httpx.AsyncClient(timeout=3) as client:
                search = await client.get(
                    "https://itunes.apple.com/search",
                    params={"term": f"{props.title} {props.artist}", "entity": "song", "limit": 5},
                )
                search.raise_for_status()
                for result in search.json().get("results", []):
                    if normalized(result.get("trackName")) != normalized(props.title):
                        continue
                    if normalized(result.get("artistName")) != normalized(props.artist):
                        continue
                    if props.album_title and normalized(result.get("collectionName")) != normalized(props.album_title):
                        continue
                    url = httpx.URL(result.get("artworkUrl100", ""))
                    if url.scheme != "https" or not url.host.endswith(".mzstatic.com"):
                        continue
                    hd_url = str(url).replace("100x100bb", "600x600bb")
                    async with client.stream("GET", hd_url) as response:
                        response.raise_for_status()
                        data = bytearray()
                        async for chunk in response.aiter_bytes():
                            if len(data) + len(chunk) > MAX_COVER:
                                return b""
                            data.extend(chunk)
                        return bytes(data)
        except (httpx.HTTPError, ValueError, TypeError, AttributeError):
            log.debug("No matching artwork available", exc_info=True)
        return b""

    def position(self, key, raw, playing, rate, duration):
        now = time.monotonic()
        anchor = self.anchor
        position = raw
        if anchor and anchor[0] == key and abs(raw - anchor[1]) <= 0.02:
            position = anchor[2] + (now - anchor[3]) * anchor[4]
            if anchor[4] != (rate if playing else 0):
                self.anchor = None
        else:
            self.anchor = None
        if self.anchor is None:
            self.anchor = (key, raw, position, now, rate if playing else 0)
        return min(position, duration) if duration > 0 else position

    async def get_state(self):
        if SessionManager is None:
            return {"status": "unavailable"}
        try:
            session = await self.session()
            if session is None:
                self.prepare_cover("")
                self.anchor = None
                return {"status": "idle"}
            props = await asyncio.wait_for(session.try_get_media_properties_async(), 2)
            playback = session.get_playback_info()
            timeline = session.get_timeline_properties()
            key = track_id(session, props)
            start = seconds(timeline.start_time)
            duration = max(0.0, seconds(timeline.end_time) - start)
            playing = playback.playback_status == PlaybackStatus.PLAYING
            rate = max(0, float(playback.playback_rate if playback.playback_rate is not None else 1))
            position = self.position(key, max(0.0, seconds(timeline.position) - start), playing, rate, duration)
            self.prepare_cover(key, props)
            source_id = session.source_app_user_model_id
            now_mono = time.monotonic()
            cached_src, cached_vol, cached_at = self._vol_cache
            if cached_src == source_id and (now_mono - cached_at) < 3.0:
                volume = cached_vol
            else:
                volume = await asyncio.to_thread(app_volume, source_id)
                self._vol_cache = (source_id, volume, now_mono)
            return {
                "status": "media", "track_key": key, "title": props.title or "未知曲目",
                "artist": props.artist or "", "album": props.album_title or "",
                "source": source_name(source_id), "position": round(position, 2),
                "duration": duration, "playing": playing, "rate": rate,
                "shuffle": playback.is_shuffle_active, "repeat": REPEAT_MODES.get(playback.auto_repeat_mode),
                "controls": capabilities(playback, playing, duration),
                "volume": volume,
                "cover": f"/api/cover/{self.cover_key}" if self.cover_key else "",
            }
        except Exception:
            log.debug("Unable to read the media session", exc_info=True)
            self.manager = None
            self.prepare_cover("")
            self.anchor = None
            return {"status": "unavailable"}

    async def execute_command(self, action, value, key):
        if SessionManager is None or action not in (*CONTROLS, "toggle_play", "volume") or not key:
            return False
        try:
            session = await self.session()
            if session is None:
                return False
            props = await asyncio.wait_for(session.try_get_media_properties_async(), 2)
            if track_id(session, props) != key:
                return False
            if action == "volume":
                if type(value) not in (int, float) or not 0 <= value <= 1:
                    return False
                ok = await asyncio.to_thread(self.volume_changes.set, session.source_app_user_model_id, value)
                if ok:
                    self._vol_cache = (session.source_app_user_model_id, float(value), time.monotonic())
                return ok
            playback = session.get_playback_info()
            playing = playback.playback_status == PlaybackStatus.PLAYING
            timeline = session.get_timeline_properties()
            start = seconds(timeline.start_time)
            duration = max(0.0, seconds(timeline.end_time) - start)
            if not capabilities(playback, playing, duration)[action]:
                return False
            if action == "toggle_play":
                if playback.controls.is_play_pause_toggle_enabled:
                    operation = session.try_toggle_play_pause_async()
                else:
                    operation = session.try_pause_async() if playing else session.try_play_async()
            elif action == "prev":
                operation = session.try_skip_previous_async()
            elif action == "next":
                operation = session.try_skip_next_async()
            elif action == "seek" and type(value) in (int, float) and math.isfinite(value):
                position = max(0, min(duration, value))
                operation = session.try_change_playback_position_async(round((start + position) * 10_000_000))
            elif action == "shuffle" and isinstance(value, bool):
                operation = session.try_change_shuffle_active_async(value)
            elif action == "repeat":
                order = {0: 2, 2: 1, 1: 0}
                mode = RepeatMode(order.get(playback.auto_repeat_mode, 2))
                operation = session.try_change_auto_repeat_mode_async(mode)
            else:
                return False
            ok = bool(await asyncio.wait_for(operation, 2))
            if ok and action == "seek":
                self.anchor = None
            return ok
        except Exception:
            log.debug("Media command failed", exc_info=True)
            return False
