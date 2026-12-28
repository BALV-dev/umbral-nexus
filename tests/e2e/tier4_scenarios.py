"""Tier 4 — Real-World End-to-End Scenarios & Visual Captures."""

from __future__ import annotations

import time
from typing import Any, Callable, Dict, List

from playwright.sync_api import Browser

from .fixtures import E2EConfig, open_app_session
from .helpers import (
    TestRecord,
    assert_canvas_non_blank,
    close_codex,
    compute_png_mean_abs_diff,
    dist_xz,
    ensure_playing,
    find_visible_locator,
    focus_canvas,
    get_state,
    hold_key,
    is_anim_lab_visible,
    is_codex_visible,
    iter_visible_text_sample,
    open_anim_lab,
    open_codex,
    set_lab_flag,
    validate_state_contract,
    wait_frames,
)


def _run_test(name: str, feature: str, fn: Callable[[], Dict[str, Any]]) -> TestRecord:
    t0 = time.monotonic()
    try:
        details = fn() or {}
        return TestRecord(4, name, feature, "PASS", round(time.monotonic() - t0, 3), details=details)
    except Exception as exc:
        return TestRecord(4, name, feature, "FAIL", round(time.monotonic() - t0, 3), message=str(exc))


def test_t4_scenario1_fresh_player_launch_and_first_action(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    config.out_dir.mkdir(parents=True, exist_ok=True)
    with open_app_session(browser, config, start_game=False, clear_storage=True) as sess:
        page = sess.page
        start_png = page.screenshot(
            path=str(config.out_dir / "01_start.png"),
            type="png",
            timeout=30000,
            animations="disabled",
        )
        start_stats = assert_canvas_non_blank(page, context="scenario1_start")

        ensure_playing(page, timeout_ms=config.timeout(15000))
        focus_canvas(page)
        p0 = get_state(page)
        hold_key(page, "KeyW", duration_ms=650)
        page.mouse.move(740, 360, steps=6)
        page.mouse.click(640, 360)
        page.keyboard.press("KeyE")
        wait_frames(page, 5)
        p1 = get_state(page)
        validate_state_contract(p1)

        gameplay_png = page.screenshot(
            path=str(config.out_dir / "02_gameplay_spawn.png"),
            type="png",
            timeout=30000,
            animations="disabled",
        )
        gameplay_stats = assert_canvas_non_blank(page, context="scenario1_gameplay")
        diff = compute_png_mean_abs_diff(start_png, gameplay_png)
        if diff < 1.5:
            raise AssertionError(f"Start screen and gameplay screenshot appear nearly identical (MAD={diff:.2f})")

        moved = dist_xz(p0["playerPos"], p1["playerPos"])
        if moved < 0.10:
            raise AssertionError(f"Player did not move during exploration scenario: {moved:.3f}m")
        sess.errors.assert_clean("scenario1")
        return {
            "screenshots": ["01_start.png", "02_gameplay_spawn.png"],
            "screen_mad_diff": round(diff, 2),
            "moved_xz": round(moved, 3),
            "start_stats": start_stats,
            "gameplay_stats": gameplay_stats,
        }


def test_t4_scenario2_codex_deep_dive(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    config.out_dir.mkdir(parents=True, exist_ok=True)
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        if not open_codex(page, timeout_ms=config.timeout(8000)):
            raise AssertionError("Failed to open Codex modal")
        if not is_codex_visible(page):
            raise AssertionError("Codex modal not visible")

        tabs = [
            ("lore", (r"lore|historia|gui[oó]n",)),
            ("personajes", (r"personajes|facciones",)),
            ("biomas", (r"biomas|entornos",)),
            ("bestiario", (r"bestiario|bestias",)),
            ("animacion", (r"animaci[oó]n",)),
        ]
        visited: List[str] = []
        distinct_fingerprints = set()
        for label, pats in tabs:
            tab = find_visible_locator(page, text_patterns=pats, roles=("tab", "button"))
            if tab is None:
                continue
            tab.click()
            page.wait_for_timeout(180)
            txt = iter_visible_text_sample(page)
            visited.append(label)
            distinct_fingerprints.add(f"{len(txt)}:{txt[:200]}")

        page.screenshot(
            path=str(config.out_dir / "03_codex.png"),
            type="png",
            timeout=30000,
            animations="disabled",
        )
        if len(visited) < 4:
            raise AssertionError(f"Expected >= 4 Codex tabs navigated, got {visited}")
        if len(distinct_fingerprints) < 2:
            raise AssertionError("Codex tab navigation did not change displayed content")

        if not close_codex(page, timeout_ms=config.timeout(5000)):
            raise AssertionError("Failed to close Codex modal")
        focus_canvas(page)
        p0 = get_state(page)
        hold_key(page, "KeyW", duration_ms=450)
        wait_frames(page, 3)
        p1 = get_state(page)
        if p1["scene"] != "playing":
            raise AssertionError(f"Expected playing after closing Codex, got {p1['scene']!r}")
        if dist_xz(p0["playerPos"], p1["playerPos"]) < 0.05:
            raise AssertionError("Player controls unresponsive after closing Codex")
        sess.errors.assert_clean("scenario2")
        return {"screenshot": "03_codex.png", "tabs_visited": visited}


def test_t4_scenario3_animation_lab_engineering_inspection(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    config.out_dir.mkdir(parents=True, exist_ok=True)
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        if not open_anim_lab(page, timeout_ms=config.timeout(8000)):
            raise AssertionError("Failed to open Animation Lab panel")
        if not is_anim_lab_visible(page):
            raise AssertionError("Animation Lab panel not visible")

        set_lab_flag(page, "debugPhysics", True)
        set_lab_flag(page, "footIK", False)
        set_lab_flag(page, "ufoPID", True)
        for q in ("low", "medium", "high"):
            set_lab_flag(page, "quality", q)
            wait_frames(page, 2)
        set_lab_flag(page, "footIK", True)
        wait_frames(page, 4)

        flags = get_state(page)["labFlags"]
        if not flags["debugPhysics"] or not flags["footIK"] or not flags["ufoPID"] or flags["quality"] != "high":
            raise AssertionError(f"Unexpected labFlags during inspection: {flags}")

        page.screenshot(path=str(config.out_dir / "04_anim_lab_debug.png"), type="png")
        stats = assert_canvas_non_blank(page, context="scenario3_debug_lab")
        sess.errors.assert_clean("scenario3")
        return {"screenshot": "04_anim_lab_debug.png", "labFlags": flags, "canvas_stats": stats}


def test_t4_scenario4_sustained_survival_session(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        base = get_state(page)
        validate_state_contract(base)

        frames_before = page.evaluate(
            "() => new Promise(r => requestAnimationFrame(t0 => requestAnimationFrame(t1 => r(t1 - t0))))"
        )
        duration_sec = 6.0
        deadline = time.monotonic() + duration_sec
        samples: List[Dict[str, Any]] = []
        move_keys = ("KeyW", "KeyD", "KeyS", "KeyA")
        step = 0

        while time.monotonic() < deadline:
            key = move_keys[step % len(move_keys)]
            page.keyboard.down(key)
            page.mouse.move(640 + (step % 5 - 2) * 35, 360, steps=2)
            if step % 2 == 0:
                page.keyboard.press(f"Digit{(step % 3) + 1}")
                page.mouse.click(640, 360)
            page.wait_for_timeout(450)
            page.keyboard.up(key)
            if step % 3 == 0:
                page.keyboard.press("Space")
            wait_frames(page, 2)
            st = get_state(page)
            validate_state_contract(st)
            samples.append(
                {
                    "fps": st["fps"],
                    "drawCalls": st["drawCalls"],
                    "joltFreeMem": st["joltFreeMem"],
                    "bodyCount": st["bodyCount"],
                }
            )
            step += 1

        max_fps = max(s["fps"] for s in samples)
        max_draw_calls = max(s["drawCalls"] for s in samples)
        min_free_mem = min(s["joltFreeMem"] for s in samples)

        if max_fps <= 0:
            raise AssertionError(f"Expected fps > 0 during sustained play, samples={samples}")
        if max_draw_calls >= 400:
            raise AssertionError(f"drawCalls budget exceeded (>= 400): max={max_draw_calls}")
        if min_free_mem < base["joltFreeMem"] * 0.5:
            raise AssertionError(f"Jolt memory collapse detected: base={base['joltFreeMem']}, min={min_free_mem}")

        assert_canvas_non_blank(page, context="scenario4_sustained")
        sess.errors.assert_clean("scenario4_sustained")
        return {
            "samples_count": len(samples),
            "raf_delta_ms": round(float(frames_before), 2),
            "max_fps": round(max_fps, 2),
            "max_draw_calls": max_draw_calls,
            "base_free_mem": base["joltFreeMem"],
            "min_free_mem": min_free_mem,
        }


def run_tier4(browser: Browser, config: E2EConfig) -> List[TestRecord]:
    tests = [
        ("t4_scenario1_fresh_player_launch_and_first_action", "F7-F13", test_t4_scenario1_fresh_player_launch_and_first_action),
        ("t4_scenario2_codex_deep_dive", "F1-F6/F13", test_t4_scenario2_codex_deep_dive),
        ("t4_scenario3_animation_lab_engineering_inspection", "F7/F9/F10/F13", test_t4_scenario3_animation_lab_engineering_inspection),
        ("t4_scenario4_sustained_survival_session", "F7-F13", test_t4_scenario4_sustained_survival_session),
    ]
    return [_run_test(name, feat, lambda f=fn: f(browser, config)) for name, feat, fn in tests]
