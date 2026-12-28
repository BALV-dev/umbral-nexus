"""Tier 1 — Isolated Feature Coverage (F1–F13)."""

from __future__ import annotations

import re
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from playwright.sync_api import Browser, Page

from .fixtures import E2EConfig, open_app_session
from .helpers import (
    EXPECTED_BIOMES,
    EXPECTED_DOCS,
    EXPECTED_LANDMARK_TYPES,
    PLACEHOLDER_PATTERNS,
    TestRecord,
    assert_canvas_non_blank,
    assert_finite_number,
    close_codex,
    dist_xz,
    ensure_playing,
    find_visible_locator,
    focus_canvas,
    get_debug_console_error_count,
    get_landmarks,
    get_state,
    has_spanish_ui_text,
    hold_key,
    is_anim_lab_visible,
    is_codex_visible,
    iter_visible_text_sample,
    open_anim_lab,
    open_codex,
    probe_webgl2_context,
    set_lab_flag,
    validate_state_contract,
    validate_vec3,
    wait_frames,
)

# Minimum topic keywords expected in each Spanish deliverable (case-insensitive).
DOC_REQUIREMENTS: Dict[str, Dict[str, Any]] = {
    "01_GUION_E_HISTORIA.md": {
        "min_bytes": 4000,
        "groups": [
            ("cosmología", "fractura", "universo", "umbral"),
            ("prólogo", "prologo", "acto i", "acto 1"),
            ("acto ii", "acto 2", "acto iii", "acto 3"),
            ("epílogo", "epilogo", "final"),
            ("diálogo", "dialogo", "escena"),
        ],
    },
    "02_PERSONAJES_Y_FACCIONES.md": {
        "min_bytes": 3000,
        "groups": [
            ("protagonista", "portador"),
            ("facción", "faccion", "facciones", "alianza"),
            ("duende", "clan"),
            ("alien", "xenón", "xenon", "emisario"),
            ("mític", "mitic", "guardián", "guardian"),
        ],
    },
    "03_ENTORNOS_Y_BIOMAS.md": {
        "min_bytes": 3000,
        "groups": [
            ("bosque", "feérico", "feerico"),
            ("cráter", "crater", "ovni"),
            ("duende", "hueco"),
            ("santuario", "mito"),
            ("monolito", "anomal", "gravedad"),
            ("clima", "día", "dia", "noche"),
        ],
    },
    "04_BESTIARIO_MAGICO.md": {
        "min_bytes": 3000,
        "groups": [
            ("duende",),
            ("dragón", "dragon", "alado"),
            ("arácn", "aracn", "araña", "lobo"),
            ("ovni", "dron", "mech", "alien"),
            ("bestia", "mágic", "magic", "leyenda"),
        ],
    },
    "05_PODERES_ARMAS_E_IA.md": {
        "min_bytes": 3000,
        "groups": [
            ("espada", "báculo", "baculo", "blaster"),
            ("telequinesis", "gravitatori", "ilusión", "ilusion", "pulso"),
            ("supervivencia", "corrupción", "corrupcion", "aguante"),
            ("inteligencia", "fsm", "hfsm", "percepción", "percepcion"),
            ("manipulaci", "engaño", "engano", "confianza"),
        ],
    },
    "06_GUIA_ANIMACION_3D.md": {
        "min_bytes": 5000,
        "groups": [
            ("lbs", "dqs", "dual quaternion", "skinning"),
            ("slerp", "cuaternión", "cuaternion"),
            ("gltf", "meshopt", "ktx2"),
            ("ik", "two-bone", "fabrik"),
            ("verlet", "spring bone", "ragdoll"),
            ("lod", "instanced", "vat"),
            ("jolt", "charactervirtual"),
        ],
    },
}


def _run_test(
    tier: int,
    name: str,
    feature: str,
    fn: Callable[[], Dict[str, Any]],
) -> TestRecord:
    t0 = time.monotonic()
    try:
        details = fn() or {}
        return TestRecord(
            tier=tier,
            name=name,
            feature=feature,
            status="PASS",
            duration_sec=round(time.monotonic() - t0, 3),
            details=details,
        )
    except Exception as exc:
        return TestRecord(
            tier=tier,
            name=name,
            feature=feature,
            status="FAIL",
            duration_sec=round(time.monotonic() - t0, 3),
            message=str(exc),
        )


def test_t1_docs_deliverables_f1_to_f6(config: E2EConfig) -> Dict[str, Any]:
    docs_dir = config.project_root / "docs"
    if not docs_dir.is_dir():
        raise AssertionError(f"Missing docs directory: {docs_dir}")

    report: Dict[str, Any] = {}
    errors: List[str] = []

    for filename in EXPECTED_DOCS:
        path = docs_dir / filename
        if not path.is_file():
            errors.append(f"Missing doc: {filename}")
            continue
        raw = path.read_text(encoding="utf-8")
        byte_len = len(raw.encode("utf-8"))
        spec = DOC_REQUIREMENTS[filename]
        if byte_len < spec["min_bytes"]:
            errors.append(f"{filename} too short: {byte_len} bytes < {spec['min_bytes']}")

        # Must contain Markdown headings and substantial Spanish text.
        headings = re.findall(r"^#{1,4}\s+.+", raw, flags=re.MULTILINE)
        if len(headings) < 4:
            errors.append(f"{filename} has too few markdown headings: {len(headings)} < 4")

        lower = raw.lower()
        for group in spec["groups"]:
            if not any(kw in lower for kw in group):
                errors.append(f"{filename} missing topic keywords: any of {group}")

        for pat in PLACEHOLDER_PATTERNS:
            m = pat.search(raw)
            if m:
                errors.append(f"{filename} contains placeholder stub {m.group(0)!r}")
                break

        # Spanish stop-word density sanity check.
        spanish_hits = sum(
            len(re.findall(rf"\b{w}\b", lower))
            for w in ("el", "la", "de", "que", "en", "los", "las", "para", "con", "por")
        )
        if spanish_hits < 30:
            errors.append(f"{filename} does not appear to be substantial Spanish prose (hits={spanish_hits})")

        report[filename] = {"bytes": byte_len, "headings": len(headings), "spanish_hits": spanish_hits}

    if errors:
        raise AssertionError("Documentation deliverables failed checks: " + " | ".join(errors))
    return report


def test_t1_readme_and_dist_sanity(config: E2EConfig) -> Dict[str, Any]:
    readme = config.project_root / "README.md"
    if not readme.is_file():
        raise AssertionError(f"Missing README.md at {readme}")
    txt = readme.read_text(encoding="utf-8")
    if len(txt.strip()) < 300:
        raise AssertionError(f"README.md unexpectedly short: {len(txt)} chars")
    lower = txt.lower()
    for doc_name in EXPECTED_DOCS:
        if doc_name.lower() not in lower:
            raise AssertionError(f"README.md does not index {doc_name}")

    dist_index = config.dist_dir / "index.html"
    if not dist_index.is_file():
        raise AssertionError(f"Missing built dist/index.html at {dist_index}")
    html = dist_index.read_text(encoding="utf-8")
    if 'lang="es"' not in html.lower() and "lang='es'" not in html.lower():
        raise AssertionError("dist/index.html is missing lang='es'")

    return {"readme_bytes": len(txt.encode("utf-8")), "dist_index_bytes": len(html.encode("utf-8"))}


def test_t1_app_boot_and_webgl2_canvas(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=False) as sess:
        page = sess.page
        lang = page.evaluate("() => document.documentElement.lang || ''")
        if not lang.lower().startswith("es"):
            raise AssertionError(f"Expected <html lang='es'>, got {lang!r}")

        gl_info = probe_webgl2_context(page)
        if not gl_info.get("hasCanvas"):
            raise AssertionError("No <canvas> element found after app boot")
        if not gl_info.get("webgl2"):
            raise AssertionError(f"Canvas does not provide WebGL2 context: {gl_info}")

        state = get_state(page)
        validate_state_contract(state)
        if state["bodyCount"] <= 0:
            raise AssertionError(f"Expected Jolt bodyCount > 0 on boot, got {state['bodyCount']}")
        if state["joltFreeMem"] <= 0:
            raise AssertionError(f"Expected joltFreeMem > 0 on boot, got {state['joltFreeMem']}")

        body_text = iter_visible_text_sample(page)
        if not has_spanish_ui_text(body_text):
            raise AssertionError(f"Spanish UI text not detected on boot screen: {body_text[:240]!r}")

        canvas_stats = assert_canvas_non_blank(page, context="boot")
        err_count = get_debug_console_error_count(page)
        if err_count != 0:
            raise AssertionError(f"window.__UMBRAL_DEBUG__.getConsoleErrorCount() == {err_count}")
        sess.errors.assert_clean("boot")

        return {
            "webgl2": gl_info,
            "canvas_stats": canvas_stats,
            "scene": state["scene"],
            "bodyCount": state["bodyCount"],
            "joltFreeMem": state["joltFreeMem"],
        }


def test_t1_start_game_flow(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=False) as sess:
        page = sess.page
        before = get_state(page)
        if before["scene"] != "start":
            raise AssertionError(f"Expected initial scene='start', got {before['scene']!r}")

        after = ensure_playing(page, timeout_ms=config.timeout(15000))
        validate_state_contract(after)
        if after["scene"] != "playing":
            raise AssertionError(f"Expected scene='playing', got {after['scene']!r}")

        # Verify HUD Spanish indicators are visible during active play.
        hud_text = iter_visible_text_sample(page).lower()
        hud_hits = [k for k in ("vida", "aguante", "energ", "corrupci", "reliquia") if k in hud_text]
        if len(hud_hits) < 2:
            raise AssertionError(f"Expected Spanish HUD indicators visible; found {hud_hits} in {hud_text[:300]!r}")

        canvas_stats = assert_canvas_non_blank(page, context="playing")
        sess.errors.assert_clean("start_game")
        return {"before_scene": before["scene"], "after_scene": after["scene"], "hud_hits": hud_hits, "canvas_stats": canvas_stats}


def test_t1_player_movement_and_jolt_physics(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        wait_frames(page, 4)

        p0 = get_state(page)
        pos0 = p0["playerPos"]
        gs0 = p0["groundState"]

        # Move forward (W)
        hold_key(page, "KeyW", duration_ms=900)
        wait_frames(page, 4)
        p_fwd = get_state(page)
        fwd_dist = dist_xz(pos0, p_fwd["playerPos"])

        # Strafe right (D)
        pos_before_strafe = p_fwd["playerPos"]
        hold_key(page, "KeyD", duration_ms=700)
        wait_frames(page, 4)
        p_strafe = get_state(page)
        strafe_dist = dist_xz(pos_before_strafe, p_strafe["playerPos"])

        # Move back (S) & left (A)
        pos_before_back = p_strafe["playerPos"]
        hold_key(page, "KeyS", duration_ms=600)
        hold_key(page, "KeyA", duration_ms=600)
        wait_frames(page, 4)
        p_back = get_state(page)
        back_dist = dist_xz(pos_before_back, p_back["playerPos"])

        # Jump (Space) and sample arc continuously to capture peak height / groundState transition.
        base_y = p_back["playerPos"][1]
        base_gs = p_back["groundState"]
        samples: List[Tuple[float, float, int]] = []

        def sample_jump() -> None:
            st = get_state(page)
            samples.append((st["playerPos"][1], st["playerVel"][1], int(st["groundState"])))

        hold_key(page, "Space", duration_ms=650, sample_fn=sample_jump, step_ms=75)
        for _ in range(5):
            page.wait_for_timeout(80)
            sample_jump()

        peak_dy = max((s[0] - base_y for s in samples), default=0.0)
        peak_vy = max((s[1] for s in samples), default=0.0)
        gs_changed = any(s[2] != int(base_gs) for s in samples)

        if fwd_dist < 0.15:
            raise AssertionError(f"Forward movement (W) barely moved player: fwd_dist={fwd_dist:.3f}m ({pos0} -> {p_fwd['playerPos']})")
        if strafe_dist < 0.10:
            raise AssertionError(f"Strafe movement (D) barely moved player: strafe_dist={strafe_dist:.3f}m")
        if back_dist < 0.10:
            raise AssertionError(f"Return movement (S/A) barely moved player: back_dist={back_dist:.3f}m")
        if not (peak_dy > 0.08 or peak_vy > 0.25 or gs_changed):
            raise AssertionError(
                f"Jump (Space) showed no vertical physics response: peak_dy={peak_dy:.3f}, "
                f"peak_vy={peak_vy:.3f}, base_gs={base_gs}, gs_changed={gs_changed}"
            )

        validate_state_contract(get_state(page))
        sess.errors.assert_clean("movement")
        return {
            "fwd_dist": round(fwd_dist, 3),
            "strafe_dist": round(strafe_dist, 3),
            "back_dist": round(back_dist, 3),
            "peak_dy": round(peak_dy, 3),
            "peak_vy": round(peak_vy, 3),
            "gs_initial": gs0,
            "gs_changed_on_jump": gs_changed,
        }


def test_t1_biome_exploration_landmarks(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        landmarks = get_landmarks(sess.page)
        if not landmarks:
            raise AssertionError("getLandmarks() returned empty list")

        biomes_seen = set()
        types_seen = set()
        for lm in landmarks:
            if not isinstance(lm, dict):
                raise AssertionError(f"Landmark entry not object: {lm!r}")
            for req in ("id", "name", "biome", "position", "radius", "type"):
                if req not in lm:
                    raise AssertionError(f"Landmark missing key {req!r}: {lm!r}")
            if not isinstance(lm["name"], str) or not lm["name"].strip():
                raise AssertionError(f"Landmark has empty name: {lm!r}")
            if isinstance(lm["position"], dict):
                pos = [lm["position"].get("x"), lm["position"].get("y"), lm["position"].get("z")]
            else:
                pos = lm["position"]
            px, py, pz = validate_vec3(pos, f"landmark[{lm['id']}].position")
            if abs(px) > 280 or abs(pz) > 280 or abs(py) > 200:
                raise AssertionError(f"Landmark {lm['id']} outside world bounds: {(px, py, pz)}")
            r = assert_finite_number(lm["radius"], f"landmark[{lm['id']}].radius")
            if r <= 0:
                raise AssertionError(f"Landmark {lm['id']} invalid radius={r}")
            biomes_seen.add(lm["biome"])
            types_seen.add(lm["type"])

        missing_biomes = [b for b in EXPECTED_BIOMES if b not in biomes_seen]
        if missing_biomes:
            raise AssertionError(f"Missing biomes in getLandmarks(): {missing_biomes} (seen={sorted(biomes_seen)})")

        missing_types = [t for t in EXPECTED_LANDMARK_TYPES if t not in types_seen]
        if missing_types:
            raise AssertionError(f"Missing landmark types: {missing_types} (seen={sorted(types_seen)})")

        sess.errors.assert_clean("landmarks")
        return {
            "count": len(landmarks),
            "biomes": sorted(biomes_seen),
            "types": sorted(types_seen),
        }


def test_t1_entities_active(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        wait_frames(sess.page, 5)
        state = get_state(sess.page)
        validate_state_contract(state)
        ec = state["entityCounts"]
        missing_groups = [k for k in ("goblins", "beasts", "ufos", "dragons") if ec[k] <= 0]
        if missing_groups:
            raise AssertionError(f"Expected all entity groups > 0, got zero for {missing_groups}: {ec}")
        if state["bodyCount"] < sum(ec.values()):
            raise AssertionError(f"Jolt bodyCount ({state['bodyCount']}) smaller than total entities ({ec})")
        sess.errors.assert_clean("entities_active")
        return {"entityCounts": ec, "bodyCount": state["bodyCount"], "aiStateSummary": state["aiStateSummary"]}


def test_t1_weapons_and_powers_switching(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        focus_canvas(page)
        wait_frames(page, 3)

        weapons_seen = {get_state(page)["activeWeapon"]}
        powers_seen = {get_state(page)["activePower"]}

        # Try standard weapon keys (1-3) and power keys (4-7, Q/E/R/F)
        for code in ("Digit1", "Digit2", "Digit3"):
            page.keyboard.press(code)
            wait_frames(page, 2)
            weapons_seen.add(get_state(page)["activeWeapon"])

        # Also attempt clicking visible Spanish weapon labels if keys didn't cycle all 3.
        if len(weapons_seen) < 3:
            for pat in (r"espada", r"b[aá]culo", r"blaster"):
                btn = find_visible_locator(page, text_patterns=(pat,), roles=("button",))
                if btn is not None:
                    btn.click()
                    wait_frames(page, 2)
                    weapons_seen.add(get_state(page)["activeWeapon"])

        for code in ("Digit4", "Digit5", "Digit6", "Digit7", "KeyQ", "KeyE", "KeyR", "KeyF"):
            page.keyboard.press(code)
            wait_frames(page, 2)
            powers_seen.add(get_state(page)["activePower"])

        if len(powers_seen) < 4:
            for pat in (r"telequinesis", r"onda\s+gravitatoria|gravitatoria", r"velo\s+de\s+ilusi[oó]n|ilusi[oó]n", r"pulso\s+r[uú]nico|pulso"):
                btn = page.locator("button.um-slot.power").filter(has_text=re.compile(pat, re.IGNORECASE)).first
                if btn.count() > 0 and btn.is_visible():
                    btn.click()
                    wait_frames(page, 2)
                    powers_seen.add(get_state(page)["activePower"])
                else:
                    role_btn = page.get_by_role("button", name=re.compile(pat, re.IGNORECASE)).first
                    if role_btn.count() > 0 and role_btn.is_visible():
                        role_btn.click()
                        wait_frames(page, 2)
                        powers_seen.add(get_state(page)["activePower"])

        if len(weapons_seen) < 3:
            raise AssertionError(f"Expected >= 3 selectable weapons, observed {sorted(weapons_seen)}")
        if len(powers_seen) < 4:
            raise AssertionError(f"Expected >= 4 selectable powers, observed {sorted(powers_seen)}")

        # Exercise weapon attack and power cast and observe resource/state reaction.
        before = get_state(page)
        focus_canvas(page)
        page.mouse.click(640, 360)
        wait_frames(page, 2)
        mid = get_state(page)
        for cast_key in ("KeyF", "KeyE", "KeyQ", "ShiftLeft"):
            page.keyboard.press(cast_key)
            wait_frames(page, 2)
        after = get_state(page)
        validate_state_contract(after)

        resource_changed = (
            abs(mid["stamina"] - before["stamina"]) > 0.01
            or abs(after["stamina"] - before["stamina"]) > 0.01
            or abs(mid["energy"] - before["energy"]) > 0.01
            or abs(after["energy"] - before["energy"]) > 0.01
            or after["manipulation"]["activeIllusion"] != before["manipulation"]["activeIllusion"]
        )
        sess.errors.assert_clean("weapons_and_powers")
        return {
            "weapons_seen": sorted(weapons_seen),
            "powers_seen": sorted(powers_seen),
            "resource_or_effect_changed": resource_changed,
            "stamina_before_after": [before["stamina"], after["stamina"]],
            "energy_before_after": [before["energy"], after["energy"]],
        }


def test_t1_codex_modal(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        if not open_codex(page, timeout_ms=config.timeout(8000)):
            raise AssertionError("Could not open Codex modal via UI button or hotkey")
        if not is_codex_visible(page):
            raise AssertionError("Codex modal reported closed immediately after opening")

        tab_specs = [
            ("lore", (r"lore|historia|gui[oó]n",)),
            ("personajes", (r"personajes|facciones",)),
            ("biomas", (r"biomas|entornos",)),
            ("bestiario", (r"bestiario|bestias",)),
            ("animacion", (r"animaci[oó]n",)),
        ]
        tab_texts: Dict[str, int] = {}
        distinct_samples = set()
        for key, patterns in tab_specs:
            tab = find_visible_locator(page, text_patterns=patterns, roles=("tab", "button"))
            if tab is None:
                continue
            tab.click()
            page.wait_for_timeout(150)
            txt = iter_visible_text_sample(page)
            tab_texts[key] = len(txt)
            distinct_samples.add(txt[:400] + str(len(txt)))

        if len(tab_texts) < 4:
            raise AssertionError(f"Expected >= 4 Codex tabs reachable, found {list(tab_texts.keys())}")
        if len(distinct_samples) < 2:
            raise AssertionError("Codex tabs did not appear to update displayed content")

        if not close_codex(page, timeout_ms=config.timeout(5000)):
            raise AssertionError("Could not close Codex modal cleanly")
        wait_frames(page, 2)
        assert_canvas_non_blank(page, context="after_codex")
        sess.errors.assert_clean("codex_modal")
        return {"tabs_found": tab_texts, "distinct_views": len(distinct_samples)}


def _toggle_ui_checkbox_or_button(page: Page, patterns: Tuple[str, ...], css_selectors: Tuple[str, ...] = ()) -> bool:
    for sel in css_selectors:
        loc = page.locator(sel)
        if loc.count() > 0:
            item = loc.first
            try:
                if item.is_visible():
                    item.click()
                    return True
            except Exception:
                pass
    # Look for label wrapping or associated checkbox/switch.
    for pat in patterns:
        regex = re.compile(pat, re.IGNORECASE)
        label_loc = page.get_by_label(regex)
        if label_loc.count() > 0:
            item = label_loc.first
            try:
                if item.is_visible():
                    item.click()
                    return True
            except Exception:
                pass
        for role in ("checkbox", "switch", "button"):
            rloc = page.get_by_role(role, name=regex)
            if rloc.count() > 0:
                item = rloc.first
                try:
                    if item.is_visible():
                        item.click()
                        return True
                except Exception:
                    pass
    return False


def test_t1_animation_lab_panel(browser: Browser, config: E2EConfig) -> Dict[str, Any]:
    with open_app_session(browser, config, start_game=True) as sess:
        page = sess.page
        if not open_anim_lab(page, timeout_ms=config.timeout(8000)):
            raise AssertionError("Could not open 3D Animation Lab panel via UI button or hotkey")
        if not is_anim_lab_visible(page):
            raise AssertionError("Animation Lab panel not visible after opening")

        bool_controls = [
            ("footIK", (r"foot\s*ik|ik\s*pies|pies\s*ik",), ("[data-testid='lab-footIK']", "[data-lab-flag='footIK']")),
            ("hitstop", (r"hitstop",), ("[data-testid='lab-hitstop']", "[data-lab-flag='hitstop']")),
            ("debugPhysics", (r"debug.*f[ií]sica|wireframe|debug\s*physics|f[ií]sica\s*debug",), ("[data-testid='lab-debugPhysics']", "[data-lab-flag='debugPhysics']")),
            ("animLOD", (r"lod",), ("[data-testid='lab-animLOD']", "[data-lab-flag='animLOD']")),
            ("ufoPID", (r"pid|ovni\s*pid",), ("[data-testid='lab-ufoPID']", "[data-lab-flag='ufoPID']")),
        ]

        ui_toggled: Dict[str, bool] = {}
        contract_verified: Dict[str, bool] = {}

        for flag, pats, sels in bool_controls:
            before_val = get_state(page)["labFlags"][flag]
            clicked = _toggle_ui_checkbox_or_button(page, pats, sels)
            wait_frames(page, 2)
            after_ui = get_state(page)["labFlags"][flag]
            ui_toggled[flag] = bool(clicked and after_ui != before_val)

            # Also verify public setLabFlag contract directly.
            target = not after_ui
            set_lab_flag(page, flag, target)
            wait_frames(page, 2)
            checked = get_state(page)["labFlags"][flag]
            if checked != target:
                raise AssertionError(f"setLabFlag({flag!r}, {target}) did not update labFlags (got {checked})")
            contract_verified[flag] = True
            # Restore initial value.
            set_lab_flag(page, flag, before_val)

        # Verify quality transitions low / medium / high.
        for q in ("low", "medium", "high"):
            set_lab_flag(page, "quality", q)
            wait_frames(page, 2)
            actual = get_state(page)["labFlags"]["quality"]
            if actual != q:
                raise AssertionError(f"quality flag failed to switch to {q!r} (got {actual!r})")

        if sum(1 for v in ui_toggled.values() if v) < 3:
            raise AssertionError(f"Expected >= 3 Animation Lab toggles working directly via UI; got {ui_toggled}")

        assert_canvas_non_blank(page, context="anim_lab")
        sess.errors.assert_clean("anim_lab")
        return {"ui_toggled": ui_toggled, "contract_verified": contract_verified}


def run_tier1(browser: Optional[Browser], config: E2EConfig) -> List[TestRecord]:
    records: List[TestRecord] = [
        _run_test(1, "t1_docs_deliverables_f1_to_f6", "F1-F6", lambda: test_t1_docs_deliverables_f1_to_f6(config)),
        _run_test(1, "t1_readme_and_dist_sanity", "F1-F6/Build", lambda: test_t1_readme_and_dist_sanity(config)),
    ]
    if browser is None:
        return records

    browser_tests = [
        ("t1_app_boot_and_webgl2_canvas", "F7/F13", test_t1_app_boot_and_webgl2_canvas),
        ("t1_start_game_flow", "F13", test_t1_start_game_flow),
        ("t1_player_movement_and_jolt_physics", "F7/F9", test_t1_player_movement_and_jolt_physics),
        ("t1_biome_exploration_landmarks", "F8", test_t1_biome_exploration_landmarks),
        ("t1_entities_active", "F10/F12", test_t1_entities_active),
        ("t1_weapons_and_powers_switching", "F11", test_t1_weapons_and_powers_switching),
        ("t1_codex_modal", "F13", test_t1_codex_modal),
        ("t1_animation_lab_panel", "F9/F10/F13", test_t1_animation_lab_panel),
    ]
    for name, feat, fn in browser_tests:
        records.append(_run_test(1, name, feat, lambda f=fn: f(browser, config)))
    return records
