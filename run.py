"""
SAFEWAY one-command launcher.

    python run.py              -> installs what's missing, starts backend + frontend
    python run.py --backend    -> backend only  (http://localhost:8000, docs at /docs)
    python run.py --frontend   -> frontend only (http://localhost:5173)
    python run.py --check      -> diagnose problems without starting anything

Press Ctrl+C to stop everything.
Needs: Python 3.10+ and Node.js 18+.
"""
from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
IS_WIN = os.name == "nt"
if IS_WIN:
    os.system("")  # enable ANSI colours on Windows terminals


def step(msg: str) -> None:
    print(f"\n\033[96m> {msg}\033[0m", flush=True)


def fail(msg: str) -> None:
    print(f"\n\033[91mX {msg}\033[0m", flush=True)


def ok(msg: str) -> None:
    print(f"\033[92mOK {msg}\033[0m", flush=True)


def port_busy(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def check_python() -> None:
    if sys.version_info < (3, 10):
        fail(f"Python {sys.version.split()[0]} is too old. Install Python 3.10 – 3.13 from https://python.org and run again.")
        sys.exit(1)
    ok(f"Python {sys.version.split()[0]}")


def ensure_backend() -> None:
    env_file = BACKEND / ".env"
    if not env_file.exists():
        shutil.copy(BACKEND / ".env.example", env_file)
        step("Created backend/.env from .env.example")
    try:
        import bcrypt, email_validator, fastapi, httpx, jwt, sqlalchemy, uvicorn  # noqa: F401,E401
    except ImportError as exc:
        step(f"Installing backend packages (missing: {exc.name}) …")
        r = subprocess.run([sys.executable, "-m", "pip", "install", "-r", str(BACKEND / "requirements.txt")])
        if r.returncode != 0:
            fail("pip install failed. Scroll up for the error. Common fixes: use Python 3.10–3.13, "
                 "run 'python -m pip install --upgrade pip', or create a virtual environment first.")
            sys.exit(1)
    # Import the app once so startup errors are shown clearly before uvicorn starts.
    r = subprocess.run([sys.executable, "-c", "import app.main; print('backend import OK')"], cwd=BACKEND)
    if r.returncode != 0:
        fail("The backend failed to load (error above). Please send this error text if you need help.")
        sys.exit(1)


def ensure_frontend() -> str:
    npm = shutil.which("npm") or shutil.which("npm.cmd")
    node = shutil.which("node")
    if not npm or not node:
        fail("Node.js/npm not found. Install Node.js 18 or newer (LTS) from https://nodejs.org, reopen the terminal, run again.")
        sys.exit(1)
    ver = subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip()
    ok(f"Node {ver}")
    if int(ver.lstrip("v").split(".")[0]) < 18:
        fail("Node.js 18+ is required for Vite. Please update Node.js.")
        sys.exit(1)
    if not (FRONTEND / "node_modules" / "vite").exists():
        step("Installing frontend packages (first run only, ~1–2 min)…")
        r = subprocess.run([npm, "install"], cwd=FRONTEND, shell=IS_WIN)
        if r.returncode != 0:
            fail("npm install failed (error above). Try deleting frontend/node_modules and package-lock.json, then run again.")
            sys.exit(1)
    return npm


def wait_for_backend(timeout: float = 40) -> dict | None:
    end = time.time() + timeout
    while time.time() < end:
        try:
            with urllib.request.urlopen("http://127.0.0.1:8000/api/health", timeout=2) as r:
                return json.loads(r.read().decode())
        except Exception:
            time.sleep(1)
    return None


def main() -> None:
    args = set(sys.argv[1:])
    want_back = "--frontend" not in args
    want_front = "--backend" not in args
    check_python()

    if "--check" in args:
        ensure_backend()
        ensure_frontend()
        ok("Everything needed is installed. Run: python run.py")
        return

    procs: list[tuple[str, subprocess.Popen]] = []
    if want_back:
        if port_busy(8000):
            fail("Port 8000 is already in use (an old backend may still be running). Close that terminal or restart, then try again.")
            sys.exit(1)
        ensure_backend()
        step("Starting backend on http://localhost:8000  (API docs: http://localhost:8000/docs)")
        procs.append(("backend", subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--reload", "--port", "8000"], cwd=BACKEND)))
        health = wait_for_backend()
        if not health:
            fail("Backend did not start within 40 s – see the error above.")
        else:
            ok("Backend is running")
            for k, v in (health.get("integrations") or {}).items():
                print(f"   {k:18} {v}")

    if want_front:
        npm = ensure_frontend()
        if port_busy(5173):
            fail("Port 5173 is already in use. Close the other 'npm run dev' window and try again.")
            sys.exit(1)
        step("Starting frontend on http://localhost:5173")
        procs.append(("frontend", subprocess.Popen([npm, "run", "dev"], cwd=FRONTEND, shell=IS_WIN)))
        time.sleep(5)
        try:
            webbrowser.open("http://localhost:5173")
        except Exception:
            pass

    print("\n\033[92mSAFEWAY is running -> open http://localhost:5173  (Ctrl+C to stop)\033[0m\n", flush=True)
    try:
        while True:
            for name, p in procs:
                if p.poll() is not None:
                    fail(f"The {name} stopped (exit code {p.returncode}). Scroll up for its error message.")
                    raise KeyboardInterrupt
            time.sleep(1)
    except KeyboardInterrupt:
        print("\nStopping SAFEWAY…")
    finally:
        for _, p in procs:
            if p.poll() is None:
                p.terminate()
        for _, p in procs:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()


if __name__ == "__main__":
    main()
