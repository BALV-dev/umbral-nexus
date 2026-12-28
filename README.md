# UMBRAL NEXUS — Crónicas de la Fractura

**UMBRAL NEXUS** es un videojuego 3D de acción y supervivencia en mundo abierto (`512 m × 512 m`) impulsado por **Jolt Physics (`1.1.2` WASM)** y **Three.js (`0.188.0`)**, completamente en español y ejecutable sin dependencias externas ni CDN.

En la **Cuenca del Umbral**, la fantasía ancestral, los clanes de duendes, el dragón-espectro estelar *Valdrik*, la fauna rúnica y las naves OVNI de la *Cohorte Xenón* conviven bajo una misma ley física: **La Resonancia del Umbral**. Cada arma, poder, criatura, engaño diplomático y mecánica de animación opera sobre simulación física real y un **Laboratorio de Animación 3D en vivo**.

---

## Documentación y Tratados (`docs/`)

El universo, las mecánicas, la IA y la ingeniería de animación 3D se documentan de forma exhaustiva en seis tratados en español (además de estar integrados de forma viva dentro del **Códice** del juego):

1. [`docs/01_GUION_E_HISTORIA.md`](./docs/01_GUION_E_HISTORIA.md) — Cosmología, equivalencias mítico↔Xenón, 4 eras, Prólogo + Actos I–III, 3 finales ramificados, misiones principales/secundarias y diálogos clave.
2. [`docs/02_PERSONAJES_Y_FACCIONES.md`](./docs/02_PERSONAJES_Y_FACCIONES.md) — 9 personajes principales, 5 facciones, matriz 5×5 de relaciones/manipulación y dinámicas de traición.
3. [`docs/03_ENTORNOS_Y_BIOMAS.md`](./docs/03_ENTORNOS_Y_BIOMAS.md) — Los 5 biomas (*Bosque Feérico*, *Cráter OVNI*, *Hueco de los Duendes*, *Santuario de los Mitos* y *Anomalía de los Monolitos*), clima, ciclo día/noche y física Jolt asociada.
4. [`docs/04_BESTIARIO_MAGICO.md`](./docs/04_BESTIARIO_MAGICO.md) — 14 criaturas (duendes, bestias rúnicas, guardianes míticos, unidades Xenón e híbridos) con comportamiento IA, física y animación 3D.
5. [`docs/05_PODERES_ARMAS_E_IA.md`](./docs/05_PODERES_ARMAS_E_IA.md) — Recursos de supervivencia, corrupción mental, frame data de armas, 4 poderes físicos, recetas de crafteo, IA táctica (`CastRay` + HFSM) y manipulación bidireccional.
6. [`docs/06_GUIA_ANIMACION_3D.md`](./docs/06_GUIA_ANIMACION_3D.md) — Tratado práctico experto de animación 3D en tiempo real (LBS/DQS, SLERP, glTF/Meshopt/KTX2, `CharacterVirtual`, Two-Bone IK, FABRIK, Verlet Spring Bones, *hitstop*, `InstancedMesh`, Animation LOD, trampas de `jolt-physics@1.1.2` y hoja de ruta Blender→Web).

---

## Arquitectura Técnica

- **Motor físico:** `jolt-physics@1.1.2`
  - Navegador / producción: `jolt-physics/wasm-compat` (single-threaded, WASM embebido — sin requerir COOP/COEP).
  - Pruebas unitarias en Node.js: `jolt-physics/debug-wasm-compat` (aserciones C++ activas).
- **Renderizado 3D:** `three@0.188.0` + `@types/three@0.188.0` (rigs jerárquicos procedimentales, `InstancedMesh`, shaders GLSL de cielo y lago de plasma).
- **Empaquetado y tipado:** `vite@8.4.6` (`base: './'`) + `typescript@7.1.2` (`strict: true`).
- **Módulos desacoplados (`src/`):**
  - `src/physics/` — Núcleo RAII Jolt (`PhysicsWorld`, 7 capas, `HeightField`, `HingeConstraint`, `castRay`, `overlapSphere`, `applyBuoyancyImpulse`, `DebugOverlay`).
  - `src/world/` — Generador determinista de alturas/biomas (`terrainMath.ts`) compartido entre Jolt y Three.js (`OpenWorld.ts`).
  - `src/animation/` — Matemática pura: `criticalSpringExact`, `solveTwoBoneIK`, `solveFABRIK`, `VerletSpringBone`, `CombatFrameMachine`, `AnimLODScheduler`.
  - `src/entities/` — Jugador `CharacterVirtual` + rig con Foot IK y capa Verlet, horda de duendes instanciada, lobos rúnicos, arácnidos cristalinos, dragón estelar *Valdrik* (cola FABRIK) y flota OVNI con hover PID y rayo tractor físico.
  - `src/ai/` — Percepción física por `castRay`, HFSM por facción y `ManipulationSystem` (confianza, sospecha, corrupción, engaño, diálogos).
  - `src/gameplay/` — `SurvivalSystem`, `WeaponsSystem` (frame data, proyectiles CCD, hitscan), `PowersSystem` (telequinesis PD, onda gravitatoria, velo de ilusión, pulso rúnico EMP), `CraftingAndQuests` y `SaveSystem` (`localStorage`).
  - `src/content/` — Base de datos del Códice (`CODEX_DATA`) sincronizada con `docs/`.
  - `src/ui/` — Interfaz española *obsidian / cian astral / oro rúnico*, minimapa Canvas 2D, Códice de 6 pestañas, Laboratorio 3D en vivo, diálogo y crafteo.

---

## Controles Completos

| Acción | Tecla / Control |
|---|---|
| Moverse | `WASD` o Flechas `↑` / `↓` |
| Rotar cámara | Arrastrar ratón (o Pointer Lock) / Flechas `←` `→` |
| Zoom cámara | Rueda del ratón |
| Saltar / Empuje 0G | `Espacio` |
| Esprintar | `Shift` |
| Agacharse / Esquivar | `Ctrl` / `Z` |
| Cambiar arma | `1` Espada Rúnica · `2` Báculo Astral · `3` Blaster Xenón |
| Atacar | `Click izquierdo` · `X` · `Enter` |
| Poder: Telequinesis | `Q` (primera pulsación agarra, segunda lanza) |
| Poder: Onda Gravitatoria | `E` |
| Poder: Velo de Ilusión | `R` |
| Poder: Pulso Rúnico (EMP) | `F` |
| Interactuar / Hablar / Recolectar | `G` |
| Consumir provisión rápida (+Vida) | `V` |
| Abrir / cerrar Códice | `C` o `Tab` |
| Abrir / cerrar Lab Animación 3D | `L` |
| Abrir / cerrar Crafteo | `K` |
| Pausa / Menú | `Esc` o `P` |

---

## Cómo Ejecutar y Probar

```bash
# Instalar dependencias
npm install

# Servidor de desarrollo
npm run dev

# Comprobación estricta de tipos TypeScript
npm run typecheck

# Compilación de producción (dist/)
npm run build

# Tests unitarios (Vitest + jolt-physics/debug-wasm-compat)
npm test

# Suite E2E Playwright (WebGL2 sobre SwiftShader)
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py
```

---

## Nota de Aislamiento

Este proyecto vive de forma completamente independiente en `/home/antigravity/umbral-nexus/`. El repositorio `/home/antigravity/BALV-dev/my-web` permanece totalmente intacto.
