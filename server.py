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
from scs_telemetry import SCSTelemetry
from local_service import HTTPS_PORT, LocalService, is_lan_address

VERSION = "0.3.5"
PORT = 8765
STATIC = Path(__file__).resolve().parent / "static"
MAPS = Path(os.environ["LOCALAPPDATA"]) / "SimPlay" / "maps"
MAP_DIRECTORIES = [MAPS, STATIC / "maps"]
if getattr(sys, "frozen", False):
    MAP_DIRECTORIES.append(Path(sys.executable).resolve().parent / "_internal" / "static" / "maps")
smtc = SMTCController()
scs = SCSTelemetry()
clients = set()
latest = {"type": "state", "media": {"status": "starting"}, "media_revision": 0,
          "telemetry": {"status": "disconnected"}}
media_lock = asyncio.Lock()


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


async def refresh_media():
    global latest
    media = await smtc.get_state()
    latest = dict(latest, media=media, media_revision=latest["media_revision"] + 1)
    publish(latest)


async def poll_media():
    while True:
        if clients:
            async with media_lock:
                await refresh_media()
        await asyncio.sleep(0.65)


async def poll_telemetry():
    global latest
    while True:
        telemetry = await asyncio.to_thread(scs.read)
        if telemetry != latest["telemetry"]:
            latest = dict(latest, telemetry=telemetry)
            publish(latest)
        await asyncio.sleep(0.15)


@asynccontextmanager
async def lifespan(_app):
    polls = [asyncio.create_task(poll_media()), asyncio.create_task(poll_telemetry())]
    try:
        yield
    finally:
        for poll in polls:
            poll.cancel()
        await asyncio.gather(*polls, return_exceptions=True)
        await smtc.close()


app = FastAPI(title="SimPlay", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def check_network(request, call_next):
    if not is_local(request):
        return Response(status_code=403)
    response = await call_next(request)
    if not request.url.path.startswith("/api/cover/"):
        response.headers["Cache-Control"] = "no-store"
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
    }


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
    while True:
        payload = await queue.get()
        async with send_lock:
            await ws.send_json(payload)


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
            async with media_lock:
                ok = await smtc.execute_command(
                    command.get("action"), command.get("value"), command.get("track_key")
                )
            async with send_lock:
                await ws.send_json({"type": "command_result", "id": command.get("id"), "ok": ok})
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
