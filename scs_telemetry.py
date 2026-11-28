"""Read RenCloud scs-sdk-plugin V.1.12.1 (shared memory revision 12)."""
import ctypes
import math
import re
import struct
import time
from collections import deque
from ctypes import wintypes
from pathlib import Path
from uuid import uuid4

import psutil

MAPPING_NAME = r"Local\SCSTelemetry"
FILE_MAP_READ = 4
PLUGIN_REVISION = 12
GAME_PROCESSES = {"ets2": "eurotrucks2.exe", "ats": "amtrucks.exe"}
GAMES = {1: "ets2", 2: "ats"}
GAME_FOLDERS = {"ets2": "Euro Truck Simulator 2", "ats": "American Truck Simulator"}
STALE_TIMEOUT = 4.0

# Byte offsets from scs-telemetry-common.hpp, revision 12.
PAUSED = 4
TIMESTAMPS = 8
REVISION = 40
GAME = 52
REST_STOP = 500
DASHBOARD_GEAR = 508
FUEL_CAPACITY = 704
CARGO_MASS = 748
SPEED = 948
CRUISE_SPEED = 988
FUEL = 1000
FUEL_RANGE = 1008
TRUCK_WEAR = (1036, 1040, 1044, 1048, 1052)
ODOMETER = 1056
ROUTE_DISTANCE = 1060
ROUTE_TIME = 1064
SPEED_LIMIT = 1068
CARGO_DAMAGE = 1468
TRUCK_POSITION = 2200
CRUISE_ACTIVE = 1541
TRUCK_ID = 2428
CARGO = 2620
DESTINATION = 2748
DESTINATION_COMPANY = 2876
ORIGIN = 3004
JOB_REWARD = 4000
ON_JOB = 4300
TRAILERS = 6000
TRAILER_SIZE = 1560
TRAILER_COUNT = 10
TRAILER_ATTACHED = 80
TRAILER_WEAR = (156, 160, 164)
SNAPSHOT_SIZE = TRAILERS + TRAILER_SIZE * TRAILER_COUNT
MONEY_EVENTS = ("cancelled", "delivered", "fined", "tollgate", "ferry", "train")
EVENT_AMOUNTS = 4200
EVENT_FLAGS = 4302
EVENT_TTL = 22.0

kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
open_mapping = kernel32.OpenFileMappingW
open_mapping.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR)
open_mapping.restype = wintypes.HANDLE
map_view = kernel32.MapViewOfFile
map_view.argtypes = (wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, ctypes.c_size_t)
map_view.restype = ctypes.c_void_p
unmap_view = kernel32.UnmapViewOfFile
unmap_view.argtypes = (ctypes.c_void_p,)
unmap_view.restype = wintypes.BOOL
close_handle = kernel32.CloseHandle
close_handle.argtypes = (wintypes.HANDLE,)
close_handle.restype = wintypes.BOOL


def documents_folder():
    path = ctypes.create_unicode_buffer(260)
    # CSIDL_PERSONAL also follows a relocated Documents folder.
    if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, path) == 0:
        return Path(path.value)
    return Path.home() / "Documents"


def fatigue_from_log(text):
    pending = current = None
    profile = None
    for match in re.finditer(
        r'log created on|: uset g_fatigue "([01])"|: Set profile finished: (.+)|: New profile selected: (.+)', text
    ):
        option, loaded, selected = match.groups()
        if option is not None:
            pending = option == "1"
        elif loaded is not None:
            profile, current, pending = loaded, pending, None
        elif selected is not None:
            if selected != profile:
                profile, current, pending = selected, pending, None
        else:
            pending = current = profile = None
    return current


def read_mapping():
    # Open only existing mappings and release them after each read so the game
    # can destroy its mapping even if it exits without clearing sdkActive.
    handle = open_mapping(FILE_MAP_READ, False, MAPPING_NAME)
    if not handle:
        return None
    try:
        address = map_view(handle, FILE_MAP_READ, 0, 0, SNAPSHOT_SIZE)
        if not address:
            return None
        try:
            snapshot = ctypes.string_at(address, SNAPSHOT_SIZE)
            for _ in range(3):
                current = ctypes.string_at(address, SNAPSHOT_SIZE)
                if current == snapshot:
                    return current
                snapshot = current
            return b""
        finally:
            unmap_view(address)
    finally:
        close_handle(handle)


def read_text(data, offset):
    return data[offset:offset + 64].split(b"\0", 1)[0].decode("utf-8", errors="replace").strip()


def nonnegative(data, offset):
    value, = struct.unpack_from("<f", data, offset)
    return value if math.isfinite(value) and value >= 0 else None


def percent(value):
    if value is None or value > 1:
        return None
    if value == 1:
        return 100
    return min(99.9, round(value * 100, 1))


def trailer_wear(data):
    wear = []
    for offset in range(TRAILERS, SNAPSHOT_SIZE, TRAILER_SIZE):
        if data[offset + TRAILER_ATTACHED] == 1:
            wear.extend(percent(nonnegative(data, offset + part)) for part in TRAILER_WEAR)
    return max((value for value in wear if value is not None), default=None)


def decode(data):
    if not data or len(data) < SNAPSHOT_SIZE or data[0] != 1:
        return {"status": "disconnected"}, None
    revision, = struct.unpack_from("<I", data, REVISION)
    game_id, = struct.unpack_from("<I", data, GAME)
    game = GAMES.get(game_id)
    if not revision or not game_id:
        return {"status": "waiting"}, None
    if revision != PLUGIN_REVISION or not game:
        return {"status": "unsupported"}, None

    heartbeat = struct.unpack_from("<QQQ", data, TIMESTAMPS)
    if not any(heartbeat) or not read_text(data, TRUCK_ID):
        return {"status": "waiting", "game": game}, None
    speed, = struct.unpack_from("<f", data, SPEED)
    if not math.isfinite(speed):
        return {"status": "waiting", "game": game}, None
    gear, = struct.unpack_from("<i", data, DASHBOARD_GEAR)
    rest, = struct.unpack_from("<i", data, REST_STOP)
    on_job = data[ON_JOB] == 1
    fuel = nonnegative(data, FUEL)
    capacity = nonnegative(data, FUEL_CAPACITY)
    cruise = nonnegative(data, CRUISE_SPEED)
    limit = nonnegative(data, SPEED_LIMIT)
    x, _, z, heading = struct.unpack_from("<4d", data, TRUCK_POSITION)
    position = {"x": x, "z": z, "heading": heading % 1} if (
        all(map(math.isfinite, (x, z, heading))) and (x != 0 or z != 0)
    ) else None
    wear = [value for offset in TRUCK_WEAR if (value := percent(nonnegative(data, offset))) is not None]
    job = None
    if on_job:
        distance = nonnegative(data, ROUTE_DISTANCE)
        travel_time = nonnegative(data, ROUTE_TIME)
        cargo_mass = nonnegative(data, CARGO_MASS)
        reward, = struct.unpack_from("<Q", data, JOB_REWARD)
        job = {
            "cargo": read_text(data, CARGO),
            "origin": read_text(data, ORIGIN),
            "destination": read_text(data, DESTINATION),
            "company": read_text(data, DESTINATION_COMPANY),
            "mass_kg": round(cargo_mass) if cargo_mass is not None else None,
            "damage_pct": percent(nonnegative(data, CARGO_DAMAGE)),
            "reward": str(reward),
            "remaining_km": round(distance / 1000, 1) if distance is not None else None,
            "remaining_seconds": round(travel_time) if travel_time is not None else None,
        }
    return {
        "status": "paused" if data[PAUSED] == 1 else "connected",
        "game": game,
        "speed_kmh": round(abs(speed) * 3.6, 1),
        "position": position,
        "cruise_active": data[CRUISE_ACTIVE] == 1 and bool(cruise),
        "cruise_kmh": round(cruise * 3.6, 1) if cruise is not None else None,
        "limit_kmh": round(limit * 3.6, 1) if limit else None,
        "gear": gear,
        "fuel_l": round(fuel, 1) if capacity and fuel is not None else None,
        "fuel_capacity_l": capacity or None,
        "fuel_range_km": nonnegative(data, FUEL_RANGE) if capacity else None,
        "wear_pct": max(wear, default=None),
        "trailer_wear_pct": trailer_wear(data),
        "rest_minutes": rest,
        "odometer_km": nonnegative(data, ODOMETER),
        "job": job,
    }, (game, *heartbeat)


class SCSTelemetry:
    def __init__(self):
        self.snapshot = {"status": "disconnected"}
        self.heartbeat = None
        self.last_update = 0.0
        self.process_check_at = -math.inf
        self.running_games = set()
        self.event_flags = None
        self.sampled_flags = None
        self.events = deque(maxlen=8)
        self.documents = documents_folder()
        self.fatigue_cache = {}

    def detect_games(self, now):
        if now - self.process_check_at >= 1:
            names = {
                (process.info["name"] or "").casefold()
                for process in psutil.process_iter(["name"])
            }
            self.running_games = {game for game, exe in GAME_PROCESSES.items() if exe in names}
            self.process_check_at = now
        return self.running_games

    def fatigue_enabled(self, game, now):
        checked, stamp, enabled = self.fatigue_cache.get(game, (-math.inf, None, None))
        if now - checked >= 1:
            log = self.documents / GAME_FOLDERS[game] / "game.log.txt"
            try:
                info = log.stat()
                latest = (info.st_mtime_ns, info.st_size)
                if stamp != latest:
                    enabled = fatigue_from_log(log.read_text(encoding="utf-8", errors="replace"))
                    stamp = latest
            except OSError:
                stamp = enabled = None
            self.fatigue_cache[game] = (now, stamp, enabled)
        return enabled

    def update_events(self, data, now, reset):
        # Revision 12 flips a flag on every event, including successive identical charges.
        flags = data[EVENT_FLAGS:EVENT_FLAGS + len(MONEY_EVENTS)]
        if reset or self.event_flags is None:
            self.events.clear()
            self.event_flags = flags
        elif flags == self.sampled_flags and flags != self.event_flags:
            # The plugin flips the flag before writing its amount. Wait for a second sample.
            amounts = struct.unpack_from("<6q", data, EVENT_AMOUNTS)
            for kind, before, after, amount in zip(MONEY_EVENTS, self.event_flags, flags, amounts):
                if before != after:
                    value = amount if kind == "delivered" else -abs(amount)
                    self.events.append((now, {
                        "id": uuid4().hex, "kind": kind, "amount": str(value),
                    }))
            self.event_flags = flags
        self.sampled_flags = flags
        while self.events and now - self.events[0][0] >= EVENT_TTL:
            self.events.popleft()
        return [event for _, event in self.events]

    def read(self):
        data = read_mapping()
        # A frame changed while copying. Try again on the next poll.
        if data == b"":
            return self.snapshot
        snapshot, heartbeat = decode(data)
        now = time.monotonic()
        reset_events = (not self.heartbeat or not heartbeat or heartbeat[0] != self.heartbeat[0]
                        or heartbeat[1] < self.heartbeat[1])
        if heartbeat != self.heartbeat:
            self.heartbeat = heartbeat
            self.last_update = now
        if heartbeat and now - self.last_update > STALE_TIMEOUT:
            game = snapshot["game"]
            if snapshot["status"] == "paused":
                if game not in self.detect_games(now):
                    snapshot = {"status": "disconnected"}
            else:
                snapshot = {"status": "waiting", "game": game}
        if snapshot["status"] in {"connected", "paused"}:
            snapshot["fatigue_enabled"] = self.fatigue_enabled(snapshot["game"], now)
            snapshot["events"] = self.update_events(data, now, reset_events)
        else:
            self.event_flags = None
            self.sampled_flags = None
            self.events.clear()
        if not snapshot.get("game"):
            running = self.detect_games(now)
            if len(running) == 1:
                snapshot["running_game"] = next(iter(running))
        self.snapshot = snapshot
        return snapshot
