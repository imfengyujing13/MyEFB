"""Telemetry publishers: Local JSON + CORS HTTP endpoint & optional Supabase RLS channel.

Uses Python standard library (`urllib.request`, `http.server`) by default so Mac & Windows
work out of the box without requiring heavy HTTP dependencies.
"""

from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional, Tuple


class LocalJsonPublisher:
    """Writes latest telemetry JSON atomically and optionally serves CORS localhost HTTP."""

    def __init__(
        self,
        output_path: Optional[str] = None,
        http_host: str = "127.0.0.1",
        http_port: int = 18765,
        enable_http: bool = True,
    ) -> None:
        self.output_path = Path(output_path) if output_path else None
        self.http_host = http_host
        self.http_port = http_port
        self.enable_http = enable_http
        self._lock = threading.Lock()
        self._latest: Optional[Dict[str, Any]] = None
        self._server: Optional[ThreadingHTTPServer] = None
        self._thread: Optional[threading.Thread] = None

    def start(self) -> None:
        if not self.enable_http or self._server is not None:
            return
        publisher = self

        class TelemetryHandler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
                return  # Keep terminal output quiet

            def _send_cors(self, status: int, payload: Dict[str, Any]) -> None:
                body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_OPTIONS(self) -> None:  # noqa: N802
                self.send_response(204)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.end_headers()

            def do_GET(self) -> None:  # noqa: N802
                if self.path.startswith("/health"):
                    self._send_cors(200, {"ok": True, "bridge": "myefb-msfs-phase1"})
                    return
                if self.path.startswith("/telemetry"):
                    snap = publisher.get_latest()
                    if snap is None:
                        self._send_cors(200, {"ok": True, "snapshot": None})
                    else:
                        self._send_cors(200, snap)
                    return
                self._send_cors(404, {"error": "not_found"})

        self._server = ThreadingHTTPServer((self.http_host, self.http_port), TelemetryHandler)
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        if self._server is not None:
            try:
                self._server.shutdown()
                self._server.server_close()
            except Exception:
                pass
            self._server = None
            self._thread = None

    def get_latest(self) -> Optional[Dict[str, Any]]:
        with self._lock:
            return dict(self._latest) if self._latest is not None else None

    def publish(self, snapshot: Dict[str, Any]) -> bool:
        with self._lock:
            self._latest = dict(snapshot)

        if self.output_path is not None:
            self.output_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.output_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
            os.replace(tmp, self.output_path)
        return True


class SupabaseTelemetryPublisher:
    """Publishes live telemetry to optional `public.sim_telemetry` via Supabase anon key + user JWT (RLS).

    NEVER uses service_role keys. Throttles steady cruise updates to 30-60s while pushing
    phase transitions, OOOI events, and warnings (PAUSED/CRASHED/DISCONNECTED) immediately.
    """

    def __init__(
        self,
        supabase_url: str,
        anon_key: str,
        email: Optional[str] = None,
        password: Optional[str] = None,
        refresh_token: Optional[str] = None,
        cruise_interval_sec: float = 45.0,
    ) -> None:
        self.supabase_url = supabase_url.rstrip("/")
        self.anon_key = anon_key.strip()
        self.email = email
        self.password = password
        self.refresh_token = refresh_token
        self.cruise_interval_sec = max(15.0, float(cruise_interval_sec))

        self._access_token: Optional[str] = None
        self._user_id: Optional[str] = None
        self._token_expires_at: float = 0.0
        self._last_push_real_sec: float = 0.0
        self._last_signature: Optional[Tuple[Any, ...]] = None

    def _http_json(
        self,
        method: str,
        url: str,
        headers: Dict[str, str],
        body: Optional[Dict[str, Any]] = None,
        timeout: float = 10.0,
    ) -> Tuple[int, Dict[str, Any]]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, (json.loads(raw) if raw.strip() else {})
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = {"message": raw}
            return err.code, parsed

    def authenticate(self) -> None:
        headers = {
            "apikey": self.anon_key,
            "Content-Type": "application/json",
        }
        if self.refresh_token:
            status, payload = self._http_json(
                "POST",
                f"{self.supabase_url}/auth/v1/token?grant_type=refresh_token",
                headers,
                {"refresh_token": self.refresh_token},
            )
        elif self.email and self.password:
            status, payload = self._http_json(
                "POST",
                f"{self.supabase_url}/auth/v1/token?grant_type=password",
                headers,
                {"email": self.email, "password": self.password},
            )
        else:
            raise ValueError("Supabase publisher requires email+password or refresh_token in local config.")

        if status >= 400 or "access_token" not in payload:
            raise RuntimeError(f"Supabase auth failed ({status}): {payload.get('error_description') or payload}")

        self._access_token = payload["access_token"]
        self.refresh_token = payload.get("refresh_token", self.refresh_token)
        user_obj = payload.get("user") or {}
        self._user_id = user_obj.get("id")
        expires_in = float(payload.get("expires_in", 3600))
        self._token_expires_at = time.time() + max(60.0, expires_in - 120.0)
        if not self._user_id:
            raise RuntimeError("Supabase auth succeeded but user.id is missing.")

    def _signature(self, snapshot: Dict[str, Any]) -> Tuple[Any, ...]:
        events = snapshot.get("events") or {}
        warnings = tuple(sorted(snapshot.get("warnings") or []))
        return (
            snapshot.get("phase"),
            warnings,
            events.get("outUtc"),
            events.get("offUtc"),
            events.get("tocUtc"),
            len(events.get("stepClimbs") or []),
            events.get("todUtc"),
            events.get("onUtc"),
            events.get("inUtc"),
        )

    def should_push(self, snapshot: Dict[str, Any], now_sec: Optional[float] = None) -> bool:
        now = time.time() if now_sec is None else now_sec
        sig = self._signature(snapshot)
        if self._last_signature is None or sig != self._last_signature:
            return True  # Phase jump, OOOI event capture, or warning -> IMMEDIATE push!
        interval = self.cruise_interval_sec if snapshot.get("phase") == "CRUISE" else min(20.0, self.cruise_interval_sec)
        return (now - self._last_push_real_sec) >= interval

    def publish(self, snapshot: Dict[str, Any], force: bool = False) -> bool:
        now = time.time()
        if not force and not self.should_push(snapshot, now):
            return False

        if not self._access_token or now >= self._token_expires_at:
            self.authenticate()

        headers = {
            "apikey": self.anon_key,
            "Authorization": f"Bearer {self._access_token}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        }
        row = {
            "user_id": self._user_id,
            "payload": snapshot,
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        status, payload = self._http_json(
            "POST",
            f"{self.supabase_url}/rest/v1/sim_telemetry?on_conflict=user_id",
            headers,
            row,
        )
        if status >= 400:
            raise RuntimeError(f"Supabase telemetry upsert failed ({status}): {payload}")

        self._last_push_real_sec = now
        self._last_signature = self._signature(snapshot)
        return True
