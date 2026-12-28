"""Tier 3 — Cross-Feature Combinations (Pairwise)."""

from __future__ import annotations

import json
import time
from typing import Any, Callable, Dict, List

from playwright.sync_api import Browser

from .fixtures import E2EConfig, open_app_session
from .helpers import (
    TestRecord,
    assert_canvas_non_blank,
    close_codex,
    dist_xz,
    find_visible_locator,
    focus_canvas,
    get_state,
    open_codex,
    set_lab_flag,
    trigger_pause,
    validate_state_contract,
    wait_for_debug_ready,
    wait_frames,
)


def _run_test(name: str, feature: str, fn: Callable[[], Dict[str, Any]]) -> TestRecord:
    t0 = time.monotonic()
    try:
        details = fn() or {}
        return TestRecord(3, name, feature, "PASS", round(time.monotonic() - t0, 3), details=details)
    except Exception as exc:
        return TestRecord(3, name, feature, "FAIL", round(time.monotonic() - t0, 3), message=str(exc))


def test_t3_move_jump_switch_attack_combo(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        before = get_state(page)

        page.keyboard.down("KeyW")
        page.keyboard.down("KeyD")
        try:
            page.wait_for_timeout(250)
            page.keyboard.press("Space")
            page.wait_for_timeout(200)
            page.keyboard.press("Digit2")  # Switch weapon mid-move
            page.mouse.click(640, 360)     # Attack / fire
            page.wait_for_timeout(250)
            page.keyboard.press("Digit5")  # Switch power mid-move
            page.keyboard.press("KeyE")    # Cast power
            page.wait_for_timeout(250)
        finally:
            page.keyboard.up("KeyD")
            page.keyboard.up("KeyW")

        wait_frames(page, 4)
        after = get_state(page)
        validate_state_contract(after)
        moved = dist_xz(before["playerPos"], after["playerPos"])
        if moved < 0.15:
            raise AssertionError(f"Combo movement+jump+attack barely moved player: {moved:.3f}m")
        assert_canvas_non_blank(page, context="combo")
        sess.errors.assert_clean("combo")
        return {
            "moved_xz": round(moved, 3),
            "weapon_before_after": [before["activeWeapon"], after["activeWeapon"]],
            "power_before_after": [before["activePower"], after["activePower"]],
            "stamina_before_after": [before["stamina"], after["stamina"]],
            "energy_before_after": [before["energy"], after["energy"]],
        }


def test_t3_veil_of_illusion_with_active_entities(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        initial = get_state(page)
        if sum(initial["entityCounts"].values()) <= 0:
            raise AssertionError(f"Expected active entities before activating Velo de Ilusión: {initial['entityCounts']}")

        # Select Velo de Ilusión via UI button or power hotkeys.
        selected = False
        btn = find_visible_locator(page, text_patterns=(r"velo\s+de\s+ilusi[oó]n|ilusi[oó]n",), roles=("button",))
        if btn is not None:
            btn.click()
            wait_frames(page, 2)
            selected = "ilus" in get_state(page)["activePower"].lower()

        if not selected:
            for code in ("Digit6", "Digit7", "Digit5", "Digit4", "KeyR", "KeyQ"):
                page.keyboard.press(code)
                wait_frames(page, 1)
                if "ilus" in get_state(page)["activePower"].lower() or "veil" in get_state(page)["activePower"].lower() or "illusion" in get_state(page)["activePower"].lower():
                    selected = True
                    break

        if not selected:
            raise AssertionError(
                f"Could not select Velo de Ilusión power (current activePower={get_state(page)['activePower']!r})"
            )

        # Cast/activate the selected power.
        activated = False
        for trigger in ("KeyF", "KeyE", "KeyQ", "mouse"):
            if trigger == "mouse":
                page.mouse.click(640, 360)
            else:
                page.keyboard.press(trigger)
            wait_frames(page, 2)
            st = get_state(page)
            if st["manipulation"]["activeIllusion"] is True:
                activated = True
                break

        if not activated:
            raise AssertionError(
                f"Velo de Ilusión selected ({get_state(page)['activePower']!r}) but manipulation.activeIllusion remained False"
            )

        final = get_state(page)
        validate_state_contract(final)
        sess.errors.assert_clean("veil_of_illusion")
        return {
            "activePower": final["activePower"],
            "activeIllusion": final["manipulation"]["activeIllusion"],
            "entityCounts": final["entityCounts"],
            "energy": final["energy"],
        }


def test_t3_debug_physics_footik_codex_churn(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        base = get_state(page)

        set_lab_flag(page, "debugPhysics", True)
        set_lab_flag(page, "footIK", False)
        wait_frames(page, 4)
        assert_canvas_non_blank(page, context="debug_physics_on_footik_off")

        if not open_codex(page, timeout_ms=config.timeout(6000)):
            raise AssertionError("Failed to open Codex while debugPhysics was enabled")
        wait_frames(page, 4)
        if not close_codex(page, timeout_ms=config.timeout(5000)):
            raise AssertionError("Failed to close Codex while debugPhysics was enabled")

        set_lab_flag(page, "footIK", True)
        set_lab_flag(page, "debugPhysics", False)
        wait_frames(page, 4)
        after = get_state(page)
        validate_state_contract(after)

        if after["bodyCount"] > max(50, base["bodyCount"] * 2 + 50):
            raise AssertionError(f"Unexpected bodyCount spike: {base['bodyCount']} -> {after['bodyCount']}")
        if after["joltFreeMem"] < base["joltFreeMem"] * 0.5:
            raise AssertionError(f"Unexpected joltFreeMem drop: {base['joltFreeMem']} -> {after['joltFreeMem']}")

        assert_canvas_non_blank(page, context="after_churn")
        sess.errors.assert_clean("debug_footik_codex_churn")
        return {
            "bodies_before_after": [base["bodyCount"], after["bodyCount"]],
            "mem_before_after": [base["joltFreeMem"], after["joltFreeMem"]],
        }


def test_t3_save_load_localstorage_persistence(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True, clear_storage=True) as sess:
        page = sess.page
        focus_canvas(page)
        page.keyboard.down("KeyW")
        try:
            page.wait_for_timeout(500)
        finally:
            page.keyboard.up("KeyW")
        wait_frames(page, 3)

        # Look for Save button directly or inside Pause menu.
        save_btn = find_visible_locator(
            page,
            css_selectors=("[data-testid='save-button']", "[data-action='save']", "#btn-save"),
            text_patterns=(r"guardar",),
            roles=("button",),
        )
        if save_btn is None:
            trigger_pause(page)
            page.wait_for_timeout(200)
            save_btn = find_visible_locator(
                page,
                css_selectors=("[data-testid='save-button']", "[data-action='save']", "#btn-save"),
                text_patterns=(r"guardar",),
                roles=("button",),
            )
        if save_btn is None:
            raise AssertionError("No visible Spanish Save ('Guardar') control exposed in HUD or Pause menu")

        save_btn.click()
        page.wait_for_timeout(300)

        storage_dump: Dict[str, str] = page.evaluate(
            """() => {
                const out = {};
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    out[k] = localStorage.getItem(k);
                }
                return out;
            }"""
        )
        if not storage_dump:
            raise AssertionError("localStorage is empty after clicking Guardar")

        valid_json_keys = []
        for k, v in storage_dump.items():
            try:
                parsed = json.loads(v)
                if isinstance(parsed, dict) and parsed:
                    valid_json_keys.append(k)
            except Exception:
                continue
        if not valid_json_keys:
            raise AssertionError(f"No valid non-empty JSON save object found in localStorage: {list(storage_dump.keys())}")

        # Reload page cleanly and attempt Load/Continue.
        page.reload(wait_until="domcontentloaded", timeout=config.timeout(30000))
        wait_for_debug_ready(page, timeout_ms=config.timeout(45000))
        wait_frames(page, 4)

        load_btn = find_visible_locator(
            page,
            css_selectors=("[data-testid='load-button']", "[data-action='load']", "#btn-load", "[data-testid='continue-button']"),
            text_patterns=(r"cargar|continuar",),
            roles=("button",),
        )
        if load_btn is None:
            raise AssertionError("No visible Spanish Load/Continue ('Cargar'/'Continuar') control found after reload")
        load_btn.click()
        wait_frames(page, 5)

        loaded_state = get_state(page)
        validate_state_contract(loaded_state)
        if loaded_state["scene"] != "playing":
            raise AssertionError(f"Expected scene='playing' after Load, got {loaded_state['scene']!r}")
        sess.errors.assert_clean("save_load")
        return {"storage_keys": valid_json_keys, "loaded_scene": loaded_state["scene"], "loaded_pos": loaded_state["playerPos"]}


def run_tier3(browser: Browser, config: E2EConfig) -> List[TestRecord]:
    tests = [
        ("t3_move_jump_switch_attack_combo", "F9/F11", test_t3_move_jump_switch_attack_combo),
        ("t3_veil_of_illusion_with_active_entities", "F10/F11/F12", test_t3_veil_of_illusion_with_active_entities),
        ("t3_debug_physics_footik_codex_churn", "F7/F9/F13", test_t3_debug_physics_footik_codex_churn),
        ("t3_save_load_localstorage_persistence", "F13", test_t3_save_load_localstorage_persistence),
    ]
    return [_run_test(name, feat, lambda f=fn: f(browser, config)) for name, feat, fn in tests]
