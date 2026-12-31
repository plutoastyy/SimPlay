"""Built-in live ETS2 driving simulator for testing SimPlay without launching the game.

Generates realistic 20Hz telemetry along real Berlin roads from ets2.pmtiles,
including real binary Local\\ETS2LASemaphore packets fed through decode_semaphores()
and real GPS route geometry fed through compute_next_turn().
"""
import math
import time
from uuid import uuid4

from scs_telemetry import (
    SEMAPHORE_SIZE,
    SEMAPHORE_STRUCT,
    compute_next_turn,
    decode_semaphores,
)

# Real connected Berlin city/arterial route extracted from ets2.pmtiles (~1,202m, real curves & turns)
BERLIN_CITY_ROUTE = [
    (12180.6, -11325.1), (12166.5, -11290.7), (12150.2, -11257.5), (12131.5, -11224.9),
    (12111.1, -11193.5), (12089.0, -11163.3), (12065.7, -11133.7), (12016.2, -11077.6),
    (11867.1, -10918.0), (11863.0, -10914.5), (11853.0, -10910.0), (11841.2, -10908.5),
    (11835.4, -10908.6), (11825.5, -10912.3), (11648.9, -11018.9), (11642.5, -11021.4),
    (11636.1, -11023.3), (11622.7, -11023.5), (11345.1, -10987.6), (11335.7, -10987.2),
    (11325.8, -10988.0), (11307.2, -10992.5), (11288.1, -11000.0), (11248.8, -11019.1),
    (11226.2, -11026.1),
]

# Real Berlin ring motorway corridor extracted from ets2.pmtiles (~1,850m smooth Autobahn)
BERLIN_HIGHWAY_ROUTE = [
    (12273.6, -9938.7), (12275.9, -10102.3), (12276.4, -10301.9), (12275.2, -10365.1),
    (12272.8, -10427.7), (12266.8, -10489.7), (12258.6, -10551.8), (12250.5, -10592.0),
    (12240.7, -10632.3), (12229.1, -10672.0), (12215.2, -10710.6), (12198.9, -10748.6),
    (12180.3, -10785.4), (12159.3, -10820.0), (12129.6, -10858.2), (12103.3, -10925.3),
    (12066.8, -10971.9), (12034.2, -11011.3), (12017.0, -11030.5), (11998.7, -11047.9),
    (11844.3, -11186.8), (11816.7, -11209.7), (11788.5, -11232.0), (11761.4, -11275.5),
    (11754.0, -11283.3), (11737.9, -11296.5), (11720.0, -11308.6), (11573.2, -11402.2),
    (11556.5, -11411.3), (11538.5, -11419.4), (11529.3, -11422.5), (11510.7, -11427.6),
    (11470.0, -11431.4),
]

SCENARIOS = {
    "full_drive": "综合路线试驾（导航+红绿灯+转向）",
    "signal_stop": "路口红绿灯 + 右转倒计时",
    "highway_cruise": "高速巡航（无红绿灯）",
    "night_drive": "夜间高速（自动暗夜+超速预警）",
    "free_roam": "无导航自由驾驶",
}


def _cumulative_distances(pts):
    cum = [0.0]
    for i in range(len(pts) - 1):
        cum.append(cum[-1] + math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]))
    return cum


def _sample_route(pts, cum, dist_m):
    """Return (x, z, heading_turns, tx, tz) at along-route distance dist_m."""
    total = cum[-1]
    d = max(0.0, min(total, dist_m))
    seg = 0
    while seg < len(cum) - 2 and cum[seg + 1] < d:
        seg += 1
    ax, az = pts[seg]
    bx, bz = pts[seg + 1]
    span = cum[seg + 1] - cum[seg]
    t = (d - cum[seg]) / span if span > 1e-6 else 0.0
    x = ax + (bx - ax) * t
    z = az + (bz - az) * t
    dx = bx - ax
    dz = bz - az
    length = math.hypot(dx, dz) or 1.0
    tx, tz = dx / length, dz / length
    # Invert SCS heading formula: fwd = (-sin(2*pi*h), -cos(2*pi*h))
    angle = math.atan2(-tx, -tz)
    heading = (angle / (2.0 * math.pi)) % 1.0
    return x, z, heading, tx, tz


def _quat_from_forward_xz(fx, fz):
    # Quaternion around Y axis such that _semaphore_forward_xz(qw, 0, qy, 0) == (fx, fz)
    angle = math.atan2(-fx, -fz)
    return math.cos(angle / 2.0), 0.0, math.sin(angle / 2.0), 0.0


def _light_phase(clock_s, offset_s=0.0):
    """Realistic European traffic light cycle: Red 11s -> Red+Amber 2s -> Green 12s -> Amber 3s."""
    cycle = 28.0
    t = (clock_s + offset_s) % cycle
    if t < 11.0:
        return 2, 11.0 - t  # red
    if t < 13.0:
        return 4, 13.0 - t  # orange_to_green
    if t < 25.0:
        return 8, 25.0 - t  # green
    return 1, 28.0 - t      # orange_to_red


def _gate_phase(clock_s, offset_s=0.0):
    """Realistic rail/toll gate cycle: Closed 7s -> Opening 2s -> Open 11s -> Closing 2s."""
    cycle = 22.0
    t = (clock_s + offset_s) % cycle
    if t < 7.0:
        return 1, 7.0 - t   # closed
    if t < 9.0:
        return 2, 9.0 - t   # opening
    if t < 20.0:
        return 3, 20.0 - t  # open
    return 0, 22.0 - t      # closing


class SimDriver:
    """Interactive built-in ETS2 driving simulator exercising real SimPlay telemetry & map pipelines."""

    def __init__(self):
        self.enabled = False
        self.scenario = "full_drive"
        self.route_data = None
        self.route_revision = 0
        self._start_at = time.monotonic()
        self._last_tick = self._start_at
        self._dist_m = 40.0
        self._speed_mps = 12.0
        self._fuel_l = 486.0
        self._odo_km = 48210.0
        self._events = []
        self._toll_fired = False
        self._city_cum = _cumulative_distances(BERLIN_CITY_ROUTE)
        self._hwy_cum = _cumulative_distances(BERLIN_HIGHWAY_ROUTE)

    def status(self) -> dict:
        return {
            "enabled": self.enabled,
            "scenario": self.scenario,
            "scenarios": [{"id": k, "label": v} for k, v in SCENARIOS.items()],
        }

    def configure(self, enabled: bool | None = None, scenario: str | None = None) -> dict:
        changed = False
        if scenario is not None:
            if scenario not in SCENARIOS:
                raise ValueError("不支持的模拟场景")
            if scenario != self.scenario:
                self.scenario = scenario
                changed = True
        if enabled is not None:
            enabled = bool(enabled)
            if enabled != self.enabled:
                self.enabled = enabled
                changed = True
        if changed:
            self._reset_state()
        return self.status()

    def _reset_state(self):
        now = time.monotonic()
        self._start_at = now
        self._last_tick = now
        self._events = []
        self._toll_fired = False
        if self.scenario == "signal_stop":
            # Positioned right before the real Berlin bend (~72m to turn, ~18m before red light!)
            self._dist_m = 418.0
            self._speed_mps = 0.0
        elif self.scenario in ("highway_cruise", "night_drive"):
            self._dist_m = 60.0
            self._speed_mps = 22.2  # 80 km/h
        else:
            self._dist_m = 40.0
            self._speed_mps = 12.5  # 45 km/h
        self._sync_route_payload()

    def _active_route_points(self):
        if self.scenario in ("highway_cruise", "night_drive"):
            return BERLIN_HIGHWAY_ROUTE, self._hwy_cum, "Berlin Ring · Autobahn", 80.0
        if self.scenario == "free_roam":
            return BERLIN_CITY_ROUTE, self._city_cum, "", 50.0
        return BERLIN_CITY_ROUTE, self._city_cum, "Berlin · Stokes", 50.0

    def _sync_route_payload(self):
        if not self.enabled or self.scenario == "free_roam":
            next_route = None
        else:
            pts, _cum, dest_label, _limit = self._active_route_points()
            next_route = {
                "game": "ets2",
                "source": "sim",
                "points": [[round(x, 1), round(z, 1)] for x, z in pts],
                "destination": {
                    "x": round(pts[-1][0], 1),
                    "z": round(pts[-1][1], 1),
                    "label": dest_label,
                },
                "node_count": len(pts),
            }
        if next_route != self.route_data:
            self.route_data = next_route
            self.route_revision += 1

    def _build_semaphore_buffer(self, pts, cum, elapsed):
        buf = bytearray(SEMAPHORE_SIZE)
        if self.scenario in ("highway_cruise", "night_drive"):
            # Place a decoy signal on an overpass (y+12m) and off-route side road to verify zero false alarms!
            sx, sz, _h, tx, tz = _sample_route(pts, cum, min(cum[-1] - 50.0, self._dist_m + 60.0))
            qw, qx, qy, qz = _quat_from_forward_xz(tx, tz)
            SEMAPHORE_STRUCT.pack_into(buf, 0, sx, 22.0, sz, 0, 0, qw, qx, qy, qz, 1, 9.0, 2, 901)
            return bytes(buf)

        # Real route signals along Berlin city route
        entries = []
        # Signal 1 at s=435m (17m ahead of signal_stop starting point, right before the real bend!)
        s1_state, s1_rem = _light_phase(elapsed, offset_s=1.0)
        x1, z1, _, tx1, tz1 = _sample_route(pts, cum, 435.0)
        entries.append((x1, 10.0, z1, tx1, tz1, 1, s1_rem, s1_state, 101))

        # Signal 2 at s=760m (further down the route)
        s2_state, s2_rem = _light_phase(elapsed, offset_s=15.0)
        x2, z2, _, tx2, tz2 = _sample_route(pts, cum, 760.0)
        entries.append((x2, 10.0, z2, tx2, tz2, 1, s2_rem, s2_state, 102))

        # Gate at s=1040m (approaching destination depot)
        g_state, g_rem = _gate_phase(elapsed, offset_s=0.0)
        xg, zg, _, txg, tzg = _sample_route(pts, cum, 1040.0)
        entries.append((xg, 10.0, zg, txg, tzg, 2, g_rem, g_state, 103))

        # Decoy off-route side-street light 24m laterally offset from Signal 1 (must NOT trigger countdown!)
        rx1, rz1 = -tz1, tx1
        entries.append((x1 + rx1 * 24.0, 10.0, z1 + rz1 * 24.0, tx1, tz1, 1, 6.0, 2, 199))

        for idx, (sx, sy, sz, fx, fz, kind_id, rem, st, sid) in enumerate(entries):
            qw, qx, qy, qz = _quat_from_forward_xz(fx, fz)
            SEMAPHORE_STRUCT.pack_into(buf, idx * SEMAPHORE_STRUCT.size, sx, sy, sz, 0, 0, qw, qx, qy, qz, kind_id, rem, st, sid)
        return bytes(buf)

    def read(self) -> dict:
        now = time.monotonic()
        dt = max(0.0, min(0.25, now - self._last_tick))
        self._last_tick = now
        elapsed = now - self._start_at

        pts, cum, dest_label, limit_kmh = self._active_route_points()
        total_m = cum[-1]
        self._sync_route_payload()

        # Advance truck motion realistically depending on scenario
        if self.scenario == "signal_stop":
            self._dist_m = 418.0
            self._speed_mps = 0.0
        else:
            if self.scenario == "night_drive":
                # Gently pulse between 78 and 89 km/h so speeding alert & cruise behavior can be previewed live.
                wave = 83.5 + 5.5 * math.sin(elapsed * 0.45)
                target_mps = wave / 3.6
            else:
                target_mps = (limit_kmh / 3.6) * (0.97 if self.scenario == "highway_cruise" else 0.92)
            # In full_drive, smoothly brake for red light at 435m or closed gate at 1040m!
            if self.scenario == "full_drive":
                s1_state, _ = _light_phase(elapsed, offset_s=1.0)
                if 360.0 <= self._dist_m <= 423.0 and s1_state in (1, 2, 4):
                    gap = max(0.0, 421.0 - self._dist_m)
                    target_mps = min(target_mps, math.sqrt(max(0.0, 2.0 * 1.8 * gap)))
                g_state, _ = _gate_phase(elapsed, offset_s=0.0)
                if 970.0 <= self._dist_m <= 1028.0 and g_state in (0, 1, 2):
                    gap = max(0.0, 1026.0 - self._dist_m)
                    target_mps = min(target_mps, math.sqrt(max(0.0, 2.0 * 1.8 * gap)))

            if self._speed_mps < target_mps:
                self._speed_mps = min(target_mps, self._speed_mps + 3.2 * dt)
            else:
                self._speed_mps = max(target_mps, self._speed_mps - 4.5 * dt)

            self._dist_m += self._speed_mps * dt
            self._odo_km += (self._speed_mps * dt) / 1000.0
            self._fuel_l = max(120.0, self._fuel_l - (self._speed_mps * dt) * 0.0004)

            if self._dist_m >= total_m - 12.0:
                self._dist_m = 25.0
                self._toll_fired = False

            if self.scenario == "full_drive" and not self._toll_fired and self._dist_m > 650.0:
                self._toll_fired = True
                self._events = [{"id": uuid4().hex, "kind": "tollgate", "amount": "-35"}]
            elif self._dist_m < 100.0:
                self._events = []

        x, z, heading, _tx, _tz = _sample_route(pts, cum, self._dist_m)
        position = {"x": round(x, 2), "y": 10.0, "z": round(z, 2), "heading": round(heading, 5)}

        has_nav = self.scenario != "free_roam"
        rem_m = max(0.0, total_m - self._dist_m)
        # Scale remaining nav readout like ETS2 1:19 scale for realistic dashboard ETA
        nav_km = round(max(0.1, rem_m * 19.0 / 1000.0), 1) if has_nav else None
        nav_seconds = round(max(15.0, (rem_m * 19.0) / max(10.0, limit_kmh / 3.6))) if has_nav else None

        route_coords = pts if has_nav else None
        raw_sem = self._build_semaphore_buffer(pts, cum, elapsed)
        semaphores, ahead = decode_semaphores(raw_sem, position, route_coords=route_coords)
        nav_turn = compute_next_turn(route_coords, position, nav_km, dest_label=dest_label) if has_nav else None

        speed_kmh = round(self._speed_mps * 3.6, 1)
        gear = 0 if speed_kmh < 1.0 else min(12, max(1, int(speed_kmh // 7) + 1))
        rpm = round(620 + (speed_kmh % 12) * 58 + min(850, speed_kmh * 8.5)) if speed_kmh >= 1.0 else 600
        cruise_on = self.scenario == "highway_cruise" and speed_kmh > 60.0
        is_night = self.scenario == "night_drive"
        # Base game time: Wed 14:20 daytime vs Wed 22:15 nighttime, advancing gently (~1 in-game min per 3s)
        base_game_min = (2 * 1440 + 22 * 60 + 15) if is_night else (2 * 1440 + 14 * 60 + 20)
        game_time_minutes = base_game_min + int(elapsed // 3)
        flash_on = int(elapsed * 2.2) % 2 == 0
        approaching_right = bool(nav_turn and nav_turn.get("maneuver") in ("right", "slight_right") and (nav_turn.get("dist_m") or 999) <= 130)
        approaching_left = bool(nav_turn and nav_turn.get("maneuver") in ("left", "slight_left") and (nav_turn.get("dist_m") or 999) <= 130)
        indicators = {
            "blinker_left": approaching_left and flash_on,
            "blinker_right": approaching_right and flash_on,
            "blinker_left_active": approaching_left,
            "blinker_right_active": approaching_right,
            "hazard": False,
            "parking_lights": is_night,
            "beam_low": is_night,
            "beam_high": is_night and (int(elapsed // 10) % 2 == 1),
            "beacon": False,
            "park_brake": self.scenario == "signal_stop",
            "motor_brake": False,
            "retarder": 1 if (self.scenario == "highway_cruise" and int(elapsed // 12) % 3 == 1) else 0,
            "air_warning": False,
            "fuel_warning": False,
            "wipers": False,
        }

        job = {
            "cargo": "精密机械（模拟测试）",
            "origin": "Berlin",
            "destination": dest_label,
            "company": "",
            "mass_kg": 18500,
            "damage_pct": 0.0,
            "reward": "14200",
            "remaining_km": nav_km,
            "remaining_seconds": nav_seconds,
        } if has_nav else None

        return {
            "status": "connected",
            "game": "ets2",
            "simulated": True,
            "game_time_minutes": game_time_minutes,
            "speed_kmh": speed_kmh,
            "rpm": rpm,
            "position": position,
            "cruise_active": cruise_on,
            "cruise_kmh": limit_kmh if cruise_on else None,
            "limit_kmh": limit_kmh,
            "gear": gear,
            "indicators": indicators,
            "fuel_l": round(self._fuel_l, 1),
            "fuel_capacity_l": 600.0,
            "fuel_range_km": round(self._fuel_l * 2.4, 1),
            "wear_pct": 1.4,
            "trailer_wear_pct": 0.8,
            "rest_minutes": 412,
            "odometer_km": round(self._odo_km, 1),
            "nav_km": nav_km,
            "nav_seconds": nav_seconds,
            "fatigue_enabled": True,
            "events": list(self._events),
            "signal_source": "ets2la",
            "signal_ahead": ahead,
            "semaphores": semaphores,
            "nav_turn": nav_turn,
            "route_revision": self.route_revision,
            "job": job,
        }
