"""Serve the desktop HTTP UI and the phone HTTPS UI from one media service."""
import asyncio
import ctypes
import ipaddress
import logging
import os
import socket
import subprocess
import time
from contextlib import ExitStack, nullcontext
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile

import psutil
import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

LAN_NETWORKS = tuple(map(ipaddress.IPv4Network, (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16",
)))
LINK_LOCAL_NETWORK = ipaddress.IPv4Network("169.254.0.0/16")
VIRTUAL_INTERFACE_HINTS = (
    "vethernet", "wsl", "hyper-v", "vmware", "virtualbox", "vbox",
    "loopback", "bluetooth", "clash", "mihomo", "sing-box", "wintun",
    "tailscale", "zerotier", "radmin", "hamachi", "nordlynx", "wireguard",
    "teredo", "isatap", "npcap", "tun", "tap",
)
HTTPS_PORT = 8769


def local_app_data():
    return Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))


def is_lan_address(host):
    try:
        address = ipaddress.IPv4Address(host)
    except ValueError:
        return False
    return any(address in network for network in LAN_NETWORKS)


def _is_virtual_interface(name):
    lowered = (name or "").casefold()
    return any(hint in lowered for hint in VIRTUAL_INTERFACE_HINTS)


def _outbound_lan_address():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("192.0.2.1", 80))
            ip = probe.getsockname()[0]
            if is_lan_address(ip) and ipaddress.IPv4Address(ip) not in LINK_LOCAL_NETWORK:
                return ip
    except OSError:
        pass
    return ""


def lan_addresses():
    primary = []
    secondary = []
    fallback = []

    outbound = _outbound_lan_address()
    if outbound:
        primary.append(outbound)

    try:
        stats = psutil.net_if_stats()
        for name, entries in psutil.net_if_addrs().items():
            if name in stats and not stats[name].isup:
                continue
            virtual = _is_virtual_interface(name)
            for entry in entries:
                if entry.family != socket.AF_INET:
                    continue
                ip = (entry.address or "").strip()
                if not is_lan_address(ip):
                    continue
                if ipaddress.IPv4Address(ip) in LINK_LOCAL_NETWORK:
                    fallback.append(ip)
                elif virtual:
                    secondary.append(ip)
                else:
                    primary.append(ip)
    except OSError:
        pass

    if not primary:
        try:
            routes = subprocess.run(
                ["route.exe", "print", "-4"], capture_output=True, text=True,
                errors="replace", timeout=3, creationflags=subprocess.CREATE_NO_WINDOW,
            )
            for line in (routes.stdout or "").splitlines():
                columns = line.split()
                if len(columns) == 5 and columns[:2] == ["0.0.0.0", "0.0.0.0"]:
                    if is_lan_address(columns[2]) and is_lan_address(columns[3]):
                        primary.append(columns[3])
        except (OSError, subprocess.SubprocessError):
            pass

    try:
        for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
            ip = ip.strip()
            if is_lan_address(ip):
                fallback.append(ip)
    except OSError:
        pass

    ordered = [*primary, *secondary, *fallback]
    return list(dict.fromkeys(ip for ip in ordered if is_lan_address(ip)))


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
    directory = local_app_data() / "SimPlay" / "https"
    directory.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    root_file = directory / "root.pem"
    root = None
    if root_file.exists():
        try:
            bundle = root_file.read_bytes()
            loaded = serialization.load_pem_private_key(bundle, password=None), x509.load_pem_x509_certificate(bundle)
            if loaded[1].not_valid_after_utc >= now + timedelta(days=30):
                root = loaded
        except Exception:
            logging.warning("Existing SimPlay root certificate is unreadable; regenerating", exc_info=True)
    if root is None:
        root = create_certificate(None, [])
        save_pem(root_file, pem_bundle(*root))
    addresses_key = hashes.Hash(hashes.SHA256())
    addresses_key.update(",".join(sorted(addresses)).encode())
    leaf = directory / f"site-{addresses_key.finalize().hex()[:12]}.pem"
    threshold = now + timedelta(days=7)
    leaf_valid = False
    if leaf.exists():
        try:
            leaf_valid = x509.load_pem_x509_certificate(leaf.read_bytes()).not_valid_after_utc >= threshold
        except Exception:
            logging.warning("Existing SimPlay site certificate is unreadable; regenerating", exc_info=True)
    if not leaf_valid:
        save_pem(leaf, pem_bundle(*create_certificate(root, addresses)))
    return leaf, root[1].public_bytes(serialization.Encoding.DER)


def listen(stack, host, preferred_port, used_ports=()):
    if preferred_port == 0:
        ports = (0, 0, 0, 0)
    else:
        candidates = list(range(preferred_port, min(65536, preferred_port + 33)))
        # Windows Hyper-V / WSL2 reserves 100-port TCP blocks (WinError 10013);
        # jump to higher bands and ultimately port 0 if the primary range is blocked.
        for offset in (1000, 10000, 20000, 30000):
            base = preferred_port + offset
            if base <= 65500:
                candidates.extend(range(base, base + 16))
        seen = set()
        ports = []
        for port in candidates:
            if port not in seen and port not in used_ports:
                seen.add(port)
                ports.append(port)
        ports.extend((0, 0, 0, 0))
    errors = []
    for port in ports:
        if port != 0 and port in used_ports:
            continue
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            listener.bind((host, port))
            if listener.getsockname()[1] in used_ports:
                listener.close()
                continue
            listener.listen(socket.SOMAXCONN)
        except OSError as exc:
            listener.close()
            errors.append(exc)
            continue
        stack.callback(listener.close)
        return listener
    message = f"SimPlay 无法打开本地端口（首选 {preferred_port}），请检查防火墙或安全软件后重试。"
    raise RuntimeError(message) from (errors[-1] if errors else None)


class HTTPSListener(uvicorn.Server):
    def capture_signals(self):
        return nullcontext()


def _netsh_rule_exists(rule_name: str, port: int) -> bool:
    if os.name != "nt" or not port:
        return False
    try:
        result = subprocess.run(
            ["netsh", "advfirewall", "firewall", "show", "rule", f"name={rule_name}"],
            capture_output=True, text=True, errors="replace", timeout=4,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.returncode != 0:
            return False
        text = result.stdout or ""
        return str(port) in text
    except (OSError, subprocess.SubprocessError):
        return False


def firewall_status(http_port: int | None, https_port: int | None) -> dict:
    if os.name != "nt" or not http_port or not https_port:
        return {
            "supported": False,
            "allowed": False,
            "http_allowed": False,
            "https_allowed": False,
            "http_port": http_port,
            "https_port": https_port,
        }
    http_ok = _netsh_rule_exists("SimPlay LAN HTTP", http_port)
    https_ok = _netsh_rule_exists("SimPlay LAN HTTPS", https_port)
    return {
        "supported": True,
        "allowed": http_ok and https_ok,
        "http_allowed": http_ok,
        "https_allowed": https_ok,
        "http_port": http_port,
        "https_port": https_port,
    }


def allow_firewall_ports(http_port: int, https_port: int) -> dict:
    if os.name != "nt":
        return {"ok": False, "error": "unsupported_os", **firewall_status(http_port, https_port)}
    http_p = int(http_port)
    https_p = int(https_port)
    if not (1 <= http_p <= 65535 and 1 <= https_p <= 65535):
        raise ValueError("Invalid port range")
    commands = " & ".join([
        'netsh advfirewall firewall delete rule name="SimPlay LAN HTTP" >nul 2>&1',
        'netsh advfirewall firewall delete rule name="SimPlay LAN HTTPS" >nul 2>&1',
        f'netsh advfirewall firewall add rule name="SimPlay LAN HTTP" dir=in action=allow protocol=TCP localport={http_p} profile=private,domain',
        f'netsh advfirewall firewall add rule name="SimPlay LAN HTTPS" dir=in action=allow protocol=TCP localport={https_p} profile=private,domain',
    ])
    ret = ctypes.windll.shell32.ShellExecuteW(None, "runas", "cmd.exe", f"/c {commands}", None, 0)
    if ret <= 32:
        return {"ok": False, "cancelled": True, **firewall_status(http_p, https_p)}
    # Wait briefly for elevated netsh process to commit rules.
    deadline = time.monotonic() + 6.0
    status = firewall_status(http_p, https_p)
    while not status["allowed"] and time.monotonic() < deadline:
        time.sleep(0.35)
        status = firewall_status(http_p, https_p)
    return {"ok": status["allowed"], "cancelled": False, **status}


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
