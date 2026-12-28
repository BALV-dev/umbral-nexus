"""Browser/context lifecycle fixtures for Playwright E2E tests (SwiftShader WebGL2)."""

from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator, Optional

from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright

from .helpers import (
    SWIFTSHADER_ARGS,
    ErrorCollector,
    ensure_playing,
    wait_for_debug_ready,
    wait_frames,
)


@dataclass
class E2EConfig:
    """Runtime configuration shared across all test tiers."""

    project_root: Path
    dist_dir: Path
    out_dir: Path
    base_url: Optional[str] = None
    headless: bool = True
    timeout_scale: float = 1.0
    viewport_width: int = 1280
    viewport_height: int = 720

    def timeout(self, base_ms: int) -> int:
        return max(1000, int(base_ms * self.timeout_scale))


@dataclass
class PageSession:
    """Isolated Playwright page + attached error collector."""

    context: BrowserContext
    page: Page
    errors: ErrorCollector


@contextmanager
def launch_chromium(headless: bool = True) -> Iterator[Browser]:
    """Launch Playwright Chromium with verified SwiftShader WebGL2 flags."""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=headless, args=list(SWIFTSHADER_ARGS))
        try:
            yield browser
        finally:
            browser.close()


@contextmanager
def open_app_session(
    browser: Browser,
    config: E2EConfig,
    *,
    start_game: bool = False,
    clear_storage: bool = True,
    viewport: Optional[tuple[int, int]] = None,
) -> Iterator[PageSession]:
    """Open a fresh browser context, load the app, and wait for `__UMBRAL_DEBUG__.ready`."""
    if not config.base_url:
        raise RuntimeError("E2EConfig.base_url is not set (dist/ server not started)")

    vw, vh = viewport or (config.viewport_width, config.viewport_height)
    context = browser.new_context(
        viewport={"width": vw, "height": vh},
        locale="es-ES",
        ignore_https_errors=True,
    )
    page = context.new_page()
    page.set_default_timeout(config.timeout(15000))
    errors = ErrorCollector()
    errors.attach(page)

    try:
        page.goto(config.base_url, wait_until="domcontentloaded", timeout=config.timeout(30000))
        if clear_storage:
            page.evaluate("() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} }")
        wait_for_debug_ready(page, timeout_ms=config.timeout(45000))
        wait_frames(page, 4, timeout_ms=config.timeout(20000))
        if start_game:
            ensure_playing(page, timeout_ms=config.timeout(15000))
        yield PageSession(context=context, page=page, errors=errors)
    finally:
        context.close()
