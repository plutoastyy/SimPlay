"""Extract and cache ETS2/ATS map node UID -> (x, z) coordinates from local .scs archives.

Supports SCS HashFS v1, HashFS v2 (ETS2/ATS 1.50+), and ZIP-based map mod archives
using only the Python standard library (pure-Python CityHash64 v1.0.2 + zlib + zipfile).
"""
import hashlib
import logging
import mmap
import os
import struct
import threading
import time
import zipfile
import zlib
from pathlib import Path

from local_service import local_app_data
from scs_telemetry import GAME_FOLDERS, documents_folder

log = logging.getLogger(__name__)

CACHE_MAGIC = b"SPND"
CACHE_VERSION = 1
CACHE_HEADER = struct.Struct("<4sI32sI20s")  # 64 bytes
NODE_RECORD = struct.Struct("<Qff")  # 16 bytes: uid, x, z

MAP_SUBDIRS = {
    "ets2": "map/europe",
    "ats": "map/usa",
}

# Pure-Python Google CityHash64 v1.0.2 (MIT), matching SCS HashFS v1 & v2.
_MASK64 = 0xFFFFFFFFFFFFFFFF
_K0 = 0xC3A5C85C97CB3127
_K1 = 0xB492B66FBE98F273
_K2 = 0x9AE16A3B2F90404F
_K3 = 0xC949D7C7509E6557
_KMUL = 0x9DDFEA08EB382D69

_NODE_STRIDE = 56
_NODE_HEAD = struct.Struct("<Q3i4f")
_NODE_POS = struct.Struct("<Q3i")


def _rot(val: int, shift: int) -> int:
    if shift == 0:
        return val & _MASK64
    return ((val >> shift) | ((val << (64 - shift)) & _MASK64)) & _MASK64


def _shift_mix(val: int) -> int:
    return (val ^ (val >> 47)) & _MASK64


def _hash_len_16(u: int, v: int) -> int:
    a = ((u ^ v) * _KMUL) & _MASK64
    a ^= a >> 47
    b = ((v ^ a) * _KMUL) & _MASK64
    b ^= b >> 47
    return (b * _KMUL) & _MASK64


def _weak_hash_32(buf: bytes, off: int, a: int, b_seed: int) -> tuple[int, int]:
    w, x, y, z = struct.unpack_from("<4Q", buf, off)
    a = (a + w) & _MASK64
    b_seed = _rot((b_seed + a + z) & _MASK64, 21)
    c = a
    a = (a + x + y) & _MASK64
    b_seed = (b_seed + _rot(a, 44)) & _MASK64
    return (a + z) & _MASK64, (b_seed + c) & _MASK64


def cityhash64(data: bytes | str) -> int:
    """Compute CityHash64 (v1.0.2) used by SCS HashFS v1 and v2."""
    if isinstance(data, str):
        data = data.encode("utf-8")
    n = len(data)
    if n <= 16:
        if n > 8:
            a = struct.unpack_from("<Q", data, 0)[0]
            b = struct.unpack_from("<Q", data, n - 8)[0]
            return _hash_len_16(a, _rot((b + n) & _MASK64, n)) ^ b
        if n >= 4:
            a = struct.unpack_from("<I", data, 0)[0]
            return _hash_len_16((n + (a << 3)) & _MASK64, struct.unpack_from("<I", data, n - 4)[0])
        if n > 0:
            a = data[0]
            b = data[n >> 1]
            c = data[n - 1]
            y = a + (b << 8)
            z = n + (c << 2)
            return (_shift_mix(((y * _K2) ^ (z * _K3)) & _MASK64) * _K2) & _MASK64
        return _K2
    if n <= 32:
        a = (struct.unpack_from("<Q", data, 0)[0] * _K1) & _MASK64
        b = struct.unpack_from("<Q", data, 8)[0]
        c = (struct.unpack_from("<Q", data, n - 8)[0] * _K2) & _MASK64
        d = (struct.unpack_from("<Q", data, n - 16)[0] * _K0) & _MASK64
        return _hash_len_16(
            (_rot((a - b) & _MASK64, 43) + _rot(c, 30) + d) & _MASK64,
            (a + _rot(b ^ _K3, 20) - c + n) & _MASK64,
        )
    if n <= 64:
        z = struct.unpack_from("<Q", data, 24)[0]
        a = (struct.unpack_from("<Q", data, 0)[0] + ((n + struct.unpack_from("<Q", data, n - 16)[0]) & _MASK64) * _K0) & _MASK64
        b = _rot((a + z) & _MASK64, 52)
        c = _rot(a, 37)
        a = (a + struct.unpack_from("<Q", data, 8)[0]) & _MASK64
        c = (c + _rot(a, 7)) & _MASK64
        a = (a + struct.unpack_from("<Q", data, 16)[0]) & _MASK64
        vf = (a + z) & _MASK64
        vs = (b + _rot(a, 31) + c) & _MASK64
        a = (struct.unpack_from("<Q", data, 16)[0] + struct.unpack_from("<Q", data, n - 32)[0]) & _MASK64
        z = struct.unpack_from("<Q", data, n - 8)[0]
        b = _rot((a + z) & _MASK64, 52)
        c = _rot(a, 37)
        a = (a + struct.unpack_from("<Q", data, n - 24)[0]) & _MASK64
        c = (c + _rot(a, 7)) & _MASK64
        a = (a + struct.unpack_from("<Q", data, n - 16)[0]) & _MASK64
        wf = (a + z) & _MASK64
        ws = (b + _rot(a, 31) + c) & _MASK64
        r = _shift_mix((((vf + ws) & _MASK64) * _K2 + ((wf + vs) & _MASK64) * _K0) & _MASK64)
        return (_shift_mix(((r * _K0) + vs) & _MASK64) * _K2) & _MASK64

    x = struct.unpack_from("<Q", data, n - 40)[0]
    y = (struct.unpack_from("<Q", data, n - 16)[0] + struct.unpack_from("<Q", data, n - 56)[0]) & _MASK64
    z = _hash_len_16((struct.unpack_from("<Q", data, n - 48)[0] + n) & _MASK64, struct.unpack_from("<Q", data, n - 24)[0])
    v = _weak_hash_32(data, n - 64, n, z)
    w = _weak_hash_32(data, n - 32, (y + _K1) & _MASK64, x)
    x = ((x * _K1) + struct.unpack_from("<Q", data, 0)[0]) & _MASK64

    rem = (n - 1) & ~63
    off = 0
    while rem != 0:
        x = (_rot((x + y + v[0] + struct.unpack_from("<Q", data, off + 8)[0]) & _MASK64, 37) * _K1) & _MASK64
        y = (_rot((y + v[1] + struct.unpack_from("<Q", data, off + 48)[0]) & _MASK64, 42) * _K1) & _MASK64
        x ^= w[1]
        y = (y + v[0] + struct.unpack_from("<Q", data, off + 40)[0]) & _MASK64
        z = (_rot((z + w[0]) & _MASK64, 33) * _K1) & _MASK64
        v = _weak_hash_32(data, off, (v[1] * _K1) & _MASK64, (x + w[0]) & _MASK64)
        w = _weak_hash_32(data, off + 32, (z + w[1]) & _MASK64, (y + struct.unpack_from("<Q", data, off + 16)[0]) & _MASK64)
        z, x = x, z
        off += 64
        rem -= 64

    return _hash_len_16(
        (_hash_len_16(v[0], w[0]) + (_shift_mix(y) * _K1) + z) & _MASK64,
        (_hash_len_16(v[1], w[1]) + x) & _MASK64,
    )


def _iter_base_sectors_hashfs(path: Path, map_dir: str):
    """Yield raw .base sector payloads under map_dir from a HashFS v1 or v2 .scs file."""
    try:
        with path.open("rb") as f:
            hdr6 = f.read(6)
            if len(hdr6) < 6 or hdr6[:4] != b"SCS#":
                return
            version, = struct.unpack_from("<H", hdr6, 4)
            f.seek(0)
            if version == 1:
                hdr = f.read(20)
                if len(hdr) < 20:
                    return
                _, _, salt, method, count, start = struct.unpack("<4sHH4sII", hdr)
                if salt != 0 or method != b"CITY":
                    return
                f.seek(start)
                table = f.read(count * 32)
                if len(table) < count * 32:
                    return
                entries = {}
                for i in range(count):
                    h, off, flags, _crc, _size, zsize = struct.unpack_from("<QQIIII", table, i * 32)
                    entries[h] = (off, zsize, bool(flags & 2), bool(flags & 1))
                dir_entry = entries.get(cityhash64(map_dir))
                if not dir_entry or not dir_entry[3]:
                    return
                f.seek(dir_entry[0])
                raw_dir = f.read(dir_entry[1])
                if dir_entry[2]:
                    raw_dir = zlib.decompress(raw_dir)
                names = [
                    line for line in raw_dir.decode("utf-8", errors="ignore").splitlines()
                    if not line.startswith("*") and line.endswith(".base")
                ]
                for name in names:
                    entry = entries.get(cityhash64(f"{map_dir}/{name}"))
                    if not entry:
                        continue
                    f.seek(entry[0])
                    payload = f.read(entry[1])
                    if entry[2]:
                        payload = zlib.decompress(payload)
                    yield payload
            elif version == 2:
                hdr = f.read(0x34)
                if len(hdr) < 0x34:
                    return
                _, _, salt, method, entry_count, size1, _words2, size2, start1, start2, _ = struct.unpack(
                    "<4sHH4sIIIIQQQ", hdr
                )
                if salt != 0 or method != b"CITY":
                    return
                f.seek(start1)
                index1 = zlib.decompress(f.read(size1))
                f.seek(start2)
                index2 = zlib.decompress(f.read(size2))
                entries = {}
                for j in range(entry_count):
                    h, idx_off, parts, flags1 = struct.unpack_from("<QIHH", index1, j * 16)
                    data_hdr_off = None
                    for k in range(parts):
                        poff_lo, poff_hi, kind = struct.unpack_from("<HBB", index2, (idx_off + k) * 4)
                        if kind & 0x80:
                            data_hdr_off = (poff_lo | (poff_hi << 16)) * 4
                    if data_hdr_off is None:
                        continue
                    z_lo, z_hi, flags2, _u_lo, _u_hi, _flags3, _unk, data_off = struct.unpack_from(
                        "<HBBHBBII", index2, data_hdr_off
                    )
                    zsize = z_lo | (z_hi << 16)
                    entries[h] = (data_off * 16, zsize, flags2 & 0xF0, bool(flags1 & 1))

                dir_entry = entries.get(cityhash64(map_dir))
                if not dir_entry or not dir_entry[3]:
                    return
                f.seek(dir_entry[0])
                raw_dir = f.read(dir_entry[1])
                if dir_entry[2] == 0x10:
                    raw_dir = zlib.decompress(raw_dir)
                if len(raw_dir) < 4:
                    return
                cnt, = struct.unpack_from("<I", raw_dir, 0)
                if len(raw_dir) < 4 + cnt:
                    return
                sizes = raw_dir[4:4 + cnt]
                pos = 4 + cnt
                names = []
                for sz in sizes:
                    item = raw_dir[pos:pos + sz].decode("utf-8", errors="ignore")
                    pos += sz
                    if not item.startswith("/") and item.endswith(".base"):
                        names.append(item)
                for name in names:
                    entry = entries.get(cityhash64(f"{map_dir}/{name}"))
                    if not entry:
                        continue
                    f.seek(entry[0])
                    payload = f.read(entry[1])
                    if entry[2] == 0x10:
                        payload = zlib.decompress(payload)
                    yield payload
    except (OSError, zlib.error, struct.error):
        return


def _iter_base_sectors_zip(path: Path, map_dir: str):
    """Yield raw .base sector payloads under map_dir from ZIP-formatted mod .scs/.zip files."""
    prefix = map_dir.rstrip("/") + "/"
    try:
        with zipfile.ZipFile(path, "r") as zf:
            for info in zf.infolist():
                name = info.filename.replace("\\", "/")
                if name.startswith(prefix) and name.endswith(".base") and "/" not in name[len(prefix):]:
                    try:
                        yield zf.read(info)
                    except (OSError, zipfile.BadZipFile, RuntimeError):
                        continue
    except (OSError, zipfile.BadZipFile):
        return


def _iter_base_sectors(path: Path, map_dir: str):
    try:
        with path.open("rb") as f:
            sig = f.read(4)
    except OSError:
        return
    if sig == b"SCS#":
        yield from _iter_base_sectors_hashfs(path, map_dir)
    elif sig[:2] == b"PK":
        yield from _iter_base_sectors_zip(path, map_dir)


def _is_valid_node(raw: bytes, off: int) -> bool:
    if off < 24 or off + _NODE_STRIDE > len(raw):
        return False
    uid, xi, yi, zi, rx, ry, rz, rw = _NODE_HEAD.unpack_from(raw, off)
    if uid == 0:
        return False
    x = xi / 256.0
    y = yi / 256.0
    z = zi / 256.0
    if not (-500000.0 <= x <= 500000.0 and -10000.0 <= y <= 10000.0 and -500000.0 <= z <= 500000.0):
        return False
    q2 = rx * rx + ry * ry + rz * rz + rw * rw
    return 0.95 <= q2 <= 1.05


def extract_sector_nodes(raw: bytes) -> list[tuple[int, float, float]]:
    """Extract all (uid, x, z) nodes from an SCS binary .base sector file."""
    n = len(raw)
    if n < 28:
        return []
    if n == 28 and struct.unpack_from("<II", raw, 20) == (0, 0):
        return []

    max_c = (n - 24) // 8
    for c in range(max_c + 1):
        end = n - 4 - 8 * c
        if end < 24:
            break
        if struct.unpack_from("<I", raw, end)[0] != c:
            continue
        if not _is_valid_node(raw, end - _NODE_STRIDE):
            if end >= 24 and struct.unpack_from("<I", raw, end - 4)[0] == 0:
                return []
            continue
        pos = end - _NODE_STRIDE
        count = 1
        best_match = None
        while pos >= 24:
            cand_nc, = struct.unpack_from("<I", raw, pos - 4)
            if cand_nc == count:
                best_match = (pos, count)
            if not _is_valid_node(raw, pos - _NODE_STRIDE):
                break
            pos -= _NODE_STRIDE
            count += 1
        if best_match is not None:
            start_pos, node_count = best_match
            nodes = []
            for k in range(node_count):
                uid, xi, _yi, zi = _NODE_POS.unpack_from(raw, start_pos + k * _NODE_STRIDE)
                nodes.append((uid, xi / 256.0, zi / 256.0))
            return nodes
    return []


def _source_archives(game: str, game_dir: Path) -> list[Path]:
    archives: list[Path] = []
    base_map = game_dir / "base_map.scs"
    if base_map.is_file():
        archives.append(base_map)
    for dlc in sorted(game_dir.glob("dlc_*.scs")):
        if dlc.is_file():
            archives.append(dlc)
    # Also scan user mod folder for map mods (ProMods, etc.) — non-map mods are skipped in <1ms.
    try:
        mod_dir = documents_folder() / GAME_FOLDERS[game] / "mod"
        if mod_dir.is_dir():
            for mod in sorted(mod_dir.iterdir()):
                if mod.is_file() and mod.suffix.casefold() in {".scs", ".zip"}:
                    archives.append(mod)
    except OSError:
        pass
    return archives


def _archive_fingerprint(archives: list[Path]) -> bytes:
    h = hashlib.sha256()
    for path in archives:
        try:
            st = path.stat()
            h.update(f"{path.name}|{st.st_size}|{st.st_mtime_ns}\n".encode("utf-8"))
        except OSError:
            continue
    return h.digest()


def cache_path_for(game: str) -> Path:
    return local_app_data() / "SimPlay" / "maps" / f"{game}-nodes.bin"


def is_cache_fresh(game: str, game_dir: Path, dest: Path | None = None) -> bool:
    """Return True if dest already exists and matches the current .scs archive fingerprint."""
    dest = dest or cache_path_for(game)
    if not dest.is_file():
        return False
    archives = _source_archives(game, game_dir)
    if not archives:
        return False
    fp = _archive_fingerprint(archives)
    try:
        with dest.open("rb") as f:
            hdr = f.read(CACHE_HEADER.size)
        if len(hdr) != CACHE_HEADER.size:
            return False
        magic, ver, cached_fp, count, _ = CACHE_HEADER.unpack(hdr)
        expected_size = CACHE_HEADER.size + count * NODE_RECORD.size
        return magic == CACHE_MAGIC and ver == CACHE_VERSION and cached_fp == fp and dest.stat().st_size == expected_size
    except OSError:
        return False


def build_node_cache(game: str, game_dir: Path, dest: Path | None = None) -> tuple[Path, int]:
    """Build or validate sorted binary node lookup cache for game ('ets2' or 'ats')."""
    map_dir = MAP_SUBDIRS.get(game)
    if not map_dir:
        raise ValueError(f"Unsupported game: {game}")
    dest = dest or cache_path_for(game)
    archives = _source_archives(game, game_dir)
    if not archives:
        raise FileNotFoundError(f"No .scs map archives found in {game_dir}")
    fp = _archive_fingerprint(archives)

    if dest.is_file():
        try:
            with dest.open("rb") as f:
                hdr = f.read(CACHE_HEADER.size)
            if len(hdr) == CACHE_HEADER.size:
                magic, ver, cached_fp, count, _ = CACHE_HEADER.unpack(hdr)
                expected_size = CACHE_HEADER.size + count * NODE_RECORD.size
                if magic == CACHE_MAGIC and ver == CACHE_VERSION and cached_fp == fp and dest.stat().st_size == expected_size:
                    return dest, count
        except OSError:
            pass

    t0 = time.perf_counter()
    nodes_map: dict[int, tuple[float, float]] = {}
    for archive in archives:
        for raw_sector in _iter_base_sectors(archive, map_dir):
            for uid, x, z in extract_sector_nodes(raw_sector):
                nodes_map[uid] = (x, z)

    sorted_items = sorted(nodes_map.items())
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f".{dest.name}.tmp")
    try:
        with tmp.open("wb") as out:
            out.write(CACHE_HEADER.pack(CACHE_MAGIC, CACHE_VERSION, fp, len(sorted_items), b""))
            buf = bytearray(min(len(sorted_items), 8192) * NODE_RECORD.size)
            pos = 0
            for uid, (x, z) in sorted_items:
                NODE_RECORD.pack_into(buf, pos, uid, x, z)
                pos += NODE_RECORD.size
                if pos == len(buf):
                    out.write(buf)
                    pos = 0
            if pos:
                out.write(memoryview(buf)[:pos])
        os.replace(tmp, dest)
    finally:
        tmp.unlink(missing_ok=True)

    log.info("Built %s map node index: %d nodes in %.2fs", game, len(sorted_items), time.perf_counter() - t0)
    return dest, len(sorted_items)


class NodeLookup:
    """Zero-RAM memory-mapped binary search over a sorted SPND node cache file."""

    def __init__(self, path: Path):
        self.path = path
        self._fp = path.open("rb")
        self._mm = mmap.mmap(self._fp.fileno(), 0, access=mmap.ACCESS_READ)
        hdr = self._mm[:CACHE_HEADER.size]
        magic, ver, _fingerprint, count, _ = CACHE_HEADER.unpack(hdr)
        if magic != CACHE_MAGIC or ver != CACHE_VERSION:
            self.close()
            raise ValueError("Invalid SPND node cache")
        expected = CACHE_HEADER.size + count * NODE_RECORD.size
        if len(self._mm) < expected:
            self.close()
            raise ValueError("Truncated SPND node cache")
        self.count = count

    def get(self, uid: int) -> tuple[float, float] | None:
        if uid <= 0 or self.count <= 0:
            return None
        lo = 0
        hi = self.count - 1
        mm = self._mm
        base = CACHE_HEADER.size
        stride = NODE_RECORD.size
        while lo <= hi:
            mid = (lo + hi) >> 1
            off = base + mid * stride
            mid_uid, = struct.unpack_from("<Q", mm, off)
            if mid_uid == uid:
                _, x, z = NODE_RECORD.unpack_from(mm, off)
                return x, z
            if mid_uid < uid:
                lo = mid + 1
            else:
                hi = mid - 1
        return None

    def close(self) -> None:
        try:
            self._mm.close()
        except Exception:
            pass
        try:
            self._fp.close()
        except Exception:
            pass


class MapNodeStore:
    """Lazy background builder and thread-safe mmap lookup manager for ETS2 & ATS."""

    def __init__(self):
        self._lock = threading.Lock()
        self._lookups: dict[str, NodeLookup] = {}
        self._building: set[str] = set()
        self._checked: set[str] = set()
        self._failed_at: dict[str, float] = {}

    def get_lookup(self, game: str) -> NodeLookup | None:
        if game not in MAP_SUBDIRS:
            return None
        with self._lock:
            existing = self._lookups.get(game)
            if existing is not None:
                return existing
            # Fast path: mount already-cached file immediately if present while background refresh verifies fingerprint.
            cache = cache_path_for(game)
            if cache.is_file():
                try:
                    existing = NodeLookup(cache)
                    self._lookups[game] = existing
                except Exception:
                    existing = None
            should_start = (
                game not in self._building
                and game not in self._checked
                and (time.monotonic() - self._failed_at.get(game, -999.0)) > 60.0
            )
            if should_start:
                self._building.add(game)
                threading.Thread(target=self._refresh_worker, args=(game,), daemon=True).start()
            return existing

    def trigger_refresh(self, game: str, game_dir: Path | None = None) -> None:
        if game not in MAP_SUBDIRS:
            return
        with self._lock:
            if game in self._building:
                return
            self._checked.discard(game)
            self._building.add(game)
        threading.Thread(target=self._refresh_worker, args=(game, game_dir), daemon=True).start()

    def _refresh_worker(self, game: str, game_dir: Path | None = None) -> None:
        try:
            if game_dir is None:
                from setup_manager import discover_games
                discovered = discover_games()
                info = discovered.get(game)
                if not info or not info.get("found") or not info.get("path"):
                    with self._lock:
                        self._failed_at[game] = time.monotonic()
                    return
                game_dir = Path(info["path"])
            cache_file = cache_path_for(game)
            if not is_cache_fresh(game, game_dir, cache_file):
                # Release existing mmap handle before replacing the cache file on Windows.
                with self._lock:
                    old = self._lookups.pop(game, None)
                if old is not None:
                    old.close()
                cache_file, count = build_node_cache(game, game_dir, cache_file)
                if count <= 0:
                    return
            new_lookup = NodeLookup(cache_file)
            with self._lock:
                old = self._lookups.get(game)
                self._lookups[game] = new_lookup
                self._checked.add(game)
            if old is not None:
                old.close()
        except Exception as exc:
            log.warning("Failed building %s map node index: %s", game, exc)
            with self._lock:
                self._failed_at[game] = time.monotonic()
        finally:
            with self._lock:
                self._building.discard(game)

    def close(self) -> None:
        with self._lock:
            for lookup in self._lookups.values():
                lookup.close()
            self._lookups.clear()
