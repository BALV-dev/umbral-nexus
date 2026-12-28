# TEST_READY — UMBRAL NEXUS E2E Suite

> **Status:** AUTHORED & STATICALLY VERIFIED (awaiting **M5** build integration for full runtime execution in **M6 — Final Milestone**).
> No runtime pass is claimed prior to executing against the integrated `dist/` build in M6.

## Test Runner Command

```bash
# En /home/antigravity/umbral-nexus/
npm run build
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py --all --out-dir tests/e2e/results
```

Run an individual tier:

```bash
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py --tier 1
```

## Coverage Summary

| Tier | Scope | Test Count | Current Status | Notes |
|---|---|---:|---|---|
| Tier 1 | Isolated Feature Coverage (F1–F13 + README/dist) | 10 | READY (syntax + imports verified) | Full run in M6 after M5 |
| Tier 2 | Boundary & Corner Cases | 8 | READY (syntax + imports verified) | Full run in M6 after M5 |
| Tier 3 | Cross-Feature Combinations (Pairwise) | 4 | READY (syntax + imports verified) | Full run in M6 after M5 |
| Tier 4 | Real-World Scenarios & Screenshots | 4 | READY (syntax + imports verified) | Produces `01..04_*.png` in M6 |
| **Total** | **Opaque-Box Playwright E2E (SwiftShader WebGL2)** | **26** | **READY FOR M6** | **0 fake passes; exit 1 on missing `dist/`** |

## Feature Checklist

| ID | Feature | E2E Test(s) | Status |
|---|---|---|---|
| F1 | Guión e Historia del Mundo (`docs/01_GUION_E_HISTORIA.md`) | `t1_docs_deliverables_f1_to_f6`, `t4_scenario2_codex_deep_dive` | TESTED_IN_SUITE |
| F2 | Personajes y Facciones (`docs/02_PERSONAJES_Y_FACCIONES.md`) | `t1_docs_deliverables_f1_to_f6`, `t4_scenario2_codex_deep_dive` | TESTED_IN_SUITE |
| F3 | Entornos y Biomas (`docs/03_ENTORNOS_Y_BIOMAS.md`) | `t1_docs_deliverables_f1_to_f6`, `t4_scenario2_codex_deep_dive` | TESTED_IN_SUITE |
| F4 | Bestiario Mágico (`docs/04_BESTIARIO_MAGICO.md`) | `t1_docs_deliverables_f1_to_f6`, `t4_scenario2_codex_deep_dive` | TESTED_IN_SUITE |
| F5 | Poderes, Armas, IA y Manipulación (`docs/05_PODERES_ARMAS_E_IA.md`) | `t1_docs_deliverables_f1_to_f6` | TESTED_IN_SUITE |
| F6 | Guía Experta de Animación 3D (`docs/06_GUIA_ANIMACION_3D.md`) | `t1_docs_deliverables_f1_to_f6`, `t4_scenario2_codex_deep_dive` | TESTED_IN_SUITE |
| F7 | Núcleo Físico Jolt (`bodyCount`, `joltFreeMem`, gravity/jump, finite poses) | `t1_app_boot_and_webgl2_canvas`, `t1_player_movement_and_jolt_physics`, `t2_numeric_invariants_and_bounds`, `t3_debug_physics_footik_codex_churn`, `t4_scenario4_sustained_survival_session` | TESTED_IN_SUITE |
| F8 | Mundo Abierto 5 Biomas (`getLandmarks()` covers all 5 biome IDs & types) | `t1_biome_exploration_landmarks` | TESTED_IN_SUITE |
| F9 | Controlador Jugador + Animación (`W/A/S/D`, `Space`, Lab flags) | `t1_player_movement_and_jolt_physics`, `t1_animation_lab_panel`, `t2_opposite_movement_keys`, `t3_move_jump_switch_attack_combo`, `t4_scenario3_animation_lab_engineering_inspection` | TESTED_IN_SUITE |
| F10 | Entidades del Mundo (`goblins`, `beasts`, `ufos`, `dragons` active) | `t1_entities_active`, `t3_veil_of_illusion_with_active_entities`, `t4_scenario3_animation_lab_engineering_inspection` | TESTED_IN_SUITE |
| F11 | Poderes, Armas y Supervivencia (≥3 weapons, ≥4 powers, resources, bounds) | `t1_weapons_and_powers_switching`, `t2_rapid_weapon_power_switching`, `t3_move_jump_switch_attack_combo`, `t3_veil_of_illusion_with_active_entities` | TESTED_IN_SUITE |
| F12 | IA Táctica y Manipulación (`aiStateSummary`, `activeIllusion`) | `t1_entities_active`, `t3_veil_of_illusion_with_active_entities` | TESTED_IN_SUITE |
| F13 | UI Español, Códice, Lab 3D, Pausa, Resize y Save/Load `localStorage` | `t1_start_game_flow`, `t1_codex_modal`, `t1_animation_lab_panel`, `t2_pause_resume_and_codex_while_paused`, `t2_double_click_start_idempotent`, `t2_viewport_resize_resilience`, `t3_save_load_localstorage_persistence`, `t4_scenario1..3` | TESTED_IN_SUITE |
| F14 | Calidad WebGL2, Sin Errores y Rendimiento SwiftShader | `t1_app_boot_and_webgl2_canvas`, `t4_scenario4_sustained_survival_session` | TESTED_IN_SUITE |

## Static Verification Completed (Pre-M5)
- `/opt/pyenv/shims/python3 -m py_compile tests/e2e/*.py` — **PASSED** (exit `0`).
- `/opt/pyenv/shims/python3 tests/e2e/run_e2e.py --help` — **PASSED** (exit `0`).
- Smoke tests (`StaticDistServer`, pure-stdlib PNG decoder/entropy/diff, `validate_state_contract`, module imports) — **PASSED** (`SERVER_SMOKE_OK`, `PNG_SMOKE_OK`, `CONTRACT_VALIDATOR_SMOKE_OK`, `IMPORTS_OK`, zero lingering server thread).
- Dry-run `run_e2e.py --tier 1 --dist-dir <nonexistent>` — **PASSED** honest-failure contract (`MISSING_DIST_EXIT_CODE=1`, valid `e2e_report.json` generated, real missing doc `04_BESTIARIO_MAGICO.md` & `README.md` reported).
- `TEST_INFRA.md` authored covering philosophy, feature map, SwiftShader flags, CLI, exit codes, and coverage thresholds.
