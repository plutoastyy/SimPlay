"""Serve the desktop HTTP UI and the phone HTTPS UI from one media service."""
import asyncio
import ipaddress
import logging
import os
import socket
import subprocess
from contextlib import ExitStack, nullcontext
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile

import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

LAN_NETWORKS = tuple(map(ipaddress.IPv4Network, (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16",
)))
HTTPS_PORT = 8769


def is_lan_address(host):
    try:
        address = ipaddress.IPv4Address(host)
    except ValueError:
        return False
    return any(address in network for network in LAN_NETWORKS)


def lan_addresses():
    addresses = []
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
             "Get-NetIPConfiguration | Where-Object { $_.NetAdapter.HardwareInterface -and "
             "$_.IPv4DefaultGateway } | ForEach-Object { $_.IPv4Address.IPAddress }"],
            capture_output=True, text=True, timeout=5, creationflags=subprocess.CREATE_NO_WINDOW,
        )
        addresses.extend(result.stdout.splitlines())
    except (OSError, subprocess.SubprocessError):
        pass
    if not any(is_lan_address(address.strip()) for address in addresses):
        try:
            routes = subprocess.run(
                ["route.exe", "print", "-4"], capture_output=True, text=True,
                errors="replace", timeout=3, creationflags=subprocess.CREATE_NO_WINDOW,
            )
            for line in routes.stdout.splitlines():
                columns = line.split()
                if len(columns) == 5 and columns[:2] == ["0.0.0.0", "0.0.0.0"]:
                    if is_lan_address(columns[2]) and is_lan_address(columns[3]):
                        addresses.append(columns[3])
        except (OSError, subprocess.SubprocessError):
            pass
    try:
        addresses.extend(socket.gethostbyname_ex(socket.gethostname())[2])
    except OSError:
        pass
    physical_first = list(dict.fromkeys(a.strip() for a in addresses if is_lan_address(a.strip())))
    return physical_first


def pem_bundle(key, certificate):
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                             serialization.NoEncryption()) + certificate.public_bytes(serialization.Encoding.PEM)


def save_pem(path, data):
    with NamedTemporaryFile(dir=path.parent, delete=False) as output:
        temp = Path(output.name)
        output.write(data)
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def cert_name(name):
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])


def create_certificate(authority, addresses):
    now = datetime.now(timezone.utc)
    key = ec.generate_private_key(ec.SECP256R1())
    name = cert_name("SimPlay Local CA" if authority is None else "SimPlay Local")
    issuer = name if authority is None else authority[1].subject
    builder = (x509.CertificateBuilder().subject_name(name).issuer_name(issuer)
               .public_key(key.public_key()).serial_number(x509.random_serial_number())
               .not_valid_before(now - timedelta(days=1)))
    if authority is None:
        builder = (builder.not_valid_after(now + timedelta(days=1825))
                   .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
                   .add_extension(x509.KeyUsage(False, False, False, False, False, True, True, None, None), True)
                   .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), False))
        return key, builder.sign(key, hashes.SHA256())
    authority_key, authority_cert = authority
    names = [x509.DNSName("localhost"), x509.IPAddress(ipaddress.IPv4Address("127.0.0.1"))]
    names.extend(x509.IPAddress(ipaddress.IPv4Address(address)) for address in addresses)
    builder = (builder.not_valid_after(min(now + timedelta(days=180), authority_cert.not_valid_after_utc))
               .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
               .add_extension(x509.KeyUsage(True, False, False, False, False, False, False, None, None), True)
               .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False)
               .add_extension(x509.SubjectAlternativeName(names), False)
               .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(authority_key.public_key()), False))
    return key, builder.sign(authority_key, hashes.SHA256())


def configure_certificates(addresses):
    directory = Path(os.environ["LOCALAPPDATA"]) / "SimPlay" / "https"
    directory.mkdir(parents=True, exist_ok=True)
    root_file = directory / "root.pem"
    if root_file.exists():
        bundle = root_file.read_bytes()
        root = serialization.load_pem_private_key(bundle, password=None), x509.load_pem_x509_certificate(bundle)
    else:
        root = create_certificate(None, [])
        save_pem(root_file, pem_bundle(*root))
    addresses_key = hashes.Hash(hashes.SHA256())
    addresses_key.update(",".join(sorted(addresses)).encode())
    leaf = directory / f"site-{addresses_key.finalize().hex()[:12]}.pem"
    threshold = datetime.now(timezone.utc) + timedelta(days=7)
    if not leaf.exists() or x509.load_pem_x509_certificate(leaf.read_bytes()).not_valid_after_utc < threshold:
        save_pem(leaf, pem_bundle(*create_certificate(root, addresses)))
    return leaf, root[1].public_bytes(serialization.Encoding.DER)


def listen(stack, host, preferred_port, used_ports=()):
    if preferred_port == 0:
        ports = (0,)
    else:
        ports = (preferred_port, *(port for port in range(preferred_port + 1, preferred_port + 33)
                                  if port not in used_ports))
    errors = []
    for port in ports:
        if port in used_ports:
            continue
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            listener.bind((host, port))
            listener.listen(socket.SOMAXCONN)
        except OSError as exc:
            listener.close()
            errors.append(exc)
            continue
        stack.callback(listener.close)
        return listener
    message = f"SimPlay 无法打开端口 {preferred_port} 到 {ports[-1]}，请关闭占用端口的程序后重试。"
    raise RuntimeError(message) from (errors[-1] if errors else None)


class HTTPSListener(uvicorn.Server):
    def capture_signals(self):
        return nullcontext()


class LocalService:
    def __init__(self, app, http_port, https_port):
        self.app = app
        self.http_port = http_port
        self.https_port = https_port
        self.sockets = ExitStack()
        self.servers = []

    def __enter__(self):
        try:
            http = listen(self.sockets, "0.0.0.0", self.http_port)
            self.http_port = http.getsockname()[1]
            https = listen(self.sockets, "0.0.0.0", self.https_port, {self.http_port})
            self.https_port = https.getsockname()[1]
            addresses = lan_addresses()
            leaf, certificate = configure_certificates(addresses)
            if not leaf.is_file():
                raise RuntimeError("SimPlay 的局域网 HTTPS 证书没有成功生成。")
            self.app.state.lan_host = addresses[0] if addresses else ""
            self.app.state.http_port = self.http_port
            self.app.state.https_port = self.https_port
            self.app.state.public_certificate = certificate
            config = dict(log_config=None, proxy_headers=False, timeout_graceful_shutdown=3,
                          ws_max_size=16 * 1024, access_log=False)
            self.servers = [
                (uvicorn.Server(uvicorn.Config(self.app, **config)), http),
                (HTTPSListener(uvicorn.Config(self.app, lifespan="off", ssl_certfile=leaf, **config)), https),
            ]
            logging.info("SimPlay HTTPS addresses: %s", ", ".join(f"https://{a}:{self.https_port}" for a in addresses))
            return self
        except Exception:
            self.sockets.close()
            raise

    def __exit__(self, *exc):
        self.sockets.close()

    @property
    def started(self):
        return all(server.started for server, _ in self.servers)

    def stop(self):
        for server, _ in self.servers:
            server.should_exit = True

    async def serve(self):
        tasks = [asyncio.create_task(server.serve(sockets=[sock])) for server, sock in self.servers]
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        self.stop()
        await asyncio.gather(*tasks)

    def run(self):
        asyncio.run(self.serve(), loop_factory=asyncio.SelectorEventLoop)
