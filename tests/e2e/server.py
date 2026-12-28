"""Lightweight static HTTP server for serving `dist/` during E2E tests.

Features:
- Binds strictly to ``127.0.0.1`` on an OS-assigned free port (``0``).
- Forces ``application/wasm`` MIME type for ``.wasm`` assets and JS module types.
- Disables HTTP caching (``Cache-Control: no-store``) so rebuilds are always fresh.
- Records HTTP errors (status >= 400) for post-test inspection.
- Shuts down cleanly inside a context manager with zero lingering background threads.
"""

from __future__ import annotations

import functools
import http.server
import mimetypes
import socketserver
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    """Static file handler with deterministic MIME types and error capture."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".js": "application/javascript",
        ".mjs": "application/javascript",
        ".cjs": "application/javascript",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".glb": "model/gltf-binary",
        ".gltf": "model/gltf+json",
    }

    def __init__(
        self,
        *args,
        directory: str,
        error_log: Optional[List[str]] = None,
        **kwargs,
    ) -> None:
        self._error_log = error_log
        super().__init__(*args, directory=directory, **kwargs)

    def guess_type(self, path: str) -> str:
        lower = path.lower()
        for ext, ctype in self.extensions_map.items():
            if ext and lower.endswith(ext):
                return ctype
        guessed, _ = mimetypes.guess_type(path)
        return guessed or "application/octet-stream"

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def send_response(self, code: int, message: Optional[str] = None) -> None:
        if code >= 400 and self._error_log is not None:
            self._error_log.append(f"{code} {self.path}")
        super().send_response(code, message)

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        # Suppress noisy per-asset stdout logs during test runs.
        return


class _ReusableThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


@dataclass
class StaticDistServer:
    """Context manager serving a build directory over loopback HTTP."""

    dist_dir: Path
    host: str = "127.0.0.1"
    port: int = 0
    _httpd: Optional[_ReusableThreadingHTTPServer] = field(default=None, init=False, repr=False)
    _thread: Optional[threading.Thread] = field(default=None, init=False, repr=False)
    http_errors: List[str] = field(default_factory=list, init=False)

    @property
    def base_url(self) -> str:
        if self._httpd is None:
            raise RuntimeError("StaticDistServer is not started")
        host, port = self._httpd.server_address[:2]
        return f"http://{host}:{port}"

    def start(self) -> "StaticDistServer":
        resolved = self.dist_dir.resolve()
        if not resolved.is_dir():
            raise FileNotFoundError(f"Distribution directory does not exist: {resolved}")
        handler = functools.partial(
            _QuietHandler,
            directory=str(resolved),
            error_log=self.http_errors,
        )
        self._httpd = _ReusableThreadingHTTPServer((self.host, self.port), handler)
        self._thread = threading.Thread(
            target=self._httpd.serve_forever,
            kwargs={"poll_interval": 0.1},
            name="umbral-e2e-http",
            daemon=True,
        )
        self._thread.start()
        return self

    def stop(self) -> None:
        if self._httpd is not None:
            try:
                self._httpd.shutdown()
            finally:
                self._httpd.server_close()
                self._httpd = None
        if self._thread is not None:
            self._thread.join(timeout=3.0)
            self._thread = None

    def clear_errors(self) -> None:
        self.http_errors.clear()

    def __enter__(self) -> "StaticDistServer":
        return self.start()

    def __exit__(self, exc_type, exc, tb) -> None:
        self.stop()
