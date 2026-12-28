"""Opaque-box helpers, contracts, pixel entropy checks, and UI locators for E2E tests.

Zero external Python dependencies beyond stdlib and preinstalled ``playwright``.
"""

from __future__ import annotations

import math
import re
import struct
import time
import zlib
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence, Tuple

from playwright.sync_api import Locator, Page

# Verified empirically in headless Chromium 1255 with SwiftShader Vulkan 1.3.0.
SWIFTSHADER_ARGS: Tuple[str, ...] = (
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
)

EXPECTED_BIOMES: Tuple[str, ...] = (
    "bosque_feerico",
    "crater_ovni",
    "hueco_duendes",
    "santuario_mitos",
    "anomalia_monolitos",
)

EXPECTED_LANDMARK_TYPES: Tuple[str, ...] = (
    "spawn",
    "ufo_crash",
    "goblin_camp",
    "myth_shrine",
    "zero_g",
    "plasma_lake",
    "monolith",
)

EXPECTED_DOCS: Tuple[str, ...] = (
    "01_GUION_E_HISTORIA.md",
    "02_PERSONAJES_Y_FACCIONES.md",
    "03_ENTORNOS_Y_BIOMAS.md",
    "04_BESTIARIO_MAGICO.md",
    "05_PODERES_ARMAS_E_IA.md",
    "06_GUIA_ANIMACION_3D.md",
)

VALID_SCENES: Tuple[str, ...] = ("start", "playing", "paused", "gameover", "victory")
VALID_QUALITIES: Tuple[str, ...] = ("low", "medium", "high")

REQUIRED_STATE_KEYS: Tuple[str, ...] = (
    "scene",
    "biome",
    "playerPos",
    "playerVel",
    "groundState",
    "hp",
    "maxHp",
    "stamina",
    "energy",
    "supplies",
    "corruption",
    "activeWeapon",
    "activePower",
    "score",
    "relicsFound",
    "totalRelics",
    "bodyCount",
    "joltFreeMem",
    "entityCounts",
    "drawCalls",
    "triangles",
    "fps",
    "aiStateSummary",
    "manipulation",
    "labFlags",
)

REQUIRED_ENTITY_COUNT_KEYS: Tuple[str, ...] = ("goblins", "beasts", "ufos", "dragons")
REQUIRED_MANIPULATION_KEYS: Tuple[str, ...] = ("trust", "deceptionAlerts", "activeIllusion")
REQUIRED_LAB_FLAGS: Tuple[str, ...] = (
    "footIK",
    "hitstop",
    "debugPhysics",
    "animLOD",
    "ufoPID",
    "quality",
)

WORLD_HALF_SIZE = 256.0
WORLD_SOFT_MARGIN = 96.0  # Allows small excursions / cliffs beyond [-256, +256]

PLACEHOLDER_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"\bTODO\b"),
    re.compile(r"\bTBD\b"),
    re.compile(r"\bFIXME\b"),
    re.compile(r"lorem ipsum", re.IGNORECASE),
    re.compile(r"\[placeholder\]", re.IGNORECASE),
    re.compile(r"pendiente de redactar", re.IGNORECASE),
)


class SkipTestError(Exception):
    """Raised only when a test cannot run due to an explicit unmet precondition."""


@dataclass
class TestRecord:
    """Single E2E test outcome."""

    tier: int
    name: str
    feature: str
    status: str  # "PASS" | "FAIL" | "SKIP"
    duration_sec: float
    message: str = ""
    details: Dict[str, Any] = field(default_factory=dict)


@dataclass
class ErrorCollector:
    """Collects browser console errors, page errors, and HTTP >= 400 responses."""

    console_errors: List[str] = field(default_factory=list)
    page_errors: List[str] = field(default_factory=list)
    failed_requests: List[str] = field(default_factory=list)
    _attached: bool = field(default=False, init=False, repr=False)

    def attach(self, page: Page) -> None:
        if self._attached:
            return
        self._attached = True
        page.on("console", self._on_console)
        page.on("pageerror", self._on_pageerror)
        page.on("response", self._on_response)

    def _on_console(self, msg) -> None:
        if msg.type == "error":
            text = msg.text or ""
            # Filter solely benign favicon.ico absence in local static server.
            if "favicon.ico" in text.lower():
                return
            self.console_errors.append(text)

    def _on_pageerror(self, err) -> None:
        self.page_errors.append(str(err))

    def _on_response(self, resp) -> None:
        if resp.status >= 400:
            url = resp.url or ""
            if url.lower().endswith("/favicon.ico"):
                return
            self.failed_requests.append(f"{resp.status} {url}")

    def clear(self) -> None:
        self.console_errors.clear()
        self.page_errors.clear()
        self.failed_requests.clear()

    def total_errors(self) -> int:
        return len(self.console_errors) + len(self.page_errors) + len(self.failed_requests)

    def summary(self) -> Dict[str, Any]:
        return {
            "console_errors": list(self.console_errors),
            "page_errors": list(self.page_errors),
            "failed_requests": list(self.failed_requests),
        }

    def assert_clean(self, context: str = "") -> None:
        if self.total_errors() > 0:
            prefix = f"[{context}] " if context else ""
            parts: List[str] = []
            if self.console_errors:
                parts.append(f"console_errors={self.console_errors[:5]}")
            if self.page_errors:
                parts.append(f"page_errors={self.page_errors[:5]}")
            if self.failed_requests:
                parts.append(f"failed_requests={self.failed_requests[:5]}")
            raise AssertionError(f"{prefix}Runtime errors detected: " + "; ".join(parts))


# ---------------------------------------------------------------------------
# Pure-stdlib PNG decoding & pixel entropy analysis (no PIL / numpy needed)
# ---------------------------------------------------------------------------

def _paeth_predictor(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def decode_png_rgb(png_bytes: bytes) -> Tuple[int, int, int, bytearray]:
    """Decode an 8-bit non-interlaced PNG (RGB/RGBA/Gray/GrayA) into raw pixels.

    Returns ``(width, height, channels, pixel_bytes)``.
    """
    if len(png_bytes) < 8 or png_bytes[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Invalid PNG signature")

    offset = 8
    width = height = bit_depth = color_type = interlace = 0
    idat_chunks: List[bytes] = []

    while offset + 8 <= len(png_bytes):
        length = struct.unpack(">I", png_bytes[offset : offset + 4])[0]
        chunk_type = png_bytes[offset + 4 : offset + 8]
        chunk_data = png_bytes[offset + 8 : offset + 8 + length]
        offset += 12 + length
        if chunk_type == b"IHDR":
            width, height, bit_depth, color_type, _comp, _filt, interlace = struct.unpack(
                ">IIBBBBB", chunk_data
            )
        elif chunk_type == b"IDAT":
            idat_chunks.append(chunk_data)
        elif chunk_type == b"IEND":
            break

    if bit_depth != 8 or interlace != 0:
        raise ValueError(f"Unsupported PNG format: bit_depth={bit_depth}, interlace={interlace}")

    channels_map = {0: 1, 2: 3, 4: 2, 6: 4}
    if color_type not in channels_map:
        raise ValueError(f"Unsupported PNG color_type={color_type}")
    bpp = channels_map[color_type]

    raw = zlib.decompress(b"".join(idat_chunks))
    stride = width * bpp
    out = bytearray(height * stride)

    pos = 0
    prev_row = bytearray(stride)
    for y in range(height):
        filt = raw[pos]
        pos += 1
        row = bytearray(raw[pos : pos + stride])
        pos += stride

        if filt == 1:  # Sub
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif filt == 2:  # Up
            for i in range(stride):
                row[i] = (row[i] + prev_row[i]) & 0xFF
        elif filt == 3:  # Average
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                up = prev_row[i]
                row[i] = (row[i] + ((left + up) >> 1)) & 0xFF
        elif filt == 4:  # Paeth
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                up = prev_row[i]
                up_left = prev_row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + _paeth_predictor(left, up, up_left)) & 0xFF
        elif filt != 0:
            raise ValueError(f"Unsupported PNG filter type={filt}")

        out[y * stride : (y + 1) * stride] = row
        prev_row = row

    return width, height, bpp, out


def analyze_png_bytes(png_bytes: bytes, max_samples: int = 4096) -> Dict[str, Any]:
    """Compute pixel diversity and luminance statistics from a PNG screenshot."""
    width, height, bpp, pixels = decode_png_rgb(png_bytes)
    total_px = width * height
    if total_px == 0:
        return {
            "width": 0,
            "height": 0,
            "byte_size": len(png_bytes),
            "sample_count": 0,
            "unique_buckets": 0,
            "nonzero_ratio": 0.0,
            "luminance_mean": 0.0,
            "luminance_std": 0.0,
        }

    step = max(1, total_px // max_samples)
    buckets = set()
    lums: List[float] = []
    nonzero = 0

    for px_idx in range(0, total_px, step):
        base = px_idx * bpp
        if bpp >= 3:
            r, g, b = pixels[base], pixels[base + 1], pixels[base + 2]
        else:
            r = g = b = pixels[base]
        if r > 2 or g > 2 or b > 2:
            nonzero += 1
        # Quantize to 4-bit buckets to ignore subtle dithering noise.
        buckets.add((r >> 4, g >> 4, b >> 4))
        lums.append(0.2126 * r + 0.7152 * g + 0.0722 * b)

    n = len(lums)
    mean = sum(lums) / n
    var = sum((x - mean) ** 2 for x in lums) / n
    return {
        "width": width,
        "height": height,
        "byte_size": len(png_bytes),
        "sample_count": n,
        "unique_buckets": len(buckets),
        "nonzero_ratio": nonzero / n,
        "luminance_mean": round(mean, 2),
        "luminance_std": round(math.sqrt(var), 2),
    }


def compute_png_mean_abs_diff(png_a: bytes, png_b: bytes, max_samples: int = 4096) -> float:
    """Estimate mean absolute RGB pixel difference [0..255] between two PNG frames."""
    wa, ha, bppa, pa = decode_png_rgb(png_a)
    wb, hb, bppb, pb = decode_png_rgb(png_b)
    if (wa, ha) != (wb, hb):
        return 255.0
    total_px = wa * ha
    if total_px == 0:
        return 0.0
    step = max(1, total_px // max_samples)
    diff_sum = 0.0
    count = 0
    for px_idx in range(0, total_px, step):
        ia = px_idx * bppa
        ib = px_idx * bppb
        ra, ga, ba = (pa[ia], pa[ia + 1], pa[ia + 2]) if bppa >= 3 else (pa[ia],) * 3
        rb, gb, bb = (pb[ib], pb[ib + 1], pb[ib + 2]) if bppb >= 3 else (pb[ib],) * 3
        diff_sum += (abs(ra - rb) + abs(ga - gb) + abs(ba - bb)) / 3.0
        count += 1
    return diff_sum / max(1, count)


def assert_canvas_non_blank(
    page: Page,
    *,
    min_unique_buckets: int = 6,
    min_lum_std: float = 3.0,
    min_nonzero_ratio: float = 0.05,
    context: str = "canvas",
) -> Dict[str, Any]:
    """Verify the rendered WebGL2 canvas frame is visibly non-blank and varied."""
    canvas = page.locator("canvas").first
    box = canvas.bounding_box()
    if box is None or box["width"] < 100 or box["height"] < 100:
        raise AssertionError(f"[{context}] Canvas missing or too small: {box}")

    png_bytes = canvas.screenshot(type="png", animations="allow")
    stats = analyze_png_bytes(png_bytes)
    if stats["unique_buckets"] < min_unique_buckets:
        raise AssertionError(
            f"[{context}] Canvas frame appears flat/blank (unique_buckets={stats['unique_buckets']} "
            f"< {min_unique_buckets}, stats={stats})"
        )
    if stats["luminance_std"] < min_lum_std:
        raise AssertionError(
            f"[{context}] Canvas luminance variance too low (luminance_std={stats['luminance_std']} "
            f"< {min_lum_std}, stats={stats})"
        )
    if stats["nonzero_ratio"] < min_nonzero_ratio:
        raise AssertionError(
            f"[{context}] Canvas frame mostly black (nonzero_ratio={stats['nonzero_ratio']:.3f} "
            f"< {min_nonzero_ratio}, stats={stats})"
        )
    return stats


def probe_webgl2_context(page: Page) -> Dict[str, Any]:
    """Check WebGL2 support and renderer info directly from the browser."""
    return page.evaluate(
        """() => {
            const canvas = document.querySelector('canvas');
            if (!canvas) return { hasCanvas: false, webgl2: false, renderer: '' };
            const gl = canvas.getContext('webgl2') || canvas.getContext('experimental-webgl');
            const isWebGL2 = (typeof WebGL2RenderingContext !== 'undefined') && (gl instanceof WebGL2RenderingContext);
            let renderer = '';
            let vendor = '';
            if (gl) {
                const dbg = gl.getExtension('WEBGL_debug_renderer_info');
                if (dbg) {
                    renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
                    vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
                } else {
                    renderer = String(gl.getParameter(gl.RENDERER) || '');
                }
            }
            return {
                hasCanvas: true,
                webgl2: isWebGL2,
                renderer,
                vendor,
                canvasWidth: canvas.width,
                canvasHeight: canvas.height,
                clientWidth: canvas.clientWidth,
                clientHeight: canvas.clientHeight,
            };
        }"""
    )


# ---------------------------------------------------------------------------
# `window.__UMBRAL_DEBUG__` contract helpers (opaque-box)
# ---------------------------------------------------------------------------

def wait_for_debug_ready(page: Page, timeout_ms: int = 45000) -> None:
    """Wait until `window.__UMBRAL_DEBUG__.ready === true` and loading overlay is hidden."""
    page.wait_for_function(
        """() => {
            if (!(window.__UMBRAL_DEBUG__ && window.__UMBRAL_DEBUG__.ready === true)) {
                return false;
            }
            const overlay = document.getElementById('loading-overlay');
            if (!overlay) return true;
            const style = window.getComputedStyle(overlay);
            return style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0';
        }""",
        timeout=timeout_ms,
    )


def wait_frames(page: Page, count: int = 4, timeout_ms: int = 20000) -> None:
    """Await ``count`` browser requestAnimationFrame ticks."""
    page.evaluate(
        """(n) => new Promise((resolve) => {
            let left = Math.max(1, n);
            const tick = () => {
                left -= 1;
                if (left <= 0) resolve();
                else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        })""",
        count,
    )
    # Yield briefly so timers/input handlers drain cleanly under SwiftShader.
    page.wait_for_timeout(min(timeout_ms, 50))


def get_state(page: Page) -> Dict[str, Any]:
    state = page.evaluate("() => window.__UMBRAL_DEBUG__.getState()")
    if not isinstance(state, dict):
        raise AssertionError(f"getState() did not return object: {type(state)}")
    return state


def get_landmarks(page: Page) -> List[Dict[str, Any]]:
    landmarks = page.evaluate("() => window.__UMBRAL_DEBUG__.getLandmarks()")
    if not isinstance(landmarks, list):
        raise AssertionError(f"getLandmarks() did not return list: {type(landmarks)}")
    return landmarks


def set_lab_flag(page: Page, flag: str, value: Any) -> None:
    page.evaluate(
        "([f, v]) => window.__UMBRAL_DEBUG__.setLabFlag(f, v)",
        [flag, value],
    )


def get_debug_console_error_count(page: Page) -> int:
    count = page.evaluate("() => window.__UMBRAL_DEBUG__.getConsoleErrorCount()")
    if not isinstance(count, (int, float)) or isinstance(count, bool):
        raise AssertionError(f"getConsoleErrorCount() invalid return: {count!r}")
    return int(count)


def assert_finite_number(val: Any, name: str) -> float:
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        raise AssertionError(f"{name} expected finite number, got {type(val).__name__} ({val!r})")
    f = float(val)
    if not math.isfinite(f):
        raise AssertionError(f"{name} is not finite: {val!r}")
    return f


def validate_vec3(vec: Any, name: str) -> Tuple[float, float, float]:
    if not isinstance(vec, (list, tuple)) or len(vec) != 3:
        raise AssertionError(f"{name} expected 3-element array, got {vec!r}")
    return (
        assert_finite_number(vec[0], f"{name}[0]"),
        assert_finite_number(vec[1], f"{name}[1]"),
        assert_finite_number(vec[2], f"{name}[2]"),
    )


def validate_state_contract(state: Dict[str, Any], *, check_world_bounds: bool = True) -> None:
    """Validate every required field and invariant from PROJECT.md § window.__UMBRAL_DEBUG__."""
    missing = [k for k in REQUIRED_STATE_KEYS if k not in state]
    if missing:
        raise AssertionError(f"getState() missing required keys: {missing}")

    if state["scene"] not in VALID_SCENES:
        raise AssertionError(f"Invalid scene={state['scene']!r}; expected one of {VALID_SCENES}")
    if not isinstance(state["biome"], str) or not state["biome"].strip():
        raise AssertionError(f"Invalid biome={state['biome']!r}")

    px, py, pz = validate_vec3(state["playerPos"], "playerPos")
    validate_vec3(state["playerVel"], "playerVel")
    if check_world_bounds:
        limit = WORLD_HALF_SIZE + WORLD_SOFT_MARGIN
        if abs(px) > limit or abs(pz) > limit or py < -150.0 or py > 350.0:
            raise AssertionError(f"playerPos out of world bounds: {(px, py, pz)} (limit=±{limit})")

    assert_finite_number(state["groundState"], "groundState")
    hp = assert_finite_number(state["hp"], "hp")
    max_hp = assert_finite_number(state["maxHp"], "maxHp")
    stamina = assert_finite_number(state["stamina"], "stamina")
    energy = assert_finite_number(state["energy"], "energy")
    supplies = assert_finite_number(state["supplies"], "supplies")
    corruption = assert_finite_number(state["corruption"], "corruption")
    assert_finite_number(state["score"], "score")
    relics_found = assert_finite_number(state["relicsFound"], "relicsFound")
    total_relics = assert_finite_number(state["totalRelics"], "totalRelics")
    body_count = assert_finite_number(state["bodyCount"], "bodyCount")
    jolt_free_mem = assert_finite_number(state["joltFreeMem"], "joltFreeMem")
    draw_calls = assert_finite_number(state["drawCalls"], "drawCalls")
    triangles = assert_finite_number(state["triangles"], "triangles")
    fps = assert_finite_number(state["fps"], "fps")

    if max_hp <= 0:
        raise AssertionError(f"maxHp must be > 0, got {max_hp}")
    if hp < 0 or hp > max_hp + 1e-3:
        raise AssertionError(f"hp out of range [0, {max_hp}]: {hp}")
    if stamina < 0:
        raise AssertionError(f"stamina must be >= 0, got {stamina}")
    if energy < 0:
        raise AssertionError(f"energy must be >= 0, got {energy}")
    if supplies < 0:
        raise AssertionError(f"supplies must be >= 0, got {supplies}")
    if corruption < 0 or corruption > 100.0 + 1e-3:
        raise AssertionError(f"corruption out of range [0, 100]: {corruption}")
    if total_relics < 0 or relics_found < 0 or relics_found > total_relics + 1e-3:
        raise AssertionError(f"Invalid relics range: {relics_found}/{total_relics}")
    if body_count < 0:
        raise AssertionError(f"bodyCount negative: {body_count}")
    if jolt_free_mem <= 0:
        raise AssertionError(f"joltFreeMem must be > 0, got {jolt_free_mem}")
    if draw_calls < 0 or triangles < 0 or fps < 0:
        raise AssertionError(f"Negative render metrics: drawCalls={draw_calls}, triangles={triangles}, fps={fps}")

    if not isinstance(state["activeWeapon"], str) or not state["activeWeapon"].strip():
        raise AssertionError(f"Invalid activeWeapon={state['activeWeapon']!r}")
    if not isinstance(state["activePower"], str) or not state["activePower"].strip():
        raise AssertionError(f"Invalid activePower={state['activePower']!r}")

    ec = state["entityCounts"]
    if not isinstance(ec, dict):
        raise AssertionError(f"entityCounts expected dict, got {type(ec)}")
    for k in REQUIRED_ENTITY_COUNT_KEYS:
        if k not in ec:
            raise AssertionError(f"entityCounts missing key {k!r}")
        if assert_finite_number(ec[k], f"entityCounts.{k}") < 0:
            raise AssertionError(f"entityCounts.{k} negative: {ec[k]}")

    if not isinstance(state["aiStateSummary"], dict):
        raise AssertionError(f"aiStateSummary expected dict, got {type(state['aiStateSummary'])}")

    manip = state["manipulation"]
    if not isinstance(manip, dict):
        raise AssertionError(f"manipulation expected dict, got {type(manip)}")
    for k in REQUIRED_MANIPULATION_KEYS:
        if k not in manip:
            raise AssertionError(f"manipulation missing key {k!r}")
    assert_finite_number(manip["trust"], "manipulation.trust")
    assert_finite_number(manip["deceptionAlerts"], "manipulation.deceptionAlerts")
    if not isinstance(manip["activeIllusion"], bool):
        raise AssertionError(f"manipulation.activeIllusion expected bool, got {manip['activeIllusion']!r}")

    flags = state["labFlags"]
    if not isinstance(flags, dict):
        raise AssertionError(f"labFlags expected dict, got {type(flags)}")
    for k in REQUIRED_LAB_FLAGS:
        if k not in flags:
            raise AssertionError(f"labFlags missing key {k!r}")
    for bk in ("footIK", "hitstop", "debugPhysics", "animLOD", "ufoPID"):
        if not isinstance(flags[bk], bool):
            raise AssertionError(f"labFlags.{bk} expected bool, got {flags[bk]!r}")
    if flags["quality"] not in VALID_QUALITIES:
        raise AssertionError(f"labFlags.quality invalid: {flags['quality']!r}")


def dist3(a: Sequence[float], b: Sequence[float]) -> float:
    return math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)


def dist_xz(a: Sequence[float], b: Sequence[float]) -> float:
    return math.sqrt((a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2)


# ---------------------------------------------------------------------------
# Input & opaque-box Spanish UI locator helpers
# ---------------------------------------------------------------------------

def hold_key(
    page: Page,
    key: str,
    duration_ms: int = 500,
    *,
    sample_fn: Optional[Callable[[], None]] = None,
    step_ms: int = 100,
) -> None:
    """Press and hold a key cleanly with guaranteed keyup in ``finally``."""
    page.keyboard.down(key)
    try:
        elapsed = 0
        while elapsed < duration_ms:
            chunk = min(step_ms, duration_ms - elapsed)
            page.wait_for_timeout(chunk)
            elapsed += chunk
            if sample_fn is not None:
                sample_fn()
    finally:
        page.keyboard.up(key)


def hold_keys(page: Page, keys: Sequence[str], duration_ms: int = 500) -> None:
    """Press and hold multiple keys simultaneously with guaranteed release."""
    for key in keys:
        page.keyboard.down(key)
    try:
        page.wait_for_timeout(duration_ms)
    finally:
        for key in reversed(keys):
            page.keyboard.up(key)


def find_visible_locator(
    page: Page,
    *,
    text_patterns: Sequence[str] = (),
    css_selectors: Sequence[str] = (),
    roles: Sequence[str] = ("button", "tab"),
) -> Optional[Locator]:
    """Return the first visible UI locator matching role+text regex or CSS selector."""
    for selector in css_selectors:
        loc = page.locator(selector)
        count = loc.count()
        for i in range(count):
            item = loc.nth(i)
            try:
                if item.is_visible():
                    return item
            except Exception:
                continue

    for role in roles:
        for pat in text_patterns:
            regex = re.compile(pat, re.IGNORECASE)
            loc = page.get_by_role(role, name=regex)
            count = loc.count()
            for i in range(count):
                item = loc.nth(i)
                try:
                    if item.is_visible():
                        return item
                except Exception:
                    continue

    for pat in text_patterns:
        regex = re.compile(pat, re.IGNORECASE)
        loc = page.get_by_text(regex)
        count = loc.count()
        for i in range(count):
            item = loc.nth(i)
            try:
                if item.is_visible():
                    return item
            except Exception:
                continue

    return None


def click_start_game(page: Page, timeout_ms: int = 12000) -> None:
    """Click the Spanish Start button using opaque-box label/selector heuristics."""
    btn = find_visible_locator(
        page,
        css_selectors=(
            "[data-testid='start-button']",
            "[data-action='start']",
            "#btn-start",
        ),
        text_patterns=(
            r"^\s*(iniciar|jugar|comenzar|entrar|nueva\s+partida|empezar)",
            r"(iniciar\s+(aventura|partida|juego|exploraci[oó]n)|comenzar\s+(aventura|partida|viaje)|entrar\s+al\s+umbral|jugar\s+ahora)",
        ),
        roles=("button",),
    )
    if btn is None:
        raise AssertionError("Could not locate a visible Start button in Spanish UI")
    btn.click(timeout=timeout_ms)


def ensure_playing(page: Page, timeout_ms: int = 15000) -> Dict[str, Any]:
    """Ensure the app transitions from `start` into `playing` cleanly."""
    state = get_state(page)
    if state["scene"] == "start":
        click_start_game(page)
        deadline = time.monotonic() + timeout_ms / 1000.0
        while time.monotonic() < deadline:
            wait_frames(page, 2)
            state = get_state(page)
            if state["scene"] == "playing":
                break
    elif state["scene"] == "paused":
        resume_from_pause(page, timeout_ms=timeout_ms)
        state = get_state(page)

    if state["scene"] != "playing":
        raise AssertionError(f"Expected scene='playing' after starting, got scene={state['scene']!r}")
    wait_frames(page, 3)
    return get_state(page)


def focus_canvas(page: Page) -> None:
    """Ensure keyboard input routes to the game viewport without unintended UI focus."""
    # Blur any active button so Space/Enter doesn't re-click it.
    page.evaluate(
        """() => {
            if (document.activeElement && typeof document.activeElement.blur === 'function') {
                document.activeElement.blur();
            }
        }"""
    )
    canvas = page.locator("canvas").first
    box = canvas.bounding_box()
    if box:
        # Click slightly off-center or top-middle inside canvas area if pointer lock isn't required.
        page.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5)


def trigger_pause(page: Page, timeout_ms: int = 5000) -> bool:
    """Attempt to pause via Escape/P or visible Pause button; return True if paused."""
    if get_state(page)["scene"] == "paused":
        return True
    for attempt in ("button", "Escape", "KeyP"):
        if attempt == "button":
            btn = find_visible_locator(
                page,
                css_selectors=("[data-testid='pause-button']", "[data-action='pause']", "#btn-pause"),
                text_patterns=(r"pausa|pausar",),
                roles=("button",),
            )
            if btn is not None:
                btn.click(timeout=timeout_ms)
        else:
            page.keyboard.press(attempt)
        wait_frames(page, 2)
        if get_state(page)["scene"] == "paused":
            return True
    return False


def resume_from_pause(page: Page, timeout_ms: int = 5000) -> bool:
    """Attempt to resume from pause via UI button or Escape/P."""
    if get_state(page)["scene"] == "playing":
        return True
    for attempt in ("button", "Escape", "KeyP"):
        if attempt == "button":
            btn = find_visible_locator(
                page,
                css_selectors=("[data-testid='resume-button']", "[data-action='resume']", "#btn-resume"),
                text_patterns=(r"reanudar|continuar|volver\s+al\s+juego",),
                roles=("button",),
            )
            if btn is not None:
                btn.click(timeout=timeout_ms)
        else:
            page.keyboard.press(attempt)
        wait_frames(page, 2)
        if get_state(page)["scene"] == "playing":
            return True
    return False


def open_codex(page: Page, timeout_ms: int = 6000) -> bool:
    """Open the interactive Spanish Codex modal via button or common hotkey."""
    btn = find_visible_locator(
        page,
        css_selectors=(
            "[data-testid='codex-button']",
            "[data-action='codex']",
            "#btn-codex",
            "[aria-label*='códice' i]",
            "[aria-label*='codice' i]",
        ),
        text_patterns=(r"c[oó]dice",),
        roles=("button",),
    )
    if btn is not None:
        btn.click(timeout=timeout_ms)
        page.wait_for_timeout(250)
        if is_codex_visible(page):
            return True

    for key in ("KeyC", "KeyJ", "KeyK"):
        page.keyboard.press(key)
        page.wait_for_timeout(250)
        if is_codex_visible(page):
            return True
    return False


def is_codex_visible(page: Page) -> bool:
    loc = find_visible_locator(
        page,
        css_selectors=(
            "[data-testid='codex-modal']",
            "#codex-modal",
            "[role='dialog'][aria-label*='códice' i]",
            "[role='dialog'][aria-label*='codice' i]",
        ),
        roles=(),
    )
    if loc is not None:
        return True
    # Fallback: check for visible modal/dialog containing multiple codex domain tabs.
    return bool(
        page.evaluate(
            """() => {
                const els = Array.from(document.querySelectorAll('[role="dialog"], .codex-modal, .modal, aside, section'));
                for (const el of els) {
                    const style = getComputedStyle(el);
                    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
                    const rect = el.getBoundingClientRect();
                    if (rect.width < 250 || rect.height < 200) continue;
                    const txt = (el.innerText || '').toLowerCase();
                    const hits = ['historia', 'personajes', 'biomas', 'bestiario', 'animaci'].filter(k => txt.includes(k));
                    if (hits.length >= 3) return true;
                }
                return false;
            }"""
        )
    )


def close_codex(page: Page, timeout_ms: int = 5000) -> bool:
    if not is_codex_visible(page):
        return True
    btn = find_visible_locator(
        page,
        css_selectors=(
            "[data-testid='codex-close']",
            "[data-action='close-codex']",
            "#btn-codex-close",
            "[aria-label*='cerrar' i]",
        ),
        text_patterns=(r"^\s*(cerrar|volver|×|x)\s*$",),
        roles=("button",),
    )
    if btn is not None:
        btn.click(timeout=timeout_ms)
        page.wait_for_timeout(200)
        if not is_codex_visible(page):
            return True
    for key in ("Escape", "KeyC", "KeyJ"):
        page.keyboard.press(key)
        page.wait_for_timeout(200)
        if not is_codex_visible(page):
            return True
    return False


def open_anim_lab(page: Page, timeout_ms: int = 6000) -> bool:
    """Open or verify visibility of the 3D Animation Lab panel."""
    if is_anim_lab_visible(page):
        return True
    btn = find_visible_locator(
        page,
        css_selectors=(
            "[data-testid='lab-button']",
            "[data-action='lab']",
            "#btn-lab",
            "[aria-label*='laboratorio' i]",
            "[aria-label*='lab' i]",
        ),
        text_patterns=(r"laboratorio|animaci[oó]n\s*3d|lab\s*3d",),
        roles=("button",),
    )
    if btn is not None:
        btn.click(timeout=timeout_ms)
        page.wait_for_timeout(250)
        if is_anim_lab_visible(page):
            return True
    for key in ("KeyL", "F2", "KeyB"):
        page.keyboard.press(key)
        page.wait_for_timeout(250)
        if is_anim_lab_visible(page):
            return True
    return False


def is_anim_lab_visible(page: Page) -> bool:
    loc = find_visible_locator(
        page,
        css_selectors=(
            "[data-testid='anim-lab-panel']",
            "#anim-lab-panel",
            "[aria-label*='laboratorio' i]",
        ),
        roles=(),
    )
    if loc is not None:
        return True
    return bool(
        page.evaluate(
            """() => {
                const els = Array.from(document.querySelectorAll('div, aside, section, dialog'));
                for (const el of els) {
                    const style = getComputedStyle(el);
                    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
                    const rect = el.getBoundingClientRect();
                    if (rect.width < 150 || rect.height < 120) continue;
                    const txt = (el.innerText || '').toLowerCase();
                    const hits = ['foot ik', 'hitstop', 'debug', 'lod', 'pid', 'calidad', 'física', 'fisica'].filter(k => txt.includes(k));
                    if (hits.length >= 3) return true;
                }
                return false;
            }"""
        )
    )


def has_spanish_ui_text(text: str) -> bool:
    """Heuristic check confirming meaningful Spanish words/UI labels exist."""
    lower = text.lower()
    spanish_markers = (
        "umbral",
        "nexus",
        "jugar",
        "iniciar",
        "comenzar",
        "vida",
        "energ",
        "aguante",
        "códice",
        "codice",
        "bioma",
        "bosque",
        "duende",
        "ovni",
        "espada",
        "laboratorio",
        "pausa",
        "config",
        "corrupci",
        "reliquia",
        "crónicas",
        "cronicas",
        "fractura",
        "supervivencia",
    )
    return sum(1 for m in spanish_markers if m in lower) >= 2


def iter_visible_text_sample(page: Page) -> str:
    return page.evaluate("() => (document.body && document.body.innerText) ? document.body.innerText : ''")
