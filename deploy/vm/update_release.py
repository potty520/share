#!/usr/bin/env python3
"""Update an existing share-exchange systemd installation."""

import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tempfile
import time
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile


APP_DIR = Path("/opt/share-exchange")
CURRENT = APP_DIR / "share-exchange.jar"
SERVICE = "share-exchange.service"
STATIC = "BOOT-INF/classes/static/"
BASE_URL = "http://127.0.0.1:8080"


def copy_entry(source, output, entry):
    with source.open(entry) as reader, output.open(entry, "w") as writer:
        shutil.copyfileobj(reader, writer)


def replace_web(bundle, target):
    with ZipFile(CURRENT) as installed, ZipFile(bundle) as web:
        names = set(installed.namelist())
        if STATIC + "index.html" not in names or not any(name.startswith("BOOT-INF/lib/") for name in names):
            raise ValueError("The installed artifact is not the expected Spring Boot application.")
        if any(re.fullmatch(r"META-INF/[^/]+\.(RSA|DSA|EC)", name, re.I) for name in names):
            raise ValueError("A signed application JAR must be rebuilt and signed before deploying.")

        files = [entry for entry in web.infolist() if not entry.is_dir()]
        web_names = {entry.filename for entry in files}
        if len(web_names) != len(files) or "index.html" not in web_names:
            raise ValueError("The frontend ZIP must contain index.html at its root.")
        for name in web_names:
            path = PurePosixPath(name)
            if "\\" in name or path.is_absolute() or ".." in path.parts or str(path) != name:
                raise ValueError(f"Invalid path in frontend ZIP: {name}")

        with ZipFile(target, "w", compression=ZIP_DEFLATED) as output:
            for entry in installed.infolist():
                name = entry.filename
                if name.startswith(STATIC + "assets/") or (name.startswith(STATIC) and name[len(STATIC):] in web_names):
                    continue
                copy_entry(installed, output, entry)
            for entry in files:
                with web.open(entry) as reader, output.open(STATIC + entry.filename, "w") as writer:
                    shutil.copyfileobj(reader, writer)


def read_fingerprints(jar):
    with ZipFile(jar) as package:
        if not any(name.startswith("BOOT-INF/lib/") for name in package.namelist()):
            raise ValueError("Missing Spring Boot runtime libraries.")
        index = package.read(STATIC + "index.html")
        scripts = re.findall(rb'<script\b[^>]*\bsrc="(/assets/[^"]+\.js)"', index)
        if not scripts:
            raise ValueError("The portal entry script is missing from the application artifact.")
        asset = scripts[0].decode("ascii")
        return {
            "/": hashlib.sha256(index).digest(),
            asset: hashlib.sha256(package.read(STATIC + asset.lstrip("/"))).digest(),
        }


def restart():
    subprocess.run(["systemctl", "restart", SERVICE], check=True, timeout=100)


def wait_ready(fingerprints, timeout):
    deadline = time.monotonic() + timeout
    last_error = "service has not started yet"
    while time.monotonic() < deadline:
        try:
            with urlopen(BASE_URL + "/api/health", timeout=3) as response:
                health = json.load(response)
            if health.get("code") != 0 or health.get("data", {}).get("status") != "UP":
                raise ValueError("The health endpoint did not report UP.")
            for path, expected in fingerprints.items():
                with urlopen(BASE_URL + path, timeout=3) as response:
                    actual = hashlib.sha256(response.read()).digest()
                if actual != expected:
                    raise ValueError(f"Unexpected portal asset at {path}.")
            subprocess.run(["systemctl", "is-active", "--quiet", SERVICE], check=True, timeout=5)
            return
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            last_error = str(error)
            time.sleep(2)
    raise RuntimeError(f"{SERVICE} did not pass startup verification: {last_error}")


def publish(staged):
    owner = CURRENT.stat()
    os.chown(staged, owner.st_uid, owner.st_gid)
    shutil.copystat(CURRENT, staged)
    os.replace(staged, CURRENT)
    restorecon = shutil.which("restorecon")
    if restorecon:
        subprocess.run([restorecon, str(CURRENT)], check=True, timeout=15)


def deploy(web, jar, timeout):
    if os.geteuid() != 0:
        raise PermissionError("Run this script as root or through sudo.")
    if not CURRENT.is_file() or CURRENT.is_symlink():
        raise ValueError(f"Expected an installed JAR at {CURRENT}.")
    with (APP_DIR / ".deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        previous = read_fingerprints(CURRENT)
        with tempfile.TemporaryDirectory(prefix=".release-", dir=APP_DIR) as working:
            staged = Path(working) / CURRENT.name
            if web:
                replace_web(web, staged)
            else:
                shutil.copyfile(jar, staged)
            fingerprints = read_fingerprints(staged)
            backup_dir = APP_DIR / "backups"
            backup_dir.mkdir(mode=0o750, exist_ok=True)
            timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
            backup = backup_dir / f"share-exchange-{timestamp}.jar"
            shutil.copy2(CURRENT, backup)
            print(f"Backup: {backup}", flush=True)
            swapped = False
            try:
                try:
                    publish(staged)
                finally:
                    swapped = not staged.exists()
                restart()
                wait_ready(fingerprints, timeout)
            except Exception:
                if swapped:
                    shutil.copyfile(backup, staged)
                    publish(staged)
                    restart()
                    wait_ready(previous, timeout)
                    print("Previous release restored and verified.", flush=True)
                raise
            print(f"Release verified: {next(path for path in fingerprints if path != '/')}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    artifact = parser.add_mutually_exclusive_group(required=True)
    artifact.add_argument("--web", type=Path, help="ZIP containing the Vite dist files")
    artifact.add_argument("--jar", type=Path, help="complete Spring Boot JAR")
    parser.add_argument("--timeout", type=int, default=150, help="startup verification timeout in seconds")
    args = parser.parse_args()
    if args.timeout < 1:
        parser.error("--timeout must be positive")
    deploy(args.web, args.jar, args.timeout)


if __name__ == "__main__":
    main()
