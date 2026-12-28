# Project: UMBRAL NEXUS — Crónicas de la Fractura

**Proyecto:** Videojuego 3D de acción-supervivencia en mundo abierto con **Jolt Physics** (`jolt-physics@1.1.2` WASM) + **Three.js** (`0.188.0`) + **Vite** + **TypeScript**, junto con su documentación exhaustiva en español (guión narrativo, lore, personajes, biomas, bestiario, poderes, armas, IA/manipulación y guía experta de animación 3D).

- **Directorio raíz del proyecto:** `/home/antigravity/umbral-nexus/`
- **Repositorio existente intacto:** `/home/antigravity/BALV-dev/my-web` (NO modificar; aloja sitio comercial *BalvDat Studio* en GitHub Pages).
- **Idioma obligatorio:** Español (toda la documentación, narrativa, UI, HUD, códice, laboratorio 3D y nombres de biomas/entidades/poderes).
- **Referencia original:** `/home/antigravity/.agents/teamwork/ORIGINAL_REQUEST.md`

---

## Architecture

- **Stack verificado:**
  - Node.js `v22.23.5`, npm `12.2.2`, Vite `8.4.6`, TypeScript (verificar compatibilidad de `7.1.2` en scaffold o fijar `~5.8`/`~5.9` si Vite/Vitest lo requieren), Vitest `5.1.2`
  - Física real: **`jolt-physics@1.1.2`**
    - Producción/navegador: `jolt-physics/wasm-compat` (single-threaded, WASM embebido en base64 — cero problemas de MIME/COOP/COEP).
    - Tests/Debug: `jolt-physics/debug-wasm-compat` (aserciones C++ + `DebugRendererJS`).
    - NO usar `*-multithread` (`SharedArrayBuffer` y `crossOriginIsolated` son `false` en este entorno y en GitHub Pages estándar).
  - Render 3D: **`three@0.188.0`** + `@types/three@0.188.0` (geometrías, rigs jerárquicos articulados, `InstancedMesh`, shaders GLSL procedurales — Blender no está instalado).
  - Pruebas E2E: Python **`playwright` (`1.65.2`)** preinstalado (`/opt/pyenv/shims/python3`) con `PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright` (WebGL2 verificado vía SwiftShader Vulkan 1.3.0).
  - Persistencia: `localStorage` (sin credenciales Firebase).

- **Flujo de datos desacoplado:**
  ```
  src/physics/  (sin DOM ni Three.js; determinista en Node.js + browser)
       ▲
       ├── src/world/      (generador determinista de alturas/biomas compartido entre Jolt HeightField y Three.js)
       ├── src/animation/  (matemática pura: Spring Exact, Two-Bone IK, FABRIK, Combat Frames, LOD, Verlet)
       ├── src/entities/   (CharacterVirtual jugador, Duendes InstancedMesh, Bestias, Dragón, OVNI PID, Puertas Hinge)
       ├── src/ai/         (percepción CastRay, HFSM por facción, Sistema de Manipulación/Engaño/Corrupción)
       ├── src/gameplay/   (supervivencia, armas, poderes, telequinesis, inventario/crafteo, misiones)
       └── src/ui/         (HUD español, Córdice interactivo desde datos/docs, Laboratorio Animación 3D, Save/Load)
  ```

---

## Code Layout

```
/home/antigravity/umbral-nexus/
├── index.html                      # Entrypoint HTML (lang="es")
├── package.json
├── tsconfig.json
├── vite.config.ts                  # base: './', chunkSizeWarningLimit: 4096
├── README.md                       # Resumen en español, controles, ejecución, tests e índice de docs
├── docs/                           # Entregables documentales completos en español (M1)
│   ├── 01_GUION_E_HISTORIA.md      # Cosmología, línea temporal, Prólogo, 3 Actos, Epílogos y diálogos clave
│   ├── 02_PERSONAJES_Y_FACCIONES.md# Protagonista, aliados, antagonistas, clanes duendes, alienígenas, míticos
│   ├── 03_ENTORNOS_Y_BIOMAS.md     # Los 5 biomas, clima, ciclo día/noche, arquitectura física y conexiones
│   ├── 04_BESTIARIO_MAGICO.md      # Bestias mágicas, mitos, arácnidos, dragón estelar, duendes, OVNIs/mechs
│   ├── 05_PODERES_ARMAS_E_IA.md    # Poderes, armas, crafting, supervivencia, IA táctica y manipulación
│   └── 06_GUIA_ANIMACION_3D.md     # Guía experta completa de animación 3D aplicada a este RPG con Jolt
├── src/
│   ├── main.ts                     # Bootstrapping, bucle fixed-timestep + interpolación, window.__UMBRAL_DEBUG__
│   ├── physics/                    # (M2) Jolt init, capas, PhysicsWorld RAII, BodyHandleTable, ray/shape casts, debug
│   ├── world/                      # (M2) Seed/heightFn, 5 biomas, chunks HeightField+Mesh, cielo, lago plasma, zona 0G
│   ├── animation/                  # (M3) SpringMath, IKSolver (TwoBone+FABRIK), VerletSpringBone, CombatFrames, AnimLOD
│   ├── entities/                   # (M3) PlayerController (CharacterVirtual), ProceduralRigs, GoblinHorde, Beasts, Dragon, UFO, Props
│   ├── ai/                         # (M4) Perception (CastRay LOS), FactionFSM, ManipulationSystem, DialogueHooks
│   ├── gameplay/                   # (M4) SurvivalState, Weapons, Powers (Telekinesis/Gravity/Illusion/Rune), Quests, LoreData, SaveLoad
│   ├── ui/                         # (M5) StartScreen, HUD, Minimap, CodexModal, AnimLabPanel, Pause/EndScreens, Styles
│   └── content/                    # (M5/M1) Datos JSON/TS en español para Códice, diálogos y quests sincronizados con docs/
└── tests/
    ├── unit/                       # Tests Vitest (Node.js + debug-wasm-compat)
    └── e2e/                        # Suite Python Playwright Tiers 1-4 (SwiftShader WebGL2)
```

---

## Feature Inventory

Every feature from Survey & `ORIGINAL_REQUEST.md` is assigned to a milestone (none unassigned):

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F1 | Guión e Historia del Mundo | Cosmología de *La Fractura*, línea temporal, Prólogo + 3 Actos + Epílogos ramificados, escenas y diálogos en español | M1 | ORIGINAL_REQUEST §2 |
| F2 | Personajes y Facciones | Protagonista (*El Portador del Umbral*), aliados, antagonistas, clanes de duendes, emisarios Xenón, guardianes míticos y sus relaciones | M1 | ORIGINAL_REQUEST §2 |
| F3 | Entornos y Biomas | 5 biomas interconectados con causalidad ecológica/física, clima, ciclo día/noche y landmarks | M1 | ORIGINAL_REQUEST §2 |
| F4 | Bestiario Mágico y Alienígena | Bestias mágicas, leyendas, duendes, arácnidos cristalinos, lobos rúnicos, dragón-espectro, drones, mechs y OVNIs | M1 | ORIGINAL_REQUEST §2 |
| F5 | Diseño de Poderes, Armas, IA y Manipulación | Mecánicas completas de poderes, armas, supervivencia, progresión e IA táctica/manipulación psicológica y faccional | M1 | ORIGINAL_REQUEST §3 |
| F6 | Guía Experta de Animación 3D | Tratado práctico de experto en videojuegos 3D open-world/RPG (LBS/DQS, SLERP, glTF/Meshopt/KTX2, FSM/Blend Spaces, Motion Matching/Inercialización, IK/FABRIK, Spring Bones, Active Ragdolls Jolt, procedural gaits, VAT/Instancing/LOD, hoja de ruta Blender→Web) | M1 | ORIGINAL_REQUEST §4 |
| F7 | Núcleo Físico Jolt (`src/physics/`) | `jolt-physics@1.1.2` real, 7 capas, wrapper RAII sin fugas ni traps, fixed-timestep `1/60`, `HeightField`, `ArrayBodyID` streaming, `DebugOverlay`/`DebugRendererJS` | M2 | ORIGINAL_REQUEST §1 |
| F8 | Mundo Abierto 3D Multi-Bioma (`src/world/`) | Terreno continuo por chunks (5 biomas distintos), lago de plasma flotante (`ApplyBuoyancyImpulse`), zona 0G/baja-G (`mIsSensor`), monolitos flotantes, cielo día/noche, vegetación/ruinas instanciadas | M2 | ORIGINAL_REQUEST §1, §2 |
| F9 | Controlador Jugador + Animación (`src/animation/`, `src/entities/`) | `CharacterVirtual` + `ExtendedUpdate`, rig procedimental articulado, Two-Bone Foot IK (raycasts Jolt), `criticalSpringExact`, capa Verlet Spring Bones, cámara 3ª persona | M3 | ORIGINAL_REQUEST §1, §4 |
| F10 | Entidades del Mundo (`src/entities/`) | Horda de Duendes (`InstancedMesh` + Animation LOD + *squash-and-stretch*), Bestia Arácnida/Lobo Rúnico (gait por fases + IK), Dragón/Centinela Alado (aleteo asimétrico + *banking*), OVNI (PID hover + *banking* + rayo tractor que levanta cuerpos Jolt), puertas `HingeConstraint` y reliquias | M3 | ORIGINAL_REQUEST §1, §2, §4 |
| F11 | Poderes, Armas y Supervivencia (`src/gameplay/`) | Espada Rúnica (startup/active/recovery, *hitstop*, estela), Báculo Astral (proyectiles CCD), Blaster Alien (`CastRay`), Telequinesis (resorte PID sobre `BodyID`), Onda Gravitatoria, Velo de Ilusión (sigilo/señuelo), Pulso Rúnico; supervivencia (Vida, Aguante, Energía, Provisiones, Corrupción), recolección/crafteo y quests | M4 | ORIGINAL_REQUEST §1, §3 |
| F12 | IA Táctica y Manipulación (`src/ai/`) | Percepción `CastRay` LOS, HFSM por facción (emboscada/falsa rendición duendes, caza bestias, abducción OVNI), Sistema de Manipulación (Confianza, Engaño, Corrupción Mental, alianzas/traiciones, diálogos/decisiones en tiempo real) | M4 | ORIGINAL_REQUEST §3 |
| F13 | UI Español, Códice y Lab Animación 3D (`src/ui/`) | Pantalla inicio, HUD completo + brújula/minimapa, Códice interactivo (lore/personajes/biomas/bestiario/guía animación), Laboratorio 3D en vivo (Foot IK, Hitstop, Debug Física, Animation LOD, PID OVNI, Calidad Gráfica), pausa, Save/Load `localStorage` | M5 | ORIGINAL_REQUEST §1–§4 |
| F14 | Pruebas Unitarias + E2E (Tiers 1–4) + Tier 5 + Auditoría | Vitest (`debug-wasm-compat`) + Playwright Python (SwiftShader WebGL2) cubriendo todos los features F7–F13 + verificación visual + endurecimiento adversarial + auditoría forense final | E2E Track & Final | Quality Gate |

---

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Docs, Guión, Lore & Guía Animación 3D | `/home/antigravity/umbral-nexus/docs/01..06_*.md` (~28,300 palabras en español) | none | DONE |
| M2 | Scaffold, Jolt Core & Mundo Abierto 5 Biomas | `package.json`, config, `src/physics/`, `src/world/`, `tests/unit/physics*.test.ts`, `tests/unit/world*.test.ts` (14/14 pass, 48 FPS SwiftShader) | none | DONE |
| E2E | E2E Testing Track (Opaque-box Tiers 1–4) | `TEST_INFRA.md`, `tests/e2e/` (26 tests), `TEST_READY.md` | none | DONE (READY FOR M6) |
| M3 | Animación 3D, Jugador `CharacterVirtual` y Entidades | `src/animation/`, `src/entities/`, `tests/unit/animation*.test.ts`, `tests/unit/entities*.test.ts` (15 new tests, 49/49 total) | M2 | DONE |
| M4 | Poderes, Armas, Supervivencia, IA y Manipulación | `src/ai/`, `src/gameplay/`, `tests/unit/ai*.test.ts`, `tests/unit/gameplay*.test.ts` (20 new tests) | M2 | DONE |
| M5 | Integración Final, UI Española, Códice y Lab 3D | `src/ui/`, `src/content/`, `src/main.ts`, `index.html`, `README.md` final (Pass 1 & 2 Playwright verified) | M1, M2, M3, M4 | DONE |
| M6 | Final Milestone: E2E Pass (Tiers 1–4) + Tier 5 + Whole-Project Audit | 100% E2E pass (T1–T4: 26/26), R3 visual polish verified (`01..04_*.png`), adversarial challenge APPROVE, auditor forense CLEAN | M5, E2E (`TEST_READY.md`) | DONE |

---

## Critical Jolt Physics `1.1.2` Guardrails (Verified Empirically)

Every Worker touching `src/physics/` or entities MUST follow these exact rules:
1. **NO retener `BodyID`/`RVec3`/`Vec3`/`Quat` devueltos por referencia estática WebIDL:** `bi.CreateAndAddBody(...)` devuelve un slot estático reutilizado (`floor === sphere` es `true` en la siguiente llamada!). Copiar inmediatamente `new Jolt.BodyID(tmp.GetIndexAndSequenceNumber())` o guardar `uint32`. Extraer `.GetX(), .GetY(), .GetZ(), .GetW()` a `Float32Array`/objetos JS inmediatamente.
2. **`mUserData` se trunca a 32 bits (`uint32`):** Usar siempre un `entityId: number` entero denso mapeado en `Map<number, EntityRef>`.
3. **`RVec3` es float32:** Mantener el mundo dentro de `±2,000 m` (nuestro mundo abierto: `512 m × 512 m`, rango `[-256, +256]`, sobradamente preciso).
4. **`RotatedTranslatedShapeSettings` / `ScaledShapeSettings` / `OffsetCenterOfMassShapeSettings` exigen `ShapeSettings`, NO `Shape`.**
5. **`CharacterVirtual.ExtendedUpdate` NO integra gravedad ni velocidad del suelo automáticamente:** llamar `UpdateGroundVelocity()`, integrar gravedad manualmente cuando no esté `OnGround`, `SetLinearVelocity()`, y luego `ExtendedUpdate()`.
6. **`DebugRendererJS` solo existe en `jolt-physics/debug-wasm-compat`**, NO en `wasm-compat`, y NO tiene tipos en `dist/types.d.ts`. En producción usar un `DebugOverlay` compatible basado en `Jolt.ShapeGetTriangles` o wireframes Three.js sincronizados.
7. **`SkeletonMapper`, `Jolt._malloc`, `Jolt._free`, y `hair system` NO existen en `jolt-physics@1.1.2`.** Usar `ArrayBodyID` para batch streaming y Spring Bones Verlet en JS para capas/orejas/colas.
8. **NO llamar `AddForce`/`RemoveBody` dentro de `ContactListenerJS`:** encolar comandos y aplicarlos fuera de `jolt.Step()`.
9. **Orden estricto de destrucción y cero leaks:** Pre-alocar vectores scratch fuera del loop 60 Hz; destruir `bcs`/`shapeSettings` temporales tras crear el cuerpo; al destruir mundo: constraints → bodies → `CharacterVirtual` & listeners → `JoltInterface` → `JoltSettings`. Validar `sGetFreeMemory()` en tests de 500 ciclos spawn/destroy.
10. **Rendimiento SwiftShader WebGL2:** Sin hardware GPU en este entorno. Usar `InstancedMesh`, shadow maps moderados (`1024`–`2048`), `devicePixelRatio <= 2`, calidad configurable (`Baja / Media / Alta`) y `window.__UMBRAL_DEBUG__` para inspección determinista en Playwright.

---

## Interface Contracts

### `src/physics/` ↔ Resto del motor
- `Layer` enum: `NON_MOVING=0, MOVING=1, PLAYER=2, ENEMY=3, PROJECTILE=4, VEHICLE=5, SENSOR=6`
- `BroadPhaseLayer`: `BP_STATIC=0, BP_DYNAMIC=1`
- `interface PhysicsBodyHandle { readonly id: number; readonly indexAndSeq: number; readonly entityId: number; readonly layer: Layer; }`
- `class PhysicsWorld`:
  - `static create(options?: { debug?: boolean; wasmBinary?: Uint8Array; maxBodies?: number }): Promise<PhysicsWorld>`
  - `step(fixedDt: number, collisionSteps?: number): void`
  - `createHeightField(chunkKey: string, samples: Float32Array, sampleCount: number, cellSize: number, offset: Vec3Like, entityId: number): PhysicsBodyHandle`
  - `createBox/Sphere/Capsule/Cylinder/StaticMesh(...): PhysicsBodyHandle`
  - `createSensorSphere(pos: Vec3Like, radius: number, entityId: number): PhysicsBodyHandle`
  - `createHingeDoor(...): { body: PhysicsBodyHandle; constraintPtr: number }`
  - `addBodiesBatch(handles: PhysicsBodyHandle[]): void` / `removeAndDestroyBodiesBatch(handles: PhysicsBodyHandle[]): void`
  - `castRay(origin: Vec3Like, direction: Vec3Like, maxDist: number, ignoreBodyId?: number, layerMask?: number[]): RayHit | null`
  - `overlapSphere(center: Vec3Like, radius: number, layerMask?: number[]): number[]` (devuelve `entityId`s)
  - `getBodyPose(handle, outPos, outQuat): void`
  - `applyImpulse / applyForce / applyBuoyancyImpulse / setGravityFactor / moveKinematic`
  - `getFreeMemory(): number` / `getBodyCount(): number`
  - `dispose(): void`
- `FIXED_DT = 1 / 60`, `MAX_FRAME_DT = 0.1`

### `src/world/` ↔ `src/physics/`, `src/entities/`, `src/ai/`, `src/ui/`
- 5 biomas con IDs estables:
  - `'bosque_feerico'` (Centro-Oeste: ruinas antiguas, árboles bioluminiscentes, claro de inicio cerca de `(0, y, 0)`)
  - `'crater_ovni'` (Noreste: cráter del OVNI estrellado, chatarra alienígena, lago de plasma flotante con boyancia)
  - `'hueco_duendes'` (Suroeste: cavidades, hongos gigantes, campamentos y barricadas de duendes)
  - `'santuario_mitos'` (Noroeste: altar mítico, columnas rúnicas, puerta con bisagra `HingeConstraint`, dragón/centinela)
  - `'anomalia_monolitos'` (Sureste: monolitos flotantes, zona de gravedad baja/cero `mIsSensor = true`)
- `WORLD_SIZE = 512` (`[-256, +256]` en X y Z), chunks de `128 m × 128 m` (`65 × 65` samples, `cellSize = 2 m`).
- `getTerrainHeight(x: number, z: number): number` — función pura determinista idéntica para Jolt `HeightFieldShapeSettings` y mallas Three.js.
- `getBiomeAt(x: number, z: number): BiomeId` — retorna el bioma dominante y pesos de transición.
- `interface WorldLandmark { id: string; name: string; biome: BiomeId; position: Vec3Like; radius: number; type: 'spawn' | 'ufo_crash' | 'goblin_camp' | 'myth_shrine' | 'zero_g' | 'plasma_lake' | 'monolith'; }`

### `window.__UMBRAL_DEBUG__` (E2E Testing Contract)
Expuesto en `src/main.ts` (solo lectura de estado + toggles de laboratorio, sin trampas ni bypass de juego):
- `ready: boolean`
- `getState(): { scene: 'start' | 'playing' | 'paused' | 'gameover' | 'victory'; biome: string; playerPos: [number,number,number]; playerVel: [number,number,number]; groundState: number; hp: number; maxHp: number; stamina: number; energy: number; supplies: number; corruption: number; activeWeapon: string; activePower: string; score: number; relicsFound: number; totalRelics: number; bodyCount: number; joltFreeMem: number; entityCounts: { goblins: number; beasts: number; ufos: number; dragons: number }; drawCalls: number; triangles: number; fps: number; aiStateSummary: Record<string, number>; manipulation: { trust: number; deceptionAlerts: number; activeIllusion: boolean }; labFlags: { footIK: boolean; hitstop: boolean; debugPhysics: boolean; animLOD: boolean; ufoPID: boolean; quality: 'low' | 'medium' | 'high' } }`
- `getLandmarks(): WorldLandmark[]`
- `setLabFlag(flag: string, value: boolean | string): void`
- `getConsoleErrorCount(): number`

---

## Build & Test Commands

```bash
# En /home/antigravity/umbral-nexus/
npm run typecheck    # npx tsc --noEmit
npm run build        # vite build (genera dist/ con base './')
npm test             # npx vitest run (tests unitarios en Node.js con debug-wasm-compat)
# E2E (con Python Playwright preinstalado):
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py
```

---

## Key Architectural Decisions
- **2026-12-28:** Proyecto standalone en `/home/antigravity/umbral-nexus/` para proteger el sitio comercial live `BALV-dev/my-web` (GitHub Pages).
- **2026-12-28:** Single-threaded `jolt-physics/wasm-compat` en navegador + `debug-wasm-compat` en Vitest (sin COOP/COEP).
- **2026-12-28:** Entregables de narrativa y animación 3D viven tanto en `docs/01..06_*.md` como integrados de forma viva dentro del Códice y del Laboratorio de Animación 3D del juego.
