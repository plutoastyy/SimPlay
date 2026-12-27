"""HTTP and WebSocket service shared by the desktop window and LAN devices."""
import asyncio
import hashlib
import json
import os
import plistlib
import sys
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Literal
from uuid import NAMESPACE_URL, uuid5

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from smtc_service import SMTCController
from scs_map_nodes import MapNodeStore
from scs_telemetry import SCSTelemetry
from sim_driver import SimDriver
from local_service import HTTPS_PORT, LocalService, is_lan_address, local_app_data
from setup_manager import SetupManager

VERSION = "0.3.6.1"
PORT = 8765
STATIC = Path(__file__).resolve().parent / "static"
MAPS = local_app_data() / "SimPlay" / "maps"
MAP_DIRECTORIES = [MAPS, STATIC / "maps"]
if getattr(sys, "frozen", False):
    exe_dir = Path(sys.executable).resolve().parent
    MAP_DIRECTORIES.extend([
        exe_dir / "_internal" / "static" / "maps",
        exe_dir / "static" / "maps",
        exe_dir.parent / "static" / "maps",
    ])
node_store = MapNodeStore()
scs = SCSTelemetry(node_store=node_store)
sim = SimDriver()
setup = SetupManager(MAP_DIRECTORIES, MAPS)
clients = set()
latest = {"type": "state", "media": {"status": "starting"}, "media_revision": 0,
          "route": None, "route_revision": 0, "telemetry": {"status": "disconnected"}}
_route_source_key = ("scs", 0)
media_lock = asyncio.Lock()
refresh_tasks = set()


def on_cover_ready(track_key, cover_key):
    global latest
    media = latest.get("media")
    if not isinstance(media, dict) or media.get("track_key") != track_key:
        return
    cover_url = f"/api/cover/{cover_key}"
    if media.get("cover") == cover_url:
        return
    updated_media = dict(media, cover=cover_url)
    latest = dict(latest, media=updated_media, media_revision=latest["media_revision"] + 1)
    publish(latest)


smtc = SMTCController(on_cover_ready=on_cover_ready)


def is_desktop(connection):
    return bool(
        connection.client and connection.client.host == "127.0.0.1"
        and connection.url.hostname in {"127.0.0.1", "localhost"}
    )


def is_local(connection):
    return is_desktop(connection) or bool(
        connection.client and is_lan_address(connection.url.hostname)
        and (connection.client.host == "127.0.0.1" or is_lan_address(connection.client.host))
    )


def same_origin(connection):
    scheme = "https" if connection.url.scheme in {"https", "wss"} else "http"
    return connection.headers.get("origin") == f"{scheme}://{connection.url.netloc}"


def publish(payload):
    for queue in clients:
        if queue.full():
            queue.get_nowait()
        queue.put_nowait(payload)


async def refresh_media(force=False):
    global latest
    media = await smtc.get_state()
    if not force and media == latest["media"]:
        return
    latest = dict(latest, media=media, media_revision=latest["media_revision"] + 1)
    publish(latest)


def schedule_media_refresh(delay=0.0):
    async def _run():
        if delay > 0:
            await asyncio.sleep(delay)
        if clients:
            async with media_lock:
                await refresh_media()

    task = asyncio.create_task(_run())
    refresh_tasks.add(task)
    task.add_done_callback(refresh_tasks.discard)


async def poll_media():
    while True:
        if clients:
            async with media_lock:
                await refresh_media()
        await asyncio.sleep(0.65)


def _read_active_telemetry():
    if sim.enabled:
        return sim.read(), ("sim", sim.route_revision), sim.route_data
    return scs.read(), ("scs", scs.route_revision), scs.route_data


def _publish_telemetry_sample(telemetry, route_key, route_data):
    global latest, _route_source_key
    route_changed = route_key != _route_source_key
    if telemetry != latest["telemetry"] or route_changed:
        next_route_rev = latest["route_revision"] + 1 if route_changed else latest["route_revision"]
        _route_source_key = route_key
        latest = dict(
            latest,
            telemetry=telemetry,
            route=route_data if route_changed else latest["route"],
            route_revision=next_route_rev,
        )
        publish(latest)


async def poll_telemetry():
    while True:
        if clients:
            telemetry, route_key, route_data = await asyncio.to_thread(_read_active_telemetry)
            _publish_telemetry_sample(telemetry, route_key, route_data)
            await asyncio.sleep(0.05 if telemetry.get("status") == "connected" else 0.25)
        else:
            await asyncio.sleep(0.5)


@asynccontextmanager
async def lifespan(_app):
    polls = [asyncio.create_task(poll_media()), asyncio.create_task(poll_telemetry())]
    try:
        yield
    finally:
        for task in (*polls, *refresh_tasks):
            task.cancel()
        await asyncio.gather(*polls, *refresh_tasks, return_exceptions=True)
        node_store.close()
        await smtc.close()


app = FastAPI(title="SimPlay", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def check_network(request, call_next):
    if not is_local(request):
        return Response(status_code=403)
    if request.url.path.startswith("/plugins/"):
        return Response(status_code=404)
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/api/cover/"):
        pass
    elif path.startswith(("/maps/", "/vendor/", "/brand/", "/instruments/")):
        response.headers.setdefault("Cache-Control", "private, max-age=3600")
    elif path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    else:
        response.headers["Cache-Control"] = "no-cache"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/")
async def index():
    return FileResponse(STATIC / "index.html")


@app.get("/setup")
async def mobile_setup():
    return FileResponse(STATIC / "mobile-setup.html")


@app.api_route("/maps/{map_name}.pmtiles", methods=["GET", "HEAD"])
def offline_map(map_name: Literal["world", "ets2", "ats"]):
    for directory in MAP_DIRECTORIES:
        archive = directory / f"{map_name}.pmtiles"
        if archive.is_file():
            return FileResponse(archive, media_type="application/octet-stream")
    raise HTTPException(status_code=404)


@app.get("/api/info")
async def info(request: Request):
    host = getattr(app.state, "lan_host", "") if is_desktop(request) else request.url.hostname
    http_port = getattr(app.state, "http_port", None)
    https_port = getattr(app.state, "https_port", None)
    host = host if is_lan_address(host) else ""
    http_origin = f"http://{host}:{http_port}" if host and http_port else ""
    certificate = getattr(app.state, "public_certificate", None)
    return {
        "version": VERSION,
        "lan_url": f"https://{host}:{https_port}" if host and https_port else "",
        "setup_url": f"{http_origin}/setup" if http_origin else "",
        "certificate_url": f"{http_origin}/api/certificate" if http_origin and certificate else "",
        "certificate_sha256": hashlib.sha256(certificate).hexdigest().upper() if certificate else "",
        "maps_available": [
            name for name in ("world", "ets2", "ats")
            if any((directory / f"{name}.pmtiles").is_file() for directory in MAP_DIRECTORIES)
        ],
    }


@app.get("/api/setup/status")
async def setup_status(request: Request):
    if not is_desktop(request):
        return {"desktop": False, "missing_count": 0}
    status = await asyncio.to_thread(setup.get_status)
    return {"desktop": True, **status}


@app.get("/api/setup/progress")
async def setup_progress(request: Request):
    if not is_desktop(request):
        return {"desktop": False, "task": {"active": False}}
    return {"desktop": True, "task": dict(setup.task_state)}


@app.get("/api/sim/status")
async def sim_status(request: Request):
    if not is_desktop(request):
        return {"desktop": False, "enabled": False}
    return {"desktop": True, **sim.status()}


@app.post("/api/sim/mode")
async def sim_mode(request: Request):
    if not (is_desktop(request) and same_origin(request)):
        raise HTTPException(status_code=403)
    body = await request.json()
    try:
        state = sim.configure(
            enabled=body.get("enabled") if "enabled" in body else None,
            scenario=body.get("scenario") if "scenario" in body else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    telemetry, route_key, route_data = await asyncio.to_thread(_read_active_telemetry)
    _publish_telemetry_sample(telemetry, route_key, route_data)
    return {"desktop": True, **state}


@app.post("/api/setup/game-path")
async def setup_game_path(request: Request):
    if not (is_desktop(request) and same_origin(request)):
        raise HTTPException(status_code=403)
    body = await request.json()
    game = body.get("game")
    path = body.get("path", "")
    try:
        status = await asyncio.to_thread(setup.set_custom_game_path, game, path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    node_store.trigger_refresh(game)
    return {"desktop": True, **status}


@app.post("/api/setup/install")
async def setup_install(request: Request):
    if not (is_desktop(request) and same_origin(request)):
        raise HTTPException(status_code=403)
    body = await request.json()
    if body.get("all"):
        items = await asyncio.to_thread(setup.collect_missing_items)
    else:
        items = body.get("items") if isinstance(body.get("items"), list) else []
    try:
        status = await setup.run_install(items)
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"desktop": True, **status}


@app.post("/api/setup/uninstall")
async def setup_uninstall(request: Request):
    if not (is_desktop(request) and same_origin(request)):
        raise HTTPException(status_code=403)
    body = await request.json()
    try:
        status = await asyncio.to_thread(setup.uninstall_plugin, body.get("game"), body.get("kind"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"desktop": True, **status}


@app.get("/api/certificate")
async def download_certificate():
    certificate = getattr(app.state, "public_certificate", None)
    if certificate is None:
        raise HTTPException(404)
    return Response(certificate, media_type="application/x-x509-ca-cert",
                    headers={"Content-Disposition": 'attachment; filename="SimPlay-Local-CA.cer"'})


@app.get("/api/certificate.mobileconfig")
async def download_certificate_profile():
    certificate = getattr(app.state, "public_certificate", None)
    if certificate is None:
        raise HTTPException(status_code=404)
    fingerprint = hashlib.sha256(certificate).hexdigest()
    profile_id = f"local.simplay.ca.{fingerprint}"

    def payload_metadata(identifier, kind):
        return {
            "PayloadIdentifier": identifier,
            "PayloadUUID": str(uuid5(NAMESPACE_URL, identifier)).upper(),
            "PayloadType": kind,
            "PayloadVersion": 1,
            "PayloadDisplayName": "SimPlay Local CA",
        }

    profile = payload_metadata(profile_id, "Configuration")
    profile["PayloadDescription"] = "Local HTTPS certificate for this SimPlay computer."
    profile["PayloadContent"] = [{
        **payload_metadata(f"{profile_id}.certificate", "com.apple.security.root"),
        "PayloadCertificateFileName": "SimPlay-Local-CA.cer",
        "PayloadContent": certificate,
    }]
    return Response(plistlib.dumps(profile), media_type="application/x-apple-aspen-config",
                    headers={"Content-Disposition": 'attachment; filename="SimPlay-Local-CA.mobileconfig"'})


@app.get("/api/cover/{key}")
async def cover(key: str):
    artwork = smtc.covers.get(key)
    if artwork is None:
        raise HTTPException(404)
    mime, data = artwork
    return Response(data, media_type=mime, headers={"Cache-Control": "private, max-age=3600"})


async def send_states(ws, queue, send_lock):
    sent_media_revision = -1
    sent_route_revision = -1
    while True:
        payload = await queue.get()
        if payload.get("type") == "state":
            media_rev = payload.get("media_revision", sent_media_revision)
            route_rev = payload.get("route_revision", sent_route_revision)
            wire = {
                "type": "state",
                "media_revision": media_rev,
                "route_revision": route_rev,
                "telemetry": payload["telemetry"],
            }
            if media_rev != sent_media_revision:
                wire["media"] = payload["media"]
                sent_media_revision = media_rev
            if route_rev != sent_route_revision:
                wire["route"] = payload.get("route")
                sent_route_revision = route_rev
        else:
            wire = payload
        async with send_lock:
            await ws.send_json(wire)


@app.websocket("/ws")
async def websocket(ws: WebSocket):
    if not (is_local(ws) and same_origin(ws)):
        await ws.close(code=1008)
        return
    await ws.accept()
    queue = asyncio.Queue(maxsize=1)
    send_lock = asyncio.Lock()
    clients.add(queue)
    queue.put_nowait(latest)
    writer = asyncio.create_task(send_states(ws, queue, send_lock))
    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > 2048:
                await ws.close(code=1009)
                break
            try:
                command = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(command, dict) or command.get("type") != "cmd":
                continue
            action = command.get("action")
            async with media_lock:
                ok = await smtc.execute_command(
                    action, command.get("value"), command.get("track_key")
                )
                if ok:
                    await refresh_media()
            async with send_lock:
                await ws.send_json({"type": "command_result", "id": command.get("id"), "ok": ok})
            if ok and action != "volume":
                schedule_media_refresh(0.12)
    except (WebSocketDisconnect, OSError, RuntimeError):
        pass
    finally:
        clients.discard(queue)
        writer.cancel()
        with suppress(asyncio.CancelledError, WebSocketDisconnect, OSError, RuntimeError):
            await writer


app.mount("/", StaticFiles(directory=STATIC), name="static")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--http-port", type=int, default=PORT)
    parser.add_argument("--https-port", type=int, default=HTTPS_PORT)
    ports = parser.parse_args()
    with LocalService(app, ports.http_port, ports.https_port) as service:
        service.run()
