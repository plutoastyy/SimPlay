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
SEMAPHORE_MAPPING_NAME = r"Local\ETS2LASemaphore"
ROUTE_MAPPING_NAME = r"Local\ETS2LARoute"
SEMAPHORE_COUNT = 40
SEMAPHORE_STRUCT = struct.Struct("<3f2h4fifii")
SEMAPHORE_SIZE = SEMAPHORE_STRUCT.size * SEMAPHORE_COUNT  # 1920 bytes
ROUTE_COUNT = 6000
ROUTE_STRUCT = struct.Struct("<Qff")
ROUTE_SIZE = ROUTE_STRUCT.size * ROUTE_COUNT  # 96000 bytes
ROUTE_FALLBACK_SIZE = 80000
ROUTE_POLL_INTERVAL = 0.45
TRAFFIC_LIGHT_STATES = {
    0: "off",
    1: "orange_to_red",
    2: "red",
    4: "orange_to_green",
    8: "green",
    32: "sleep",
}
GATE_STATES = {
    0: "closing",
    1: "closed",
    2: "opening",
    3: "open",
}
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
GAME_TIME = 64
RETARDER_BRAKE = 108
REST_STOP = 500
DASHBOARD_GEAR = 508
FUEL_CAPACITY = 704
CARGO_MASS = 748
SPEED = 948
ENGINE_RPM = 952
CRUISE_SPEED = 988
FUEL = 1000
FUEL_RANGE = 1008
TRUCK_WEAR = (1036, 1040, 1044, 1048, 1052)
ODOMETER = 1056
ROUTE_DISTANCE = 1060
ROUTE_TIME = 1064
SPEED_LIMIT = 1068
CARGO_DAMAGE = 1468
PARK_BRAKE = 1566
MOTOR_BRAKE = 1567
AIR_PRESSURE_WARNING = 1568
AIR_PRESSURE_EMERGENCY = 1569
FUEL_WARNING = 1570
WIPERS = 1577
BLINKER_LEFT_ACTIVE = 1578
BLINKER_RIGHT_ACTIVE = 1579
BLINKER_LEFT_ON = 1580
BLINKER_RIGHT_ON = 1581
LIGHTS_PARKING = 1582
LIGHTS_BEAM_LOW = 1583
LIGHTS_BEAM_HIGH = 1584
LIGHTS_BEACON = 1585
LIGHTS_HAZARD = 1588
CRUISE_ACTIVE = 1589
TRUCK_POSITION = 2200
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


FATIGUE_PATTERN = re.compile(
    r'log created on|: uset g_fatigue "([01])"|: Set profile finished: (.+)|: New profile selected: (.+)'
)


def _scan_fatigue_log(text, pending=None, current=None, profile=None):
    for match in FATIGUE_PATTERN.finditer(text):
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
    return pending, current, profile


def fatigue_from_log(text):
    return _scan_fatigue_log(text)[1]


def read_mapping(name=MAPPING_NAME, size=SNAPSHOT_SIZE):
    # Open only existing mappings and release them after each read so the game
    # can destroy its mapping even if it exits without clearing sdkActive.
    handle = open_mapping(FILE_MAP_READ, False, name)
    if not handle:
        return None
    try:
        address = map_view(handle, FILE_MAP_READ, 0, 0, size)
        if not address:
            return None
        try:
            # Fast single-copy tear guard for SCSTelemetry: verify 24B timestamp header before/after copy.
            if name == MAPPING_NAME and size >= 32:
                for _ in range(3):
                    ts_before = ctypes.string_at(address + TIMESTAMPS, 24)
                    snapshot = ctypes.string_at(address, size)
                    ts_after = ctypes.string_at(address + TIMESTAMPS, 24)
                    if ts_before == ts_after:
                        return snapshot
                return b""
            snapshot = ctypes.string_at(address, size)
            for _ in range(3):
                current = ctypes.string_at(address, size)
                if current == snapshot:
                    return current
                snapshot = current
            return b""
        finally:
            unmap_view(address)
    finally:
        close_handle(handle)


def _semaphore_forward_xz(qw, qx, qy, qz):
    # Rotate Prism3D local forward vector (0, 0, -1) by unit quaternion (w, x, y, z).
    fx = -2.0 * (qx * qz + qw * qy)
    fz = -(1.0 - 2.0 * (qx * qx + qy * qy))
    length = math.hypot(fx, fz)
    if length < 1e-5:
        return None
    return fx / length, fz / length


def _slice_upcoming_route(route_coords, truck_x, truck_z, max_dist_m=1500.0):
    """Project truck onto route polyline and return upcoming [(x, z, cum_dist_m), ...] up to max_dist_m."""
    if not route_coords or len(route_coords) < 2:
        return None
    best_idx = 0
    best_proj = route_coords[0]
    best_dist_sq = math.inf
    limit = min(len(route_coords) - 1, 90)
    for i in range(limit):
        ax, az = route_coords[i]
        bx, bz = route_coords[i + 1]
        dx = bx - ax
        dz = bz - az
        seg_sq = dx * dx + dz * dz
        if seg_sq > 1e-6:
            t = ((truck_x - ax) * dx + (truck_z - az) * dz) / seg_sq
            t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
        else:
            t = 0.0
        px = ax + t * dx
        pz = az + t * dz
        d2 = (truck_x - px) ** 2 + (truck_z - pz) ** 2
        if d2 < best_dist_sq:
            best_dist_sq = d2
            best_idx = i
            best_proj = (px, pz)
    # If truck is far off-route (>65m), don't force route snapping.
    if best_dist_sq > 65.0 * 65.0:
        return None

    upcoming = [(best_proj[0], best_proj[1], 0.0)]
    cum = 0.0
    prev_x, prev_z = best_proj
    for j in range(best_idx + 1, len(route_coords)):
        nx, nz = route_coords[j]
        seg = math.hypot(nx - prev_x, nz - prev_z)
        if seg < 0.5:
            continue
        if cum + seg >= max_dist_m:
            ratio = (max_dist_m - cum) / seg
            upcoming.append((prev_x + (nx - prev_x) * ratio, prev_z + (nz - prev_z) * ratio, max_dist_m))
            break
        cum += seg
        upcoming.append((nx, nz, cum))
        prev_x, prev_z = nx, nz
    return upcoming if len(upcoming) >= 2 else None


def _point_to_upcoming_route(wx, wz, upcoming):
    """Return (perp_dist_m, along_dist_m, tangent_x, tangent_z) of point to upcoming route."""
    best_perp_sq = math.inf
    best_along = 0.0
    best_tx = 0.0
    best_tz = -1.0
    for i in range(len(upcoming) - 1):
        ax, az, a_cum = upcoming[i]
        bx, bz, _ = upcoming[i + 1]
        dx = bx - ax
        dz = bz - az
        seg_sq = dx * dx + dz * dz
        if seg_sq < 1e-6:
            continue
        seg_len = math.sqrt(seg_sq)
        t = ((wx - ax) * dx + (wz - az) * dz) / seg_sq
        t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
        px = ax + t * dx
        pz = az + t * dz
        d2 = (wx - px) ** 2 + (wz - pz) ** 2
        if d2 < best_perp_sq:
            best_perp_sq = d2
            best_along = a_cum + t * seg_len
            best_tx = dx / seg_len
            best_tz = dz / seg_len
    if not math.isfinite(best_perp_sq):
        return None
    return math.sqrt(best_perp_sq), best_along, best_tx, best_tz


def _resample_upcoming(upcoming, step_m=10.0, max_dist_m=1200.0):
    """Resample upcoming [(x, z, cum_dist)] uniformly every step_m meters for stable turn angles."""
    if not upcoming or len(upcoming) < 2:
        return []
    total = min(upcoming[-1][2], max_dist_m)
    if total < step_m:
        return [(upcoming[0][0], upcoming[0][1]), (upcoming[-1][0], upcoming[-1][1])]
    pts = [(upcoming[0][0], upcoming[0][1])]
    seg_i = 0
    target = step_m
    while target <= total and seg_i < len(upcoming) - 1:
        while seg_i < len(upcoming) - 2 and upcoming[seg_i + 1][2] < target:
            seg_i += 1
        ax, az, a_d = upcoming[seg_i]
        bx, bz, b_d = upcoming[seg_i + 1]
        span = b_d - a_d
        if span > 1e-5:
            frac = max(0.0, min(1.0, (target - a_d) / span))
            pts.append((ax + (bx - ax) * frac, az + (bz - az) * frac))
        else:
            pts.append((bx, bz))
        target += step_m
    return pts


def compute_next_turn(route_coords, position, nav_km, dest_label=""):
    """Compute upcoming navigation maneuver from live route geometry (real data only)."""
    has_nav = nav_km is not None and nav_km > 0
    fallback_m = round(nav_km * 1000.0) if has_nav else None
    if not route_coords or not position:
        if has_nav:
            return {
                "maneuver": "arrive" if fallback_m <= 140 else "straight",
                "dist_m": fallback_m,
                "angle_deg": 0,
                "dest_label": dest_label or "导航目的地",
            }
        return None

    tx = position.get("x")
    tz = position.get("z")
    if tx is None or tz is None or not (math.isfinite(tx) and math.isfinite(tz)):
        return None

    upcoming = _slice_upcoming_route(route_coords, tx, tz, max_dist_m=1400.0)
    if not upcoming:
        if has_nav:
            return {
                "maneuver": "arrive" if fallback_m <= 140 else "straight",
                "dist_m": fallback_m,
                "angle_deg": 0,
                "dest_label": dest_label or "导航目的地",
            }
        return None

    rem_geom_m = upcoming[-1][2]
    # Check total remaining distance to destination.
    end_x, end_z = route_coords[-1]
    at_end = math.hypot(upcoming[-1][0] - end_x, upcoming[-1][1] - end_z) < 25.0
    if at_end and rem_geom_m <= 160.0:
        return {
            "maneuver": "arrive",
            "dist_m": max(0, round(rem_geom_m)),
            "angle_deg": 0,
            "dest_label": dest_label or "导航目的地",
        }

    step = 10.0
    pts = _resample_upcoming(upcoming, step_m=step, max_dist_m=1200.0)
    if len(pts) < 6:
        return {
            "maneuver": "arrive" if (at_end and rem_geom_m <= 160.0) else "straight",
            "dist_m": max(0, round(rem_geom_m)) if at_end else (fallback_m or round(rem_geom_m)),
            "angle_deg": 0,
            "dest_label": dest_label or "导航目的地",
        }

    def turn_deg_at(idx):
        i0 = max(0, idx - 3)
        i1 = min(len(pts) - 1, idx + 4)
        v1x = pts[idx][0] - pts[i0][0]
        v1z = pts[idx][1] - pts[i0][1]
        v2x = pts[i1][0] - pts[idx][0]
        v2z = pts[i1][1] - pts[idx][1]
        if math.hypot(v1x, v1z) < 5.0 or math.hypot(v2x, v2z) < 5.0:
            return 0.0
        # Positive = right turn, negative = left turn in ETS2 (+X East, -Z North).
        cross = v1x * v2z - v1z * v2x
        dot = v1x * v2x + v1z * v2z
        return math.degrees(math.atan2(cross, dot))

    turn_start = None
    for k in range(2, len(pts) - 2):
        deg = turn_deg_at(k)
        if abs(deg) >= 28.0:
            turn_start = k
            break

    if turn_start is None:
        return {
            "maneuver": "arrive" if (at_end and rem_geom_m <= 160.0) else "straight",
            "dist_m": fallback_m if fallback_m is not None else round(rem_geom_m),
            "angle_deg": 0,
            "dest_label": dest_label or "导航目的地",
        }

    # Find peak turn angle within the same junction window (+70m) so a 90deg turn classifies accurately.
    peak_deg = turn_deg_at(turn_start)
    for k in range(turn_start + 1, min(len(pts) - 1, turn_start + 8)):
        d = turn_deg_at(k)
        if d * peak_deg > 0 and abs(d) > abs(peak_deg):
            peak_deg = d

    abs_peak = abs(peak_deg)
    if abs_peak >= 132.0:
        maneuver = "uturn_right" if peak_deg > 0 else "uturn_left"
    elif abs_peak >= 56.0:
        maneuver = "right" if peak_deg > 0 else "left"
    else:
        maneuver = "slight_right" if peak_deg > 0 else "slight_left"

    return {
        "maneuver": maneuver,
        "dist_m": max(5, round(turn_start * step)),
        "angle_deg": round(peak_deg),
        "dest_label": dest_label or "导航目的地",
    }


def decode_semaphores(data, position, route_coords=None):
    """Decode MIT ets2la_plugin Local\\ETS2LASemaphore (40 x 48B) with route-aware & tight proximity filtering."""
    if not data or len(data) < SEMAPHORE_SIZE:
        return [], None
    truck_x = position["x"] if position else None
    truck_y = position.get("y") if position else None
    truck_z = position["z"] if position else None
    heading = position["heading"] if position else None
    has_pose = all(v is not None and math.isfinite(v) for v in (truck_x, truck_z, heading))
    has_y = truck_y is not None and math.isfinite(truck_y)
    if has_pose:
        angle = heading * 2.0 * math.pi
        fwd_x = -math.sin(angle)
        fwd_z = -math.cos(angle)
        right_x = math.cos(angle)
        right_z = -math.sin(angle)
    else:
        fwd_x = fwd_z = right_x = right_z = 0.0

    # When an active GPS route exists and the truck is on it, strictly match signals ON the upcoming route!
    upcoming_route = _slice_upcoming_route(route_coords, truck_x, truck_z, max_dist_m=150.0) if (has_pose and route_coords) else None

    items = []
    best_ahead = None
    best_score = math.inf

    for index in range(SEMAPHORE_COUNT):
        x, y, z, cx, cz, qw, qx, qy, qz, kind_id, remaining, state_id, sem_id = (
            SEMAPHORE_STRUCT.unpack_from(data, index * SEMAPHORE_STRUCT.size)
        )
        if kind_id == 1:
            kind = "light"
            state = TRAFFIC_LIGHT_STATES.get(state_id)
        elif kind_id == 2:
            kind = "gate"
            state = GATE_STATES.get(state_id)
        else:
            continue
        if not state or not all(map(math.isfinite, (x, y, z, qw, qx, qy, qz, remaining))):
            continue
        wx = x + cx * 512.0
        wz = z + cz * 512.0
        if wx == 0.0 and wz == 0.0 and sem_id == 0:
            continue

        # Reject signals on elevated overpasses or lower tunnels (>7.5m vertical separation).
        if has_y and abs(y - truck_y) > 7.5:
            continue

        rem = round(max(0.0, min(999.0, remaining)), 1) if remaining > 0 else 0.0
        dist_m = None
        ahead_m = None
        right_m = None
        sem_fwd = _semaphore_forward_xz(qw, qx, qy, qz)

        if has_pose:
            dx = wx - truck_x
            dz = wz - truck_z
            dist_m = math.hypot(dx, dz)
            if dist_m > 220.0:
                continue
            ahead_m = dx * fwd_x + dz * fwd_z
            right_m = dx * right_x + dz * right_z

        entry = {
            "id": sem_id if sem_id else index + 1,
            "kind": kind,
            "state": state,
            "remaining_s": rem,
            "x": round(wx, 2),
            "z": round(wz, 2),
            "dist_m": round(dist_m) if dist_m is not None else None,
            "ahead": False,
        }
        items.append((dist_m if dist_m is not None else 9999.0, entry))

        if not has_pose or ahead_m is None:
            continue
        if kind == "light" and state == "off":
            continue
        if kind == "gate" and state == "open":
            continue

        # Route-aware selection: ONLY trigger when the signal sits directly on the upcoming GPS route (<=135m)!
        if upcoming_route is not None:
            proj = _point_to_upcoming_route(wx, wz, upcoming_route)
            if proj is not None:
                perp_m, along_m, rtx, rtz = proj
                on_corridor = perp_m <= 11.0 and 0.0 <= along_m <= 135.0
                # Also allow right at stop line (-2.5m..12m directly ahead) so countdown never flickers off while stopped.
                at_stopline = (-2.5 <= ahead_m <= 12.0 and abs(right_m) <= 9.0)
                if on_corridor or at_stopline:
                    ref_x, ref_z = (rtx, rtz) if on_corridor else (fwd_x, fwd_z)
                    aligned = True if (kind == "gate" or sem_fwd is None) else (abs(sem_fwd[0] * ref_x + sem_fwd[1] * ref_z) >= 0.78)
                    if aligned:
                        effective_dist = along_m if on_corridor else max(0.0, ahead_m)
                        score = effective_dist + perp_m * 1.6
                        if score < best_score:
                            best_score = score
                            best_ahead = dict(entry, dist_m=round(effective_dist))
                            best_ahead["_ref"] = entry
        else:
            # Free-roam mode (no active GPS route): tight approaching lane corridor only (<=105m ahead, <=9.5m lateral).
            max_lat = 9.5 if kind == "light" else 10.5
            aligned = True if (kind == "gate" or sem_fwd is None) else (abs(sem_fwd[0] * fwd_x + sem_fwd[1] * fwd_z) >= 0.80)
            if aligned and -2.5 <= ahead_m <= 105.0 and abs(right_m) <= max_lat:
                score = max(0.0, ahead_m) + abs(right_m) * 1.8 + (10.0 if ahead_m < 0 else 0.0)
                if score < best_score:
                    best_score = score
                    best_ahead = dict(entry, dist_m=round(max(0.0, ahead_m)))
                    best_ahead["_ref"] = entry

    if best_ahead is not None:
        ref = best_ahead.pop("_ref", None)
        if ref is not None:
            ref["ahead"] = True
            ref["dist_m"] = best_ahead["dist_m"]
        best_ahead["ahead"] = True

    items.sort(key=lambda pair: pair[0])
    visible = [entry for _, entry in items[:14] if not (entry["kind"] == "light" and entry["state"] == "off")]
    return visible, best_ahead


def _simplify_polyline(points, epsilon):
    """Iterative Ramer-Douglas-Peucker simplification preserving start and destination."""
    if len(points) <= 2 or epsilon <= 0:
        return points
    eps_sq = epsilon * epsilon
    keep = bytearray(len(points))
    keep[0] = 1
    keep[-1] = 1
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        if end - start <= 1:
            continue
        x1, z1 = points[start]
        x2, z2 = points[end]
        dx = x2 - x1
        dz = z2 - z1
        seg_sq = dx * dx + dz * dz
        max_dist_sq = -1.0
        best_idx = -1
        for idx in range(start + 1, end):
            px, pz = points[idx]
            if seg_sq <= 1e-6:
                dist_sq = (px - x1) ** 2 + (pz - z1) ** 2
            else:
                t = ((px - x1) * dx + (pz - z1) * dz) / seg_sq
                t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
                cx = x1 + t * dx
                cz = z1 + t * dz
                dist_sq = (px - cx) ** 2 + (pz - cz) ** 2
            if dist_sq > max_dist_sq:
                max_dist_sq = dist_sq
                best_idx = idx
        if max_dist_sq > eps_sq and best_idx != -1:
            keep[best_idx] = 1
            stack.append((start, best_idx))
            stack.append((best_idx, end))
    return [pt for pt, flag in zip(points, keep) if flag]


def decode_route(data, node_lookup, position=None, dest_label=""):
    """Decode MIT ets2la_plugin Local\\ETS2LARoute (<Qff x 6000) into ordered world polyline."""
    if not data or node_lookup is None:
        return None
    count = len(data) // ROUTE_STRUCT.size
    if count <= 0:
        return None

    items = []
    for idx in range(count):
        uid, dist_m, time_s = ROUTE_STRUCT.unpack_from(data, idx * ROUTE_STRUCT.size)
        if uid == 0:
            break
        if not (math.isfinite(dist_m) and math.isfinite(time_s)):
            continue
        items.append((uid, max(0.0, dist_m), max(0.0, time_s)))

    if not items:
        return None

    # Normalize strictly to truck -> destination (descending remaining distance).
    if len(items) >= 2 and items[0][1] < items[-1][1]:
        items.reverse()

    coords = []
    for uid, dist_m, _time_s in items:
        pt = node_lookup.get(uid)
        if pt is None:
            continue
        x, z = pt
        if not (math.isfinite(x) and math.isfinite(z)):
            continue
        if coords:
            lx, lz = coords[-1]
            if math.hypot(x - lx, z - lz) < 1.0:
                continue
        coords.append((x, z))

    if not coords:
        return None

    dest_x, dest_z = coords[-1]
    full_coords = list(coords)

    # Preserve full detail close to the truck while simplifying distant highway stretches.
    if len(coords) > 220:
        near_split = 0
        if position and math.isfinite(position.get("x", math.nan)) and math.isfinite(position.get("z", math.nan)):
            tx, tz = position["x"], position["z"]
            for i, (cx, cz) in enumerate(coords):
                if math.hypot(cx - tx, cz - tz) > 3500.0:
                    near_split = i
                    break
        near = coords[:near_split]
        far = coords[near_split:]
        eps = 22.0
        while len(near) + len(far) > 680 and eps <= 250.0:
            far = _simplify_polyline(far, eps)
            eps *= 1.6
        if near and far and near[-1] == far[0]:
            coords = near + far[1:]
        else:
            coords = near + far

    return {
        "source": "ets2la",
        "points": [[round(x, 1), round(z, 1)] for x, z in coords],
        "destination": {
            "x": round(dest_x, 1),
            "z": round(dest_z, 1),
            "label": dest_label or "导航目的地",
        },
        "node_count": len(items),
        "_full_coords": full_coords,
    }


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
    game_time, = struct.unpack_from("<I", data, GAME_TIME)
    retarder, = struct.unpack_from("<I", data, RETARDER_BRAKE)
    rpm = nonnegative(data, ENGINE_RPM)
    on_job = data[ON_JOB] == 1
    fuel = nonnegative(data, FUEL)
    capacity = nonnegative(data, FUEL_CAPACITY)
    cruise = nonnegative(data, CRUISE_SPEED)
    limit = nonnegative(data, SPEED_LIMIT)
    indicators = {
        "blinker_left": data[BLINKER_LEFT_ON] == 1,
        "blinker_right": data[BLINKER_RIGHT_ON] == 1,
        "blinker_left_active": data[BLINKER_LEFT_ACTIVE] == 1,
        "blinker_right_active": data[BLINKER_RIGHT_ACTIVE] == 1,
        "hazard": data[LIGHTS_HAZARD] == 1,
        "parking_lights": data[LIGHTS_PARKING] == 1,
        "beam_low": data[LIGHTS_BEAM_LOW] == 1,
        "beam_high": data[LIGHTS_BEAM_HIGH] == 1,
        "beacon": data[LIGHTS_BEACON] == 1,
        "park_brake": data[PARK_BRAKE] == 1,
        "motor_brake": data[MOTOR_BRAKE] == 1,
        "retarder": int(retarder) if retarder < 20 else 0,
        "air_warning": data[AIR_PRESSURE_WARNING] == 1 or data[AIR_PRESSURE_EMERGENCY] == 1,
        "fuel_warning": data[FUEL_WARNING] == 1,
        "wipers": data[WIPERS] == 1,
    }
    x, y, z, heading = struct.unpack_from("<4d", data, TRUCK_POSITION)
    position = {
        "x": round(x, 2),
        "y": round(y, 2),
        "z": round(z, 2),
        "heading": round(heading % 1, 5),
    } if (all(map(math.isfinite, (x, y, z, heading))) and (x != 0 or z != 0)) else None
    wear = [value for offset in TRUCK_WEAR if (value := percent(nonnegative(data, offset))) is not None]
    distance = nonnegative(data, ROUTE_DISTANCE)
    travel_time = nonnegative(data, ROUTE_TIME)
    job = None
    if on_job:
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
    fuel_range = nonnegative(data, FUEL_RANGE) if capacity else None
    odometer = nonnegative(data, ODOMETER)
    return {
        "status": "paused" if data[PAUSED] == 1 else "connected",
        "game": game,
        "game_time_minutes": int(game_time) if game_time > 0 else None,
        "speed_kmh": round(abs(speed) * 3.6, 1),
        "rpm": round(rpm) if rpm is not None else None,
        "position": position,
        "cruise_active": (data[CRUISE_ACTIVE] == 1 or bool(cruise)) and bool(cruise),
        "cruise_kmh": round(cruise * 3.6, 1) if cruise is not None else None,
        "limit_kmh": round(limit * 3.6, 1) if limit else None,
        "gear": gear,
        "indicators": indicators,
        "fuel_l": round(fuel, 1) if capacity and fuel is not None else None,
        "fuel_capacity_l": round(capacity, 1) if capacity else None,
        "fuel_range_km": round(fuel_range, 1) if fuel_range is not None else None,
        "wear_pct": max(wear, default=None),
        "trailer_wear_pct": trailer_wear(data),
        "rest_minutes": rest,
        "odometer_km": round(odometer, 1) if odometer is not None else None,
        "nav_km": round(distance / 1000, 1) if distance is not None and distance > 0 else None,
        "nav_seconds": round(travel_time) if travel_time is not None and travel_time > 0 else None,
        "job": job,
    }, (game, *heartbeat)


class SCSTelemetry:
    def __init__(self, node_store=None):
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
        self.last_semaphores = ([], None, None)
        self.node_store = node_store
        self.route_data = None
        self._route_coords = None
        self.route_revision = 0
        self._route_poll_at = -math.inf
        self._route_sig = None

    def read_semaphores(self, position):
        raw = read_mapping(SEMAPHORE_MAPPING_NAME, SEMAPHORE_SIZE)
        if raw is None:
            self.last_semaphores = ([], None, None)
            return self.last_semaphores
        if raw == b"":
            return self.last_semaphores
        semaphores, ahead = decode_semaphores(raw, position, route_coords=self._route_coords)
        self.last_semaphores = (semaphores, ahead, "ets2la")
        return self.last_semaphores

    def _set_route(self, next_route, sig, full_coords=None):
        self._route_sig = sig
        self._route_coords = full_coords
        if next_route != self.route_data:
            self.route_data = next_route
            self.route_revision += 1

    def update_route(self, game, nav_km, position, job, now):
        # Clear immediately when game reports no active navigation distance (ets2la_plugin retains old route bytes).
        if not game or not nav_km or nav_km <= 0:
            self._set_route(None, None, None)
            self._route_poll_at = now
            return
        if self.node_store is None:
            self._set_route(None, None, None)
            return
        lookup = self.node_store.get_lookup(game)
        if lookup is None:
            return
        # Poll route memory at ~2Hz unless no route is loaded yet.
        if self._route_sig is not None and (now - self._route_poll_at) < ROUTE_POLL_INTERVAL:
            return
        self._route_poll_at = now
        raw = read_mapping(ROUTE_MAPPING_NAME, ROUTE_SIZE)
        if raw is None:
            raw = read_mapping(ROUTE_MAPPING_NAME, ROUTE_FALLBACK_SIZE)
        if raw is None:
            self._set_route(None, None, None)
            return
        if raw == b"":
            return
        dest_label = ""
        if isinstance(job, dict):
            city = job.get("destination") or ""
            comp = job.get("company") or ""
            dest_label = f"{city} · {comp}" if city and comp else (city or comp)
        # Fast change detection before full binary-search decode.
        first_uid, first_dist, _ = ROUTE_STRUCT.unpack_from(raw, 0)
        if first_uid == 0:
            self._set_route(None, None, None)
            return
        sig = (game, lookup.count, dest_label, first_uid, round(first_dist, 0), hash(raw))
        if sig == self._route_sig:
            return
        decoded = decode_route(raw, lookup, position=position, dest_label=dest_label)
        full_coords = None
        if decoded is not None:
            full_coords = decoded.pop("_full_coords", None)
            decoded["game"] = game
        self._set_route(decoded, sig, full_coords)

    def detect_games(self, now, interval=1.0):
        if now - self.process_check_at >= interval:
            names = {
                (process.info["name"] or "").casefold()
                for process in psutil.process_iter(["name"])
            }
            self.running_games = {game for game, exe in GAME_PROCESSES.items() if exe in names}
            self.process_check_at = now
        return self.running_games

    def fatigue_enabled(self, game, now):
        entry = self.fatigue_cache.get(game)
        if entry is None:
            entry = {"checked": -math.inf, "stamp": None, "offset": 0, "partial": "", "state": (None, None, None)}
            self.fatigue_cache[game] = entry
        if now - entry["checked"] >= 1:
            log = self.documents / GAME_FOLDERS[game] / "game.log.txt"
            try:
                info = log.stat()
                latest = (info.st_mtime_ns, info.st_size)
                if entry["stamp"] != latest:
                    if info.st_size < entry["offset"]:
                        entry["offset"] = 0
                        entry["partial"] = ""
                        entry["state"] = (None, None, None)
                    with log.open("rb") as handle:
                        handle.seek(entry["offset"])
                        chunk = handle.read()
                    entry["offset"] += len(chunk)
                    if chunk:
                        text = entry["partial"] + chunk.decode("utf-8", errors="replace")
                        if "\n" in text:
                            complete, entry["partial"] = text.rsplit("\n", 1)
                            entry["state"] = _scan_fatigue_log(complete + "\n", *entry["state"])
                        else:
                            entry["partial"] = text
                    entry["stamp"] = latest
            except OSError:
                entry["stamp"] = None
                entry["offset"] = 0
                entry["partial"] = ""
                entry["state"] = (None, None, None)
            entry["checked"] = now
        return entry["state"][1]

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
            # Update route first so semaphore filtering and next-turn geometry use the active GPS path.
            self.update_route(
                snapshot["game"],
                snapshot.get("nav_km"),
                snapshot.get("position"),
                snapshot.get("job"),
                now,
            )
            snapshot["route_revision"] = self.route_revision
            semaphores, ahead, signal_source = self.read_semaphores(snapshot.get("position"))
            snapshot["signal_source"] = signal_source
            snapshot["signal_ahead"] = ahead
            snapshot["semaphores"] = semaphores
            dest_label = ""
            job = snapshot.get("job")
            if isinstance(job, dict):
                city = job.get("destination") or ""
                comp = job.get("company") or ""
                dest_label = f"{city} · {comp}" if city and comp else (city or comp)
            snapshot["nav_turn"] = compute_next_turn(
                self._route_coords,
                snapshot.get("position"),
                snapshot.get("nav_km"),
                dest_label=dest_label,
            )
        else:
            self.event_flags = None
            self.sampled_flags = None
            self.events.clear()
            self.last_semaphores = ([], None, None)
            self._set_route(None, None, None)
            snapshot["route_revision"] = self.route_revision
            snapshot["nav_turn"] = None
        if not snapshot.get("game"):
            running = self.detect_games(now, interval=4.0)
            if len(running) == 1:
                snapshot["running_game"] = next(iter(running))
        self.snapshot = snapshot
        return snapshot
