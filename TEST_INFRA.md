# E2E Test Infrastructure — UMBRAL NEXUS

## 1. Test Philosophy (Opaque-Box)

The E2E suite in `tests/e2e/` is designed strictly as an **opaque-box** verification harness derived from:
- `/home/antigravity/.agents/teamwork/ORIGINAL_REQUEST.md` (verbatim user requirements)
- `/home/antigravity/umbral-nexus/PROJECT.md` (public interface contracts: UI controls in Spanish, WebGL2 canvas rendering, keyboard/mouse input, `docs/01..06_*.md` deliverables, and the read-only + lab-toggle `window.__UMBRAL_DEBUG__` contract)

The suite does **not** import internal `src/` modules, couple to private CSS class names, or rely on test-only bypasses/cheats. Every test validates real DOM elements, rendered compositor PNG pixels (pure-stdlib PNG decoding + luminance variance & RGB bucket entropy), Jolt Physics state invariants, and Spanish documentation artifacts.

### Test Design Methodology
- **Category-Partition (Tier 1):** Isolated checks covering every feature class independently (docs F1–F6, boot/WebGL2, start flow, locomotion & jump physics, 5-biome landmarks, active entities, weapons/powers switching, Codex modal, 3D Animation Lab panel, README/build sanity).
- **Boundary Value Analysis & Corner Cases (Tier 2):** Rapid/unmapped key spam, simultaneous opposing movement vectors (`W+S`, `A+D`), repeated pause/resume + Codex while paused, double-click Start idempotency, multi-viewport resizing (`1280×720 → 800×600 → 1920×1080 → 1280×720`), strict finite numeric/range invariants (`NaN`/`Infinity`, `hp ∈ [0, maxHp]`, `corruption ∈ [0, 100]`, world bounds), rapid weapon/power switching, repeated Lab flag toggle stress.
- **Pairwise Cross-Feature Combinations (Tier 3):** Concurrent movement + jump + weapon/power switch + attack; `Velo de Ilusión` stealth/illusion activation with active entities (`manipulation.activeIllusion === true`); `debugPhysics` + `footIK` toggle + Codex churn checking Jolt `bodyCount` and `joltFreeMem` stability; `localStorage` Save/Load cycle across full page reload.
- **Real-World End-to-End Workloads (Tier 4):** Full player journeys with visual captures (`01_start.png`, `02_gameplay_spawn.png`, `03_codex.png`, `04_anim_lab_debug.png`) and a sustained multi-second survival session asserting frame advancement (`fps > 0`), draw-call budget (`drawCalls < 400`), zero runtime errors, and healthy Jolt memory.

---

## 2. Feature Inventory Mapped to Tests

| Feature ID | Requirement (from `ORIGINAL_REQUEST.md` / `PROJECT.md`) | Tier(s) Covering |
|---|---|---|
| F1 | Guión e Historia del Mundo (`docs/01_GUION_E_HISTORIA.md`) | T1 (`t1_docs_deliverables_f1_to_f6`), T4 (`scenario2`) |
| F2 | Personajes y Facciones (`docs/02_PERSONAJES_Y_FACCIONES.md`) | T1 (`t1_docs_deliverables_f1_to_f6`), T4 (`scenario2`) |
| F3 | Entornos y Biomas (`docs/03_ENTORNOS_Y_BIOMAS.md`) | T1 (`t1_docs_deliverables_f1_to_f6`), T4 (`scenario2`) |
| F4 | Bestiario Mágico y Alienígena (`docs/04_BESTIARIO_MAGICO.md`) | T1 (`t1_docs_deliverables_f1_to_f6`), T4 (`scenario2`) |
| F5 | Diseño de Poderes, Armas, IA y Manipulación (`docs/05_PODERES_ARMAS_E_IA.md`) | T1 (`t1_docs_deliverables_f1_to_f6`) |
| F6 | Guía Experta de Animación 3D (`docs/06_GUIA_ANIMACION_3D.md`) | T1 (`t1_docs_deliverables_f1_to_f6`), T4 (`scenario2`) |
| F7 | Núcleo Físico Jolt (`bodyCount > 0`, `joltFreeMem > 0`, movement/gravity, finite poses, no leak spike) | T1, T2, T3, T4 |
| F8 | Mundo Abierto 3D Multi-Bioma (`getLandmarks()` covers all 5 biome IDs and landmark types) | T1, T2 |
| F9 | Controlador Jugador + Animación (`W/A/S/D` + `Space`, `footIK`, `hitstop`, `animLOD`) | T1, T2, T3, T4 |
| F10 | Entidades del Mundo (`goblins`, `beasts`, `ufos`, `dragons` counts > 0, `ufoPID`) | T1, T3, T4 |
| F11 | Poderes, Armas y Supervivencia (≥3 weapons, ≥4 powers, attack/cast, `Velo de Ilusión`, bounds) | T1, T2, T3, T4 |
| F12 | IA Táctica y Manipulación (`aiStateSummary`, `manipulation.activeIllusion`, active entities) | T1, T3 |
| F13 | UI Español, Códice, Lab Animación 3D, Pausa, Resize y Save/Load `localStorage` | T1, T2, T3, T4 |
| F14 | Calidad y Presupuesto WebGL2 (zero console/page/HTTP errors, `drawCalls < 400`, `fps > 0`, screenshots) | T1, T2, T3, T4 |

---

## 3. Environment & Execution Architecture

### Runtime Stack
- **Python:** `/opt/pyenv/shims/python3` (Python `3.12.16`)
- **Playwright:** Preinstalled Python `playwright` `1.65.2` (zero extra pip packages required; PNG decoding/entropy uses stdlib `zlib` + `struct`)
- **Browsers:** `PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright` (Chromium `1255` with bundled SwiftShader Vulkan 1.3.0; do **not** run `npx playwright install`)

### Verified Chromium SwiftShader Launch Flags
```python
SWIFTSHADER_ARGS = (
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
)
```

### Local Static HTTP Server (`tests/e2e/server.py`)
- Uses `ThreadingHTTPServer` bound strictly to `127.0.0.1:0` (OS-assigned ephemeral port — zero port collisions).
- Explicitly registers MIME types including `.wasm -> application/wasm`, `.js/.mjs -> application/javascript`, `.glb/.gltf`.
- Sends `Cache-Control: no-store, no-cache, must-revalidate` so rebuilds are always reflected immediately.
- Records HTTP `>= 400` responses for diagnostics.
- Uses a daemon server thread with guaranteed `shutdown()` + `server_close()` + `join(timeout=3.0)` inside `__exit__` so **no orphaned processes** remain after exit or failure.

### File Structure
```text
tests/e2e/
├── __init__.py          # Package marker
├── server.py            # StaticDistServer context manager for dist/
├── helpers.py           # SwiftShader args, contract validators, pure-stdlib PNG pixel analyzer, Spanish UI helpers
├── fixtures.py          # Chromium launcher & isolated PageSession fixtures
├── tier1_features.py    # Tier 1: Isolated feature coverage (10 tests)
├── tier2_boundaries.py  # Tier 2: Boundary & corner cases (8 tests)
├── tier3_pairwise.py    # Tier 3: Cross-feature pairwise combinations (4 tests)
├── tier4_scenarios.py   # Tier 4: Real-world journeys & visual screenshots (4 tests)
└── run_e2e.py           # CLI entry point supporting --tier, --all, --out-dir, --timeout-scale
```

---

## 4. Test Runner Invocation & CLI Options

```bash
# Run all 4 tiers (default)
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py --all

# Run a single tier
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py --tier 1

# Run multiple specific tiers with custom output directory
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py --tier 1 --tier 4 --out-dir tests/e2e/results

# Scale timeouts for loaded hosts (e.g. 1.5x)
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py --all --timeout-scale 1.5
```

### Options
| Flag | Default | Description |
|---|---|---|
| `--tier {1,2,3,4}` | all | Select specific tier(s); repeatable |
| `--all` | enabled if no `--tier` | Execute all 4 tiers |
| `--project-root PATH` | repo root | Override project root directory |
| `--dist-dir PATH` | `<project-root>/dist` | Override built Vite output directory |
| `--out-dir PATH` | `tests/e2e/results` | Directory for `e2e_report.json` and PNG screenshots |
| `--headed` | `false` | Launch Chromium visibly (for local debugging) |
| `--timeout-scale FLOAT` | `1.0` | Timeout multiplier (minimum `0.25`) |

---

## 5. Pass/Fail Semantics & Artifacts

- **Exit Code `0`:** Returned **only** when every executed test reports `PASS` (`failed == 0` and `total > 0`).
- **Exit Code `1`:** Returned if any test reports `FAIL` or if required `dist/index.html` is absent when browser tiers are requested (no fake passes).
- **JSON Report:** `<out-dir>/e2e_report.json` contains environment metadata, timestamps, summary counts (`total`, `passed`, `failed`, `skipped`), and per-test status, duration, error message, and telemetry details.
- **Visual Captures (Tier 4):**
  - `01_start.png` — Fresh launch Spanish start screen
  - `02_gameplay_spawn.png` — Active gameplay after first movement/attack/power
  - `03_codex.png` — Interactive Spanish Codex modal
  - `04_anim_lab_debug.png` — Animation Lab open with `debugPhysics` wireframe enabled

### Known Non-Deterministic Variances
Under CPU-bound SwiftShader WebGL2 rendering:
- Exact `fps`, `drawCalls` micro-variations, and frame deltas vary across runs (suite checks `fps > 0` and `drawCalls < 400`).
- Exact `playerPos` displacement depends on frame timing during key holds (suite checks realistic minimum displacement thresholds and finite world bounds).
- Exact `joltFreeMem` varies slightly with dynamic bodies/allocations (suite checks `> 0` and no drop below `50%` of baseline during churn).
- Exact AI entity positions shift dynamically during patrol/combat.

---

## 6. Tier Breakdown & Minimum Coverage Thresholds

| Tier | Focus | Tests | Minimum Pass Threshold for M6 Gate |
|---|---|---:|---|
| Tier 1 | Feature Coverage (F1–F13 isolated + docs/build sanity) | 10 | 10/10 (100%) |
| Tier 2 | Boundary & Corner Cases (input, pause, resize, invariants, toggles) | 8 | 8/8 (100%) |
| Tier 3 | Cross-Feature Pairwise (combos, illusion, debug/codex churn, Save/Load) | 4 | 4/4 (100%) |
| Tier 4 | Real-World Scenarios & Screenshots (journeys + sustained play) | 4 | 4/4 (100%) |
| **Total** | **Full Opaque-Box E2E Suite** | **26** | **26/26 (100%)** |
