"""Tier 2 — Boundary & Corner Cases."""

from __future__ import annotations

import time
from typing import Any, Callable, Dict, List

from playwright.sync_api import Browser

from .fixtures import E2EConfig, open_app_session
from .helpers import (
    TestRecord,
    assert_canvas_non_blank,
    click_start_game,
    close_codex,
    dist_xz,
    focus_canvas,
    get_state,
    hold_keys,
    open_codex,
    resume_from_pause,
    set_lab_flag,
    trigger_pause,
    validate_state_contract,
    wait_frames,
)


def _run_test(name: str, feature: str, fn: Callable[[], Dict[str, Any]]) -> TestRecord:
    t0 = time.monotonic()
    try:
        details = fn() or {}
        return TestRecord(2, name, feature, "PASS", round(time.monotonic() - t0, 3), details=details)
    except Exception as exc:
        return TestRecord(2, name, feature, "FAIL", round(time.monotonic() - t0, 3), message=str(exc))


def test_t2_rapid_key_spam_and_unmapped_keys(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        keys = [
            "KeyZ", "KeyX", "Backquote", "Semicolon", "BracketLeft", "BracketRight",
            "F8", "Digit9", "Digit0", "KeyW", "KeyA", "KeyS", "KeyD", "Space",
            "Digit1", "Digit2", "Digit3", "Digit4", "KeyQ", "KeyE", "Enter",
        ]
        for _ in range(2):
            for k in keys:
                page.keyboard.press(k)
        wait_frames(page, 6)
        state = get_state(page)
        validate_state_contract(state)
        assert_canvas_non_blank(page, context="rapid_key_spam")
        sess.errors.assert_clean("rapid_key_spam")
        return {"keys_sent": len(keys) * 2, "scene": state["scene"], "playerPos": state["playerPos"]}


def test_t2_opposite_movement_keys(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        wait_frames(page, 3)

        before = get_state(page)
        hold_keys(page, ("KeyW", "KeyS"), duration_ms=700)
        wait_frames(page, 3)
        mid = get_state(page)
        validate_state_contract(mid)

        hold_keys(page, ("KeyA", "KeyD"), duration_ms=700)
        wait_frames(page, 3)
        after = get_state(page)
        validate_state_contract(after)

        ws_drift = dist_xz(before["playerPos"], mid["playerPos"])
        ad_drift = dist_xz(mid["playerPos"], after["playerPos"])
        # Opposing inputs should cancel out or stay tightly bounded (no explosion/teleport).
        if ws_drift > 8.0 or ad_drift > 8.0:
            raise AssertionError(f"Opposite movement keys produced excessive drift: ws={ws_drift:.2f}m, ad={ad_drift:.2f}m")
        sess.errors.assert_clean("opposite_keys")
        return {"ws_drift": round(ws_drift, 3), "ad_drift": round(ad_drift, 3)}


def test_t2_pause_resume_and_codex_while_paused(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        for cycle in range(3):
            if not trigger_pause(page):
                raise AssertionError(f"Failed to pause game on cycle {cycle + 1}")
            if get_state(page)["scene"] != "paused":
                raise AssertionError(f"Expected scene='paused' on cycle {cycle + 1}")

            if cycle == 0:
                codex_opened = open_codex(page, timeout_ms=config.timeout(5000))
                if codex_opened:
                    page.wait_for_timeout(150)
                    if not close_codex(page, timeout_ms=config.timeout(5000)):
                        raise AssertionError("Failed to close Codex opened while paused")

            if not resume_from_pause(page):
                raise AssertionError(f"Failed to resume game on cycle {cycle + 1}")
            wait_frames(page, 2)
            st = get_state(page)
            if st["scene"] != "playing":
                raise AssertionError(f"Expected scene='playing' after resume cycle {cycle + 1}, got {st['scene']!r}")
            validate_state_contract(st)

        sess.errors.assert_clean("pause_resume")
        return {"cycles": 3, "final_scene": get_state(page)["scene"]}


def test_t2_double_click_start_idempotent(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=False) as sess:
        page = sess.page
        click_start_game(page)
        # Immediately fire Enter and Space to simulate impatient double-start.
        page.keyboard.press("Enter")
        page.keyboard.press("Space")
        wait_frames(page, 6)
        st = get_state(page)
        if st["scene"] != "playing":
            raise AssertionError(f"Double-start did not land cleanly in 'playing': got {st['scene']!r}")
        validate_state_contract(st)
        assert_canvas_non_blank(page, context="double_start")
        sess.errors.assert_clean("double_start")
        return {"scene": st["scene"], "bodyCount": st["bodyCount"]}


def test_t2_viewport_resize_resilience(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        results: List[Dict[str, Any]] = []
        for vw, vh in ((1280, 720), (800, 600), (1920, 1080), (1280, 720)):
            page.set_viewport_size({"width": vw, "height": vh})
            wait_frames(page, 4)
            stats = assert_canvas_non_blank(page, context=f"resize_{vw}x{vh}")
            st = get_state(page)
            validate_state_contract(st)
            results.append({"viewport": f"{vw}x{vh}", "canvas_px": f"{stats['width']}x{stats['height']}", "unique_buckets": stats["unique_buckets"]})
        sess.errors.assert_clean("resize")
        return {"viewports": results}


def test_t2_numeric_invariants_and_bounds(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        samples = 0
        for action in ("KeyW", "KeyD", "Space", "KeyS", "KeyA"):
            hold_keys(page, (action,), duration_ms=300)
            wait_frames(page, 3)
            st = get_state(page)
            validate_state_contract(st, check_world_bounds=True)
            samples += 1
        sess.errors.assert_clean("numeric_invariants")
        return {"samples_validated": samples}


def test_t2_rapid_weapon_power_switching(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        seq = ("Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7")
        weapons = set()
        powers = set()
        for _ in range(3):
            for code in seq:
                page.keyboard.press(code)
                st = get_state(page)
                weapons.add(st["activeWeapon"])
                powers.add(st["activePower"])
        wait_frames(page, 4)
        final_state = get_state(page)
        validate_state_contract(final_state)
        sess.errors.assert_clean("rapid_weapon_power_switch")
        return {"cycles": 3, "weapons_seen": sorted(weapons), "powers_seen": sorted(powers)}


def test_t2_repeated_lab_flag_toggle_cycles(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        baseline = get_state(page)
        bool_flags = ("footIK", "hitstop", "debugPhysics", "animLOD", "ufoPID")

        for _ in range(5):
            for flag in bool_flags:
                cur = get_state(page)["labFlags"][flag]
                set_lab_flag(page, flag, not cur)
            wait_frames(page, 1)

        for q in ("low", "medium", "high", "low", "medium"):
            set_lab_flag(page, "quality", q)
            wait_frames(page, 1)
            if get_state(page)["labFlags"]["quality"] != q:
                raise AssertionError(f"quality failed to reflect {q!r}")

        wait_frames(page, 3)
        after = get_state(page)
        validate_state_contract(after)
        assert_canvas_non_blank(page, context="lab_toggle_stress")

        if after["joltFreeMem"] < baseline["joltFreeMem"] * 0.5:
            raise AssertionError(
                f"Significant Jolt memory drop after Lab toggles: {baseline['joltFreeMem']} -> {after['joltFreeMem']}"
            )
        sess.errors.assert_clean("lab_toggle_stress")
        return {
            "baseline_mem": baseline["joltFreeMem"],
            "after_mem": after["joltFreeMem"],
            "baseline_bodies": baseline["bodyCount"],
            "after_bodies": after["bodyCount"],
        }


def run_tier2(browser: Browser, config: E2EConfig) -> List[TestRecord]:
    tests = [
        ("t2_rapid_key_spam_and_unmapped_keys", "F9/F13", test_t2_rapid_key_spam_and_unmapped_keys),
        ("t2_opposite_movement_keys", "F7/F9", test_t2_opposite_movement_keys),
        ("t2_pause_resume_and_codex_while_paused", "F13", test_t2_pause_resume_and_codex_while_paused),
        ("t2_double_click_start_idempotent", "F13", test_t2_double_click_start_idempotent),
        ("t2_viewport_resize_resilience", "F13", test_t2_viewport_resize_resilience),
        ("t2_numeric_invariants_and_bounds", "F7/F9/F11", test_t2_numeric_invariants_and_bounds),
        ("t2_rapid_weapon_power_switching", "F11", test_t2_rapid_weapon_power_switching),
        ("t2_repeated_lab_flag_toggle_cycles", "F9/F10/F13", test_t2_repeated_lab_flag_toggle_cycles),
    ]
    return [_run_test(name, feat, lambda f=fn: f(browser, config)) for name, feat, fn in tests]
