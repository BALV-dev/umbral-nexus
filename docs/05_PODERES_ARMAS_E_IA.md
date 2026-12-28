# 05 — Diseño de Poderes, Armas, Supervivencia, IA Táctica y Manipulación

> **Proyecto:** *UMBRAL NEXUS — Crónicas de la Fractura*  
> **Módulos asociados:** `src/gameplay/`, `src/ai/`, `src/physics/`, `src/entities/`, `src/world/`  
> **Motor físico real:** `jolt-physics@1.1.2` (WASM single-thread `wasm-compat` en navegador; `debug-wasm-compat` en pruebas Vitest)  
> **Contrato de referencia:** [`PROJECT.md`](../PROJECT.md)

Este documento constituye la especificación técnica y de diseño sistémico para el **bucle de supervivencia**, el **arsenal**, los **poderes físicos**, el **crafteo/progresión**, la **arquitectura de Inteligencia Artificial (IA) táctica** y el **sistema de manipulación psicológica y faccional** de *UMBRAL NEXUS*. Cada regla está diseñada para ejecutarse de forma determinista sobre **Jolt Physics real**, acoplándose sin fricción al estado del mundo abierto (`512 m × 512 m`, 5 biomas) y a los contratos de telemetría `window.__UMBRAL_DEBUG__`.

---

## 1. Arquitectura Sistémica e Integración con Jolt Physics

En *UMBRAL NEXUS*, el combate, los poderes y la IA no operan con "trucos" visuales desconectados de la física: comparten una única fuente de verdad espacial dentro de `src/physics/` (sin DOM ni Three.js, ejecutable de forma determinista tanto en navegador como en Node.js con Vitest).

```text
  ┌─────────────────────────────────────────────────────────────────────┐
  │                       Bucle Fijo (FIXED_DT = 1/60 s)                │
  ├─────────────────────────────────────────────────────────────────────┤
  │  Input Jugador ──► src/gameplay/ (Supervivencia, Armas, Poderes)    │
  │                          │                  │                       │
  │                          ▼                  ▼                       │
  │                   Cola de Comandos    Eventos Perceptivos           │
  │                   (Impulsos/Rays)     (Ruido/Daño/Ilusión)          │
  │                          │                  │                       │
  │                          ▼                  ▼                       │
  │  src/physics/ ◄── PhysicsWorld.step()   src/ai/                     │
  │  (Jolt WASM)      - ContactListenerJS   - Perception (CastRay LOS)  │
  │   7 capas         - Sensors (0G, aggro) - FactionFSM + Utility AI   │
  │                   - CastRay / Overlap   - ManipulationSystem        │
  │                          │                  │                       │
  │                          └────────┬─────────┘                       │
  │                                   ▼                                 │
  │                   src/entities/ + src/ui/ (HUD / Códice / Lab 3D)   │
  └─────────────────────────────────────────────────────────────────────┘
```

### Reglas de oro heredadas de `jolt-physics@1.1.2`
1. **Nunca mutar física dentro de `ContactListenerJS`:** los impactos de espada, proyectiles o sensores encolan eventos (`CombatEventQueue`) que se procesan **después** de `jolt.Step(FIXED_DT, 1)`.
2. **Identificadores seguros (`uint32`):** `mUserData` en `jolt-physics@1.1.2` trunca a 32 bits sin signo. Todas las armas, poderes y consultas de IA usan un `entityId: number` entero denso mapeado en `Map<number, EntityRef>`, nunca punteros JS ni strings.
3. **Copia inmediata de valores WebIDL:** los resultados de `CreateAndAddBody`, `GetPosition` o `CastRay` viven en slots estáticos reutilizables; siempre se extraen `id` (`GetIndexAndSequenceNumber()`), posición y normal a estructuras planas JS / `Float32Array`.

### Uso de las 7 capas de colisión canónicas en Gameplay e IA

| Capa (`Layer`) | ID | BroadPhase | Rol en Armas, Poderes e IA |
| :--- | :---: | :---: | :--- |
| `NON_MOVING` | `0` | `BP_STATIC` | Terreno (`HeightField`), ruinas, monolitos estáticos; bloquea `CastRay` de línea de visión (LOS) y hace rebotar proyectiles del Báculo Astral. |
| `MOVING` | `1` | `BP_DYNAMIC` | Rocas, barriles explosivos, escombros, ragdolls; manipulables por Telequinesis Gravitatoria y rayo tractor de OVNIs. |
| `PLAYER` | `2` | `BP_DYNAMIC` | Cuerpo interno del `CharacterVirtual` del jugador; excluido como auto-impacto en `CastRay` de armas y cámara. |
| `ENEMY` | `3` | `BP_DYNAMIC` | Duendes, bestias mágicas, guardias; blanco de ataques, empuje radial y consultas de amenaza inter-faccional. |
| `PROJECTILE` | `4` | `BP_DYNAMIC` | Orbes del Báculo Astral con CCD **`EMotionQuality_LinearCast`**; evita *tunneling* a alta velocidad. |
| `VEHICLE` | `5` | `BP_DYNAMIC` | OVNIs, drones pesados y plataformas móviles; afectados por `Pulso Rúnico` (desestabilización de PID hover). |
| `SENSOR` | `6` | `BP_DYNAMIC` | Burbujas de baja gravedad, zonas 0G (`anomalia_monolitos`), radios de alerta/oído de la IA y trampas (`mIsSensor = true`). **Excluida de `NON_MOVING`** para evitar miles de contactos inútiles con el terreno. |

---

## 2. Bucle de Supervivencia Integrado

El jugador encarna a *El Portador del Umbral* en un mundo abierto donde sobrevivir no consiste únicamente en evitar golpes, sino en **gestionar cinco recursos acoplados** que reflejan la tensión entre biología humana, magia antigua y tecnología alienígena.

```text
          ┌──────────────┐     gasta     ┌──────────────┐
          │ PROVISIONES  ├──────────────►│    VIDA      │
          │  (supplies)  │   (curación)  │  (hp/maxHp)  │
          └──────┬───────┘               └──────▲───────┘
                 │                              │ daño / colapso
                 │ sostiene                     │ (Corrupción >= 95)
          ┌──────▼───────┐     exige     ┌──────┴───────┐
          │   AGUANTE    │◄──────────────│   COMBATE    │
          │  (stamina)   │ melee/parry/  │  (armas)     │
          └──────▲───────┘   esquiva     └──────┬───────┘
                 │                              │ sinergia
                 │ canaliza                     ▼
          ┌──────┴───────┐   alimenta    ┌──────────────┐
          │   ENERGÍA    │◄──────────────│  CORRUPCIÓN  │
          │  DEL UMBRAL  │ -costo poder  │    MENTAL    │
          │   (energy)   │ +potencia     │ (corruption) │
          └──────────────┘               └──────────────┘
```

### 2.1 Especificación de los 5 recursos

| Recurso (`HUD` / estado) | Rango inicial | Regeneración base | Consumo principal | Estado crítico / Penalización |
| :--- | :---: | :--- | :--- | :--- |
| **Vida** (`hp` / `maxHp`) | `100 / 100` | `0 / s` (solo por Provisiones, altares o reliquias) | Daño físico, plasma, caídas (`vy < -14 m/s`), drenaje en Corrupción extrema | `hp <= 0` → `scene = 'gameover'` (activación de ragdoll/disolución rúnica). |
| **Aguante** (`stamina`) | `100 / 100` | `+24 / s` tras `0.75 s` de pausa (`+10 / s` en guardia) | *Sprint* (`-14 / s`), esquiva (`-22`), combos espada (`-12` a `-24`), *parry* (`-10`) | `stamina == 0` → **Agotamiento** (`1.8 s` sin *sprint*, regeneración `-40%`). |
| **Energía / Maná del Umbral** (`energy`) | `100 / 100` | `+9 / s` (`+16 / s` en `anomalia_monolitos` o cerca de reliquias) | Báculo Astral (`-10` a `-26`), 4 poderes físicos (`-18` a `-40`), sostenimiento de `Velo de Ilusión` (`-7 / s`) | `energy < costo` → bloqueo de lanzamiento + *feedback* acústico/HUD de resonancia vacía. |
| **Provisiones / Suministros** (`supplies`) | `60 / 100` | `0` (solo exploración, botín, caza y trueque) | Decaimiento de expedición (`-0.35 / s` base, `-0.65 / s` al esprintar), ración de emergencia (`-15 supplies` → `+35 hp` y `+40 stamina`), sobornos/crafteo | `supplies < 15` → regeneración de Aguante reducida al `65%`. En `0`, drenaje suave de Vida (`-1.0 hp / s`) fuera de zonas seguras. |
| **Corrupción Mental** (`corruption`) | `0 / 100` | `-0.8 / s` solo dentro de `santuario_mitos` o con infusión feérica | Poderes alienígenas/del Umbral, abuso de `Velo de Ilusión`, exposición al lago de plasma (`crater_ovni`), rayos de escaneo OVNI y ofertas envenenadas | Ver tabla de bandas **Riesgo-Recompensa** (§2.2). |

### 2.2 Corrupción Mental: Mecánica de Riesgo-Recompensa

La **Corrupción Mental** no es una barra de castigo plana; es un **dial táctico voluntario** que transforma cómo juegas y cómo reacciona el mundo ante ti:

| Banda | Rango | Beneficios (Recompensa) | Penalizaciones y Riesgos Psicológicos | Reacción de la IA y Facciones |
| :--- | :---: | :--- | :--- | :--- |
| **Lúcido** | `0 – 24` | Regeneración normal de Aguante; sin distorsiones; diálogo claro. | Poder psiónico y daño astral base (`1.0×`). | `Sospecha` base (`0`); las ofertas envenenadas son más difíciles de justificar por la IA. |
| **Resonante** | `25 – 49` | **`+15%` daño** con poderes y Báculo Astral; **`-10%` costo** de Energía; destello sutil sobre reliquias cercanas (`< 35 m`). | Micro-vibración en la retícula al usar `Blaster Xenón` en exceso. | OVNIs amplían su radio de escaneo `+15%`; aliados feéricos advierten del brillo en tus ojos. |
| **Fracturado** | `50 – 74` | **`+30%` daño** psiónico/alienígena; **`-20%` costo** de Energía; **Visión de Grieta** que revela señuelos y duendes escondidos a través del follaje (`< 22 m`). | Distorsiones cromáticas periódicas; ecos auditivos falsos (pueden simular pasos enemigos a la espalda). | **`+20 Sospecha` pasiva** con facciones aliadas; emisarios Xenón y chamanes duende intentan **manipularte con ofertas envenenadas** y falsas coordenadas. |
| **Umbralizado** | `75 – 94` | **`+50%` daño** en poderes; **`-30%` costo** de Energía; la Onda Gravitatoria amplía radio `+25%`. | Aparición de **sombras alucinatorias** (sin collider físico Jolt, pero disparan alertas visuales falsas que consumen Aguante si esquivas por reflejo). | Los pactos pacíficos se rompen con facilidad; bestias rúnicas se tornan agresivas por olor psiónico; **+35% riesgo de traición** en falsas alianzas. |
| **Colapso Psiónico** | `95 – 100` | Sobrecarga extrema (`+65%` daño durante una ventana breve). | Drenaje continuo de **`-3.5 hp / s`**; cámara con aberración intensa; pérdida temporal de control (`1.2 s`) si recibe un impacto mental. | Toda la facción OVNI entra en estado `Abduct` prioritario para "extraer el huésped resonante". |

**Métodos de purificación (control del jugador):**
- Permanecer en el círculo central de **`santuario_mitos`** (`-6.0 / s`).
- Consumir **Elixir de Rocío Feérico** (crafteado con recursos de `bosque_feerico`: `-35 corruption`).
- Ejecutar un **Pulso Rúnico** sin enemigos cerca mientras se sostiene una reliquia purificadora (`-15 corruption`).

### 2.3 Contrato TypeScript (`src/gameplay/SurvivalState.ts`)

```ts
export type CorruptionBand = 'lucido' | 'resonante' | 'fracturado' | 'umbralizado' | 'colapso';

export interface SurvivalState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  staminaRegenDelay: number;     // segundos restantes antes de regenerar (0.75 s)
  exhaustedTimer: number;        // > 0 si stamina llegó a 0
  energy: number;
  maxEnergy: number;
  supplies: number;              // 0..100
  corruption: number;            // 0..100
  corruptionBand: CorruptionBand;
  heatLevel: number;             // 0..100 (compartido con Blaster Xenón)
  overheated: boolean;
}

export function getCorruptionModifiers(corruption: number): {
  band: CorruptionBand;
  powerDamageMult: number;
  energyCostMult: number;
  suspicionPenalty: number;
  canDetectIllusions: boolean;
  hallucinationChance: number;
} {
  if (corruption >= 95) {
    return { band: 'colapso', powerDamageMult: 1.65, energyCostMult: 0.65, suspicionPenalty: 40, canDetectIllusions: true, hallucinationChance: 0.45 };
  }
  if (corruption >= 75) {
    return { band: 'umbralizado', powerDamageMult: 1.5, energyCostMult: 0.7, suspicionPenalty: 30, canDetectIllusions: true, hallucinationChance: 0.25 };
  }
  if (corruption >= 50) {
    return { band: 'fracturado', powerDamageMult: 1.3, energyCostMult: 0.8, suspicionPenalty: 20, canDetectIllusions: true, hallucinationChance: 0.1 };
  }
  if (corruption >= 25) {
    return { band: 'resonante', powerDamageMult: 1.15, energyCostMult: 0.9, suspicionPenalty: 5, canDetectIllusions: false, hallucinationChance: 0.0 };
  }
  return { band: 'lucido', powerDamageMult: 1.0, energyCostMult: 1.0, suspicionPenalty: 0, canDetectIllusions: false, hallucinationChance: 0.0 };
}
```

---

## 3. Sistema de Armas (Frame Data, Física Jolt y Sinergias)

Todas las armas utilizan una definición **externa en JSON/TS** (nunca tiempos hardcodeados dentro de clases de entidad) medida en **frames a `60 Hz`** (`1 frame = 16.67 ms`) siguiendo la estructura clásica de juegos de acción:

- **`startup` (Anticipación):** *telegraph* visual y sonoro; el arma aún no inflige daño. Permite cancelación defensiva en los primeros frames si el jugador pulsa esquiva o *parry*.
- **`active` (Activa):** la hitbox Jolt o consulta espacial (`overlapSphere`, `CastShape`, `CastRay`, proyectil CCD) se evalúa en cada *fixed tick*, aplicando daño **una sola vez por objetivo** (`hitEntitySet`).
- **`recovery` (Recuperación):** el arma retorna a guardia; incluye una ventana final (`cancelWindow`) para encadenar el siguiente golpe del combo, cambiar de arma o esquivar.

### 3.1 Tabla Maestra de Frame Data (`60 Hz`) y Física Jolt

| Arma / Movimiento | `startup` | `active` | `recovery` | Costo | Alcance / Velocidad | Hitbox / Consulta Jolt | *Hitstop* | *Knockback* / Efecto |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- | :---: | :--- |
| **Espada Rúnica — Corte 1** | `7 f` (117 ms) | `6 f` (100 ms) | `12 f` (200 ms) | `12` Aguante | `2.8 m`, arco `120°` | Barrido `overlapSphere` + filtro ángulo frontal (`ENEMY`/`MOVING`) | `3 f` (50 ms) | `applyImpulse` `4.5 N·s/kg` horizontal |
| **Espada Rúnica — Corte 2** | `6 f` (100 ms) | `6 f` (100 ms) | `13 f` (217 ms) | `14` Aguante | `2.9 m`, arco `135°` | Igual + verificación LOS corta | `3 f` (50 ms) | `5.0 N·s/kg` lateral cruzado |
| **Espada Rúnica — Tajo Final (3)** | `12 f` (200 ms) | `8 f` (133 ms) | `18 f` (300 ms) | `22` Aguante | `3.3 m`, arco `160°` | `overlapSphere` `r=1.8 m` desplazado `+1.7 m` | `6 f` (100 ms) | `9.5 N·s/kg` + elevación vertical `2.8` |
| **Espada Rúnica — *Parry* Perfecto** | `3 f` (50 ms) | `9 f` (150 ms) | `14 f` (233 ms) | `10` Aguante | Radio `2.2 m` frontal | Intercepta evento de ataque enemigo / proyectil | **`8 f` (133 ms)** | Desvía daño, aplica `Stagger` (`1.6 s`) y refleja proyectiles |
| **Báculo Astral — Virote Arcano** | `8 f` (133 ms) | N/A (proyectil) | `12 f` (200 ms) | `10` Energía | `38 m/s`, alcance `60 m` | Cuerpo `PROJECTILE` con **`EMotionQuality_LinearCast`** (CCD) | `2 f` (33 ms) | `2.8 N·s/kg` + **1 rebote rúnico** |
| **Báculo Astral — Orbe Cargado** | `22 f` (367 ms) | N/A (proyectil) | `18 f` (300 ms) | `26` Energía | `26 m/s`, alcance `55 m`, radio `0.55 m` | Esfera CCD + detonación `overlapSphere` `r=3.2 m` | `5 f` (83 ms) | `8.0 N·s/kg` + **2 rebotes rúnicos** (`+20%` daño/rebote) |
| **Blaster Xenón — Pulso Hitscan** | `4 f` (67 ms) | `2 f` (33 ms) | `7 f` (117 ms) | `+14` Calor | `85 m` instantáneo | **`NarrowPhaseQuery.CastRay`** + `ClosestHitCollector` | `2 f` (33 ms) | `2.2 N·s/kg`, perfora escudos energéticos (`1.4×`) |
| **Blaster Xenón — Haz Sobrecarga** | `16 f` (267 ms) | `18 f` (300 ms) | `20 f` (333 ms) | `+48` Calor | `70 m` haz continuo | `CastRay` por tick (`6 ticks` efectivos) | `4 f` (67 ms) | `3.5 N·s/kg/tick`, ignora 30% blindaje de mechs |

### 3.2 Detalles de diseño y sinergias por arma

#### 1. Espada Rúnica del Umbral (*Cuerpo a cuerpo*)
- **Identidad visual y física:** hoja metálica grabada con runas cian/ámbar que brillan más según el nivel de `Corrupción`. En fase `active`, genera una **cinta de estela (*slash arc ribbon*)** con desvanecimiento UV y chispas en el punto de contacto real.
- **Mecánica de *Parry* y *Hitstop*:** si el impacto entra en la ventana de `9 frames`, se congela `AnimationMixer.timeScale` y la simulación local de atacante/víctima durante **`8 frames` (133 ms)** con micro-vibración visual (`±2–4 cm` solo en la malla, jamás en el collider Jolt). El enemigo queda abierto a un contraataque crítico (`2.0×`).
- **Sinergia clave:** tras aplicar **Pulso Rúnico**, los escudos alienígenas colapsan y el tercer tajo genera *active ragdoll* (`DriveToPoseUsingMotors`) o lanzamiento violento en duendes.
- **Mejoras (T1 → T3):**
  - **T1 (Base — Hierro del Claro):** `22 / 24 / 38` daño, `9 f` ventana de parry.
  - **T2 (Rúnica Templada):** `+25%` daño, arco `+15°`, el *parry* restaura `+12` Energía.
  - **T3 (Filo de la Fractura):** `+50%` daño, el tajo final proyecta una onda de `4.5 m` que empuja cuerpos `MOVING`.

#### 2. Báculo Astral (*Proyectiles con CCD y Rebote Rúnico*)
- **Por qué CCD (`EMotionQuality_LinearCast`) es obligatorio:** un virote a `38 m/s` avanza `0.633 m` en un único paso de `1/60 s`, suficiente para atravesar un duende delgado o una puerta fina si usa detección discreta. Con `EMotionQuality_LinearCast` en la capa `PROJECTILE=4`, Jolt barre el trayecto completo sin *tunneling*.
- **Matemática del Rebote Rúnico:** cuando el proyectil colisiona con una superficie `NON_MOVING` o `MOVING` y le quedan `bouncesLeft > 0`, el evento encolado refleja la velocidad respecto a la normal de impacto $\mathbf{n}$:
  $$\mathbf{v}' = \mathbf{v} - 2(\mathbf{v} \cdot \mathbf{n})\mathbf{n}$$
  Se incrementa el multiplicador de daño (`+20%` por rebote) y se orienta sutilmente (`12°` máx. de *magnetismo rúnico*) si existe un enemigo visible dentro del cono reflejado.
- **Sinergia clave:** en `hueco_duendes` o pasillos de `santuario_mitos`, el jugador puede rebotar un Orbe Cargado tras un escudo o columna para golpear a duendes emboscados. Dentro de una burbuja de baja gravedad de **Onda Gravitatoria**, el proyectil no cae por gravedad y aumenta su alcance efectivo.
- **Mejoras (T1 → T3):**
  - **T1 (Rama del Umbral):** `18` / `44` daño, `1` rebote.
  - **T2 (Núcleo Astral):** `24` / `58` daño, `2` rebotes, velocidad `+20%`.
  - **T3 (Conjunción Estelar):** `30` / `72` daño, `3` rebotes, el Orbe aplica micro-gravedad (`0.4 s`) a los afectados.

#### 3. Blaster Xenón (*Hitscan / Haz de Plasma y Control Térmico*)
- **Implementación Jolt:** dispara un rayo mediante `NarrowPhaseQuery.CastRay` usando `CastRayClosestHitCollisionCollector`, filtrando el `BodyID` del jugador y cuerpos `SENSOR`. El punto de impacto alimenta un haz visual de cilindro/billboard aditivo y partículas de plasma durante `80–120 ms`.
- **Gestión de Calor / Recarga Activa (*Venting*):**
  - El calor sube con cada disparo (`+14` pulso / `+48` haz) y se disipa a `-22 / s` tras `0.45 s` sin disparar.
  - Al llegar a `100`, entra en **Sobrecalentamiento (`overheated = true`)**: bloqueo térmico de `2.4 s`.
  - **Recarga activa (*R*):** pulsar la tecla de enfriamiento cuando la barra cruza la franja óptima (`55–80%` durante la purga) disipa `-55` de calor instantáneamente y otorga `+15%` de daño en los próximos 3 disparos.
- **Sinergia clave:** óptimo contra drones, mechs y el blindaje inferior del OVNI tras romper su estabilidad con **Pulso Rúnico**; además, su disparo instantáneo hace detonar barriles volátiles de `crater_ovni` antes de que los duendes alcancen al jugador.
- **Mejoras (T1 → T3):**
  - **T1 (Célula Recuperada):** `16` daño pulso / `9/tick` haz, disipación `-22 / s`.
  - **T2 (Radiador Criogénico):** `22` daño pulso / `13/tick` haz, `+30%` disipación.
  - **T3 (Emisor de Singularidad):** `28` daño pulso / `17/tick` haz, el rayo atraviesa el primer escudo desplegado y puede encender chatarra alienígena.

### 3.3 Esquema de Datos (`src/gameplay/Weapons.ts`)

```ts
export type WeaponId = 'espada_runica' | 'baculo_astral' | 'blaster_xenon';

export interface AttackPhaseData {
  id: string;
  startupFrames: number;     // a 60 Hz
  activeFrames: number;
  recoveryFrames: number;
  cancelWindowStart: number; // frame relativo dentro de recovery
  staminaCost: number;
  energyCost: number;
  heatCost: number;
  corruptionGain: number;
  damage: number;
  knockbackImpulse: number;  // N·s/kg
  hitstopFrames: number;     // congelación de impacto (Sakurai)
  queryType: 'melee_arc' | 'ccd_projectile' | 'ray_hitscan';
  range: number;
  arcDeg?: number;
  maxBounces?: number;
  noiseRadius: number;       // alimenta percepción auditiva de src/ai/
}

export interface WeaponDefinition {
  id: WeaponId;
  name: string;
  tier: 1 | 2 | 3;
  description: string;
  attacks: Record<string, AttackPhaseData>;
}
```

---

## 4. Sistema de Poderes Físicos y Combos

Los cuatro poderes del Portador del Umbral operan sobre **cuerpos rígidos, impulsos, sensores y rayos reales de Jolt**. Todos escalan su potencia con la banda de `Corrupción Mental` (§2.2) y consumen `energy` respetando un enfriamiento (*cooldown*) independiente.

### 4.1 Especificación de los 4 Poderes

| Poder | Costo `energy` | Enfriamiento | Ganancia `corruption` | Mecanismo Jolt Physics (`src/physics/`) | Radio / Alcance | Efecto Táctico Principal |
| :--- | :---: | :---: | :---: | :--- | :---: | :--- |
| **1. Telequinesis Gravitatoria** | `18` inicial + `6 / s` sosteniendo | `1.5 s` tras soltar | `+2 / s` (objetos) · `+5` (enemigo) | `CastRay` selección + controlador **PD/PID** (`applyForce`) hacia ancla orbital + `applyImpulse` al lanzar | `18 m` alcance · masa `≤ 180 kg` | Agarra rocas, barriles explosivos o escombros y los arroja a velocidad balística (`28 m/s`) contra duendes o drones; aplica impacto cinético real (`½ m v²`). |
| **2. Onda Gravitatoria** | `28` | `6.0 s` | `+6` | `overlapSphere` + `applyImpulse` radial con atenuación $(1 - d/R)^2$ + `createSensorSphere` (`SENSOR=6`) temporal (`4.5 s`, `setGravityFactor(0.15)`) | `9.5 m` (impulso) · `7.0 m` (burbuja baja-G) | Despeja hordas de duendes, desvía proyectiles físicos entrantes y deja flotando a enemigos/escombros para remates aéreos o disparos en cadena. |
| **3. Velo de Ilusión** | `20` + `7 / s` activo | `8.0 s` | `+3 / s` | Cambia flag de sigilo (`playerStealthFactor = 0.2`) + spawnea **señuelo holográfico** con `entityId` sintético que emite pings sonoros cada `1.2 s` | Señuelo visible `28 m` · duración `7.0 s` | Rompe la línea de visión/fijación de la IA; el señuelo atrae emboscadas de duendes, cargas de bestias y rayos de escaneo de OVNIs lejos del jugador. |
| **4. Pulso Rúnico** | `34` | `9.0 s` | `+4` (o **`-15`** si purifica solo) | `overlapSphere` EMP/mágico + estado `shieldBreak` + perturbación de integral/error del **PID hover** en `VEHICLE=5` | `14 m` | Desactiva escudos energéticos alienígenas, interrumpe chamanes duende y **desestabiliza el vuelo PID de los OVNIs** (caída brusca de altitud, *roll/pitch* errático durante `4.0 s`). |

### 4.2 Controlador PD/PID de la Telequinesis Gravitatoria

Para que los objetos agarrados se sientan pesados y reactivos sin atravesar muros ni explotar numéricamente en Jolt:

$$\mathbf{F}_{\text{tele}} = m\mathbf{g}_{\text{comp}} + K_p (\mathbf{p}_{\text{ancla}} - \mathbf{p}_{\text{cuerpo}}) - K_d \mathbf{v}_{\text{cuerpo}}$$

- **Compensación gravitatoria:** $\mathbf{g}_{\text{comp}} = (0, 9.81, 0)$ (o se reduce temporalmente `setGravityFactor(0.0)` mientras dura el agarre y se restaura al soltar/lanzar).
- **Límite de fuerza (*clamping*):** $\|\mathbf{F}_{\text{tele}}\| \le F_{\max}$ (`2,400 N` base) para que una roca atrapada contra una puerta `HingeConstraint` no atraviese la colisión.
- **Lanzamiento:** al soltar con clic de disparo, se desactiva el agarre, se restaura `gravityFactor = 1.0` y se inyecta `applyImpulse(dir * launchSpeed * mass)` (limitando velocidad máxima a `32 m/s` y habilitando `EMotionQuality_LinearCast` temporalmente mientras vuela).

### 4.3 Matriz de Combos entre Poderes y Armas

| Secuencia (Combo) | Nombre Sistémico | Interacción Física Resultante | Uso Recomendado |
| :--- | :--- | :--- | :--- |
| **Telequinesis → Onda Gravitatoria** | *Cañón Cinético* | El objeto sostenido recibe el impulso radial sin fricción de suelo, alcanzando `> 40 m/s` y multiplicando daño de impacto (`2.2×`). | Barrer una barricada de `hueco_duendes` o derribar un mech. |
| **Onda Gravitatoria → Báculo Astral** | *Pinball Arcano* | En la burbuja de baja gravedad (`0.15 g`), los enemigos quedan suspendidos sin cobertura; el Orbe Cargado rebota entre sus cuerpos y el suelo. | Limpieza de manada en espacios cerrados o ruinas. |
| **Pulso Rúnico → Telequinesis** | *Derribo Forzado* | El pulso tumba el PID hover del OVNI hasta `< 4 m` del suelo y suelta sus escudos; lanzar un escombro pesado del cráter multiplica el daño al núcleo (`2.5×`). | Combate principal contra OVNIs en `crater_ovni`. |
| **Velo de Ilusión → Blaster Xenón** | *Emboscada Inversa* | El señuelo agrupa duendes o atrae fuego alienígena; desde el sigilo, el Haz de Sobrecarga atraviesa la línea agrupada con bono de flanqueo (`1.6×`). | Infiltración y manipulación de facciones. |
| **Pulso Rúnico → Espada Rúnica (Tajo Final)** | *Quiebre de la Fractura* | Contra un enemigo con escudo roto o `stagger`, el Tajo Final aplica *active ragdoll* (`DriveToPoseUsingMotors`) y genera `+10` de recuperación de Energía. | Duelo contra élites y guardianes de `santuario_mitos`. |

---

## 5. Sistema de Crafteo y Progresión por Bioma

El bucle de supervivencia recompensa explorar los **5 biomas canónicos** definidos en `PROJECT.md`. Cada bioma produce materiales únicos con causalidad narrativa y física.

### 5.1 Recursos por bioma

| Bioma (`BiomeId`) | Recurso Principal | Recurso Raro | Peligro Físico Dominante |
| :--- | :--- | :--- | :--- |
| `bosque_feerico` | **Madera Bioluminiscente** · **Hierba de Rocío** | **Esencia Feérica** | Bestias al acecho, baja visibilidad nocturna |
| `crater_ovni` | **Aleación Xenón** · **Célula de Plasma** | **Núcleo Gravitón** | Lago de plasma flotante (`ApplyBuoyancyImpulse`), patrullas OVNI |
| `hueco_duendes` | **Chatarra Forjada** · **Hongo Detonante** | **Talismán de Astucia** | Emboscadas en manada, trampas, falsas rendiciones |
| `santuario_mitos` | **Piedra Rúnica** · **Incienso Antiguo** | **Sello de Guardián** | Puertas `HingeConstraint`, dragón/centinela alado |
| `anomalia_monolitos` | **Polvo de Singularidad** · **Cristal Etéreo** | **Esquirla de Fractura** | Zonas 0G/baja-G (`mIsSensor = true`), monolitos flotantes |

### 5.2 Recetas de Crafteo

| Receta | Categoría | Ingredientes | Resultado / Efecto |
| :--- | :--- | :--- | :--- |
| **Ración de Campamento** | Supervivencia | 2 Madera Biolum. + 1 Hierba de Rocío | `+35 supplies` (equivalente a ~2 curaciones de campo) |
| **Elixir de Rocío Feérico** | Purificación | 2 Hierba de Rocío + 1 Esencia Feérica | **`-35 corruption`** y `+20 hp` |
| **Bomba de Hongo** | Táctico | 2 Hongo Detonante + 1 Chatarra Forjada | Granada arrojadiza Jolt (`MOVING`) con onda + ruido `30 m` (ideal para distraer IA) |
| **Señuelo Mejorado** | Manipulación | 1 Aleación Xenón + 1 Talismán de Astucia | El señuelo de `Velo de Ilusión` dura **`+4 s`** y emite un pulso de distracción que reduce `Sospecha` |
| **Célula de Sobrecarga Xenón** | Munición/Energía | 2 Célula de Plasma + 1 Cristal Etéreo | `+45 energy` instantáneos y `-40` calor del Blaster |
| **Forja T2 — Espada Rúnica** | Mejora Arma | 3 Piedra Rúnica + 2 Chatarra Forjada + 1 Esencia Feérica | Eleva Espada Rúnica a **Tier 2** |
| **Forja T2 — Báculo Astral** | Mejora Arma | 2 Madera Biolum. + 2 Cristal Etéreo + 1 Sello de Guardián | Eleva Báculo Astral a **Tier 2** (`2` rebotes) |
| **Forja T2 — Blaster Xenón** | Mejora Arma | 3 Aleación Xenón + 2 Célula de Plasma + 1 Núcleo Gravitón | Eleva Blaster Xenón a **Tier 2** |
| **Forja T3 — Armas de la Fractura** | Endgame | Arma T2 + 2 Esquirla de Fractura + 1 recurso raro del bioma afín | Eleva arma a **Tier 3** (pasivas únicas) |
| **Amuleto de Mente Anclada** | Equipo | 2 Piedra Rúnica + 1 Incienso Antiguo + 1 Polvo de Singularidad | Reduce ganancia pasiva de `corruption` en **`-25%`** |

### 5.3 Progresión del Portador del Umbral

Al recolectar **reliquias** (`relicsFound / totalRelics`) y completar encuentros o manipulaciones exitosas, el jugador desbloquea nodos en 3 especializaciones complementarias:
1. **Filo Rúnico (Acción / Cuerpo a cuerpo):** ventana de *parry* `+3 f`, *knockback* de Tajo Final `+25%`, reducción de consumo de Aguante `-15%`.
2. **Canalizador Astral (Magia / Control):** rebote extra en Báculo Astral, radio de burbuja baja-G `+20%`, menor costo de Energía en Telequinesis.
3. **Mente Xenón (Táctica / Manipulación):** disipación térmica `+25%`, reducción de ganancia de `Sospecha` al engañar, detección anticipada de falsas rendiciones (`deceptionAlerts` más precisas) y coste reducido de sobornos.

---

## 6. Arquitectura Profunda de Inteligencia Artificial (IA) Táctica

### 6.1 Capa 1: Percepción Física (`src/ai/Perception.ts`)

Cada agente activo (en rango LOD0–LOD2) actualiza su percepción con una **frecuencia escalonada** (`10–20 Hz` cerca, `2–5 Hz` lejos) sin saturar WASM:

1. **Visión (Cono FOV + Línea de Visión Jolt `CastRay`):**
   - Comprobar distancia $d \le R_{\text{vis}} \cdot m_{\text{sigilo}} \cdot m_{\text{noche}}$ (con `Velo de Ilusión`, $m_{\text{sigilo}} = 0.2$).
   - Comprobar ángulo respecto al frente del agente $\hat{\mathbf{f}}$: $\hat{\mathbf{f}} \cdot \hat{\mathbf{d}} \ge \cos(\text{FOV}/2)$.
   - Solo si supera distancia y ángulo, ejecutar **`NarrowPhaseQuery.CastRay`** hacia el torso del objetivo (filtrando `NON_MOVING | MOVING | PLAYER | VEHICLE`). Si el primer impacto pertenece al `entityId` objetivo (o al **señuelo holográfico**), la visibilidad es `true`.
2. **Oído / Alerta Esférica (`overlapSphere`):**
   - Toda acción sonora del mundo emite un `NoiseEvent { position, radius, intensity, sourceEntityId }` (ej. paso sigiloso `3 m`, *sprint* `10 m`, espada `12 m`, disparo Blaster `28 m`, bomba de hongo `30 m`, Onda Gravitatoria `35 m`).
   - Los agentes dentro del radio acumulan `suspicionLevel` proporcional a `intensity * (1 - d / radius)`.
3. **Olfato / Detección Psiónica (solo Bestias y OVNIs):**
   - Si `corruption >= 50`, el jugador irradia un aura psiónica detectable hasta `24 m` (bestias) y `38 m` (escáner OVNI), incluso parcialmente oculto.
4. **Memoria Espacial:**
   - Estructura por agente:
     - `lastKnownPos: Vec3Like | null`
     - `lastKnownTime: number`
     - `confidence: number` (`0..1`; decae exponencialmente `Math.exp(-dt / 4.5)` cuando pierde LOS)
     - `perceivedTargetId: number | null` (prioriza al señuelo si su `salience` visual/sonora supera la del jugador real)
     - `threatTable: Map<number, number>` — clave para que **un duende y un OVNI puedan pelearse entre sí** si se dañan o se provocan mutuamente.

### 6.2 Capa 2: HFSM + Utility AI por Facción (`src/ai/FactionFSM.ts`)

Combinamos una **Máquina de Estados Finitos Jerárquica (HFSM)** para transiciones legibles y seguras con un **selector Utility AI** dentro de `Combat` / `Tactics` que puntúa cada micro-acción según contexto (número de aliados, HP propio, `Sospecha`, `Confianza`, distancia, amenazas cruzadas):

$$U(a) = w_{\text{base}}(a) \cdot \prod_{i} c_i(\text{contexto}) + \epsilon_{\text{histéresis}}$$

La constante $\epsilon_{\text{histéresis}} \approx 0.08$ impide que el enemigo cambie de acción cada frame ("*state thrashing*").

#### A. Facción Duendes (`hueco_duendes`) — Emboscada, Robo y Falsa Rendición

```text
                      ┌─────────────────────────┐
                      │   PATROL / CAMPAMENTO   │
                      └────────────┬────────────┘
                     ruido / LOS   │   ▲ decae memoria
                                   ▼   │
                      ┌─────────────────────────┐
              ┌───────┤  SUSPICIOUS / INVESTIG  │◄──────┐
              │       └────────────┬────────────┘       │
    señuelo / │                    │ amenaza confirmada │ pierde LOS
    distracc. │                    ▼                    │
              │       ┌─────────────────────────┐       │
              │       │  COMBAT (Utility AI)    ├───────┘
              │       │  • Flanqueo en manada   │
              │       │  • Emboscada / Cobert.  │
              │       │  • Robo de supplies     │
              │       └───┬─────────────────┬───┘
              │  hp < 35% │                 │ ventajas tácticas
              │  + aliado │                 │ (jugador distraído
              │  oculto   ▼                 │  o trust < 40)
              │  ┌─────────────────┐        ▼
              │  │ FALSA RENDICIÓN │   ┌─────────┐
              │  │ (baja arma,     │   │  FLEE   │
              │  │  espera cerca)  │   └─────────┘
              │  └────────┬────────┘
              │           │ jugador se acerca / da la espalda
              └───────────┴─► EMBOSCADA TRAIDORA (+alerta engaño)
```

- **Flanqueo en manada (`flankScore`):** si hay `≥ 2` duendes vivos sobre el mismo blanco, el rol *Vanguard* fija al frente y los *Flankers* solicitan ranuras angulares a `±75°` y `±130°` alrededor de la espalda del jugador.
- **Robo oportunista (`stealScore`):** cuando el jugador está aturdido (`stagger`), con `hp < 50%` o persiguiendo a otro duende, un duende ágil corre, golpea en retirada y roba `8–12 supplies`, huyendo hacia la salida más cercana. Si lo derribas antes de que escape, recuperas el doble.
- **Falsa Rendición (`fakeSurrenderScore`):** comportamiento firma. Cuando `hp < 35%` y existe al menos 1 aliado vivo en cobertura (o `corruption >= 50` en el jugador), el duende se arrodilla, guarda el arma y muestra un indicador pacífico para reducir la guardia. En realidad:
  - *Señal sutil observable (juego justo):* mantiene los ojos fijos en un flanco, su animación de respiración es tensa/rápida y su barra de `Sospecha` parpadea si el jugador tiene `Visión de Grieta` o la mejora de *Mente Xenón*.
  - *Ejecución:* si el jugador se acerca a `< 3.5 m` sin apuntar ni hacer *parry*, el duende lanza una bomba de humo/hongo y los aliados ocultos disparan su emboscada.

#### B. Facción Bestias Mágicas (`bosque_feerico` y `santuario_mitos`) — Acecho y Territorialidad

```text
  [TERRITORIO / MERODEO] ──► (olor / ruido / corrupción) ──► [ACECHO SILENCIOSO]
           ▲                                                       │
           │ calma + distancia                             borde FOV / flanco
           │                                                       ▼
    [RETIRADA TÁCTICA] ◄── (hp < 22% o fuego/pulso) ── [CARGA TERRITORIAL]
                                                       (telegraph 0.55 s → embestida)
```

- **Acecho:** prioriza posicionarse fuera del cono visual del jugador (`dot(dirToPlayer, playerForward) < 0`) usando vegetación o monolitos para reducir el ruido de paso.
- **Alerta olfativa/sonora:** el radio olfativo escala linealmente con `corruption` del jugador (`12 m` base → `24 m` en `Fracturado+`).
- **Carga territorial:** antes de embestir, ejecuta un *telegraph* claro (`0.55 s` bajando el cuerpo/erizando runas) dando ventana justa para esquivar o realizar *parry*.
- **Conflicto con otras facciones:** una bestia no discrimina si un duende o drone entra en su santuario; es un arma natural que el jugador puede provocar.

#### C. Facción OVNIs / Alienígenas (`crater_ovni` y `anomalia_monolitos`) — PID, Escaneo y Abducción

```text
  [PATRULLA PID HOVER] ──► (objeto / corrupción / ruido) ──► [ESCANEO FOTÓNICO]
        ▲     ▲                                                │            │
        │     │ estabilizado (4 s)              detecta hostil │            │ detecta huésped
        │     │                                  o daño alto   │            │ (corrupción >= 75
        │  [INESTABLE / DROP]                                  ▼            │  o reliquia)
        │  (tras Pulso Rúnico)                         [DESPLIEGUE DE       ▼
        │                                               SEÑUELOS /       [ABDUCCIÓN:
        └───────────────────────────────────────────    PLASMA]          RAYO TRACTOR]
```

- **Patrulla PID hover:** nave en capa `VEHICLE=5` con `setGravityFactor(0)` o compensación vertical activa. Mantiene altitud deseada $h^*$ sobre el terreno mediante raycast vertical inferior (`NarrowPhaseQuery.CastRay`) y controlador PID (detallado en [`06_GUIA_ANIMACION_3D.md` §6.6](06_GUIA_ANIMACION_3D.md)).
- **Escaneo fotónico:** proyecta un cono visible que barre el terreno. Al interceptar al jugador, aumenta `corruption` lentamente (`+4 / s`) y evalúa si lleva tecnología Xenón o reliquias.
- **Abducción con rayo tractor:** activa un volumen cónico/cilíndrico inferior (`mIsSensor = true`) que ejerce fuerza ascendente real sobre cuerpos `MOVING` (rocas, cajas, duendes) e impulso ascendente suave sobre el `CharacterVirtual` del jugador. Los jugadores pueden escapar usando *Onda Gravitatoria* hacia abajo, disparando al núcleo emisor o rompiendo el PID con **`Pulso Rúnico`**.
- **Despliegue de señuelos:** al caer bajo `50%` de escudo/integridad, el OVNI proyecta 2 copias holográficas desplazadas lateralmente (`±7 m`) para dispersar el fuego del jugador mientras recarga.

---

## 7. Sistema de Manipulación Psicológica y Faccional

Este es el núcleo diferenciador de *UMBRAL NEXUS*: la inteligencia no solo sirve para perseguir y golpear, sino para **negociar, engañar, sembrar duda y enfrentar a los ecosistemas entre sí**.

### 7.1 Variables de estado (`ManipulationState`)

Cada facción principal (`duendes`, `xenon`, `guardianes_mitos`) mantiene 4 ejes persistentes en relación al jugador:

| Variable | Rango | Significado Sistémico | Efecto Directo en Gameplay e IA |
| :--- | :---: | :--- | :--- |
| **`Confianza` (`trust`)** | `0 .. 100` | Credibilidad y buena voluntad percibida por el clan. | Habilita comercio limpio, paso seguro por zonas, alertas reales y apoyo contra terceros. |
| **`Sospecha` (`suspicion`)** | `0 .. 100` | Percepción de engaño, robo o corrupción en el jugador. | Dispara inspecciones, sube precios de soborno, desactiva treguas y activa falsas rendiciones defensivas. |
| **`Corrupción` (`corruption`)** | `0 .. 100` | Afinidad psiónica/alienígena del jugador (estado global compartido). | Abre opciones de manipulación Xenón, revela engaños de baja calidad y multiplica desconfianza de facciones puristas. |
| **`Deuda` (`debt`)** | `-100 .. +100` | Balance de favores (`> 0`: el clan te debe; `< 0`: tú le debes al clan). | Permite cobrar favores (abrir una puerta `HingeConstraint`, prestar cobertura) o sufrir cobros forzosos/emboscadas si incumples. |

### 7.2 Manipulación bidireccional (IA ↔ Jugador)

```text
           IA / FACCIONES  ────────── manipulan al ──────────►  JUGADOR
           • Ofertas envenenadas (cura con deuda oculta)
           • Desinformación sobre reliquias (cebo a OVNI/bestia)
           • Falsas alianzas y falsa rendición duende
           • Distracción de un clan mientras otro embosca
           • Explotación de Corrupción >= 50 (alucinaciones)

           JUGADOR         ────────── manipula a   ──────────►  IA / FACCIONES
           • Velo de Ilusión + señuelos holográficos (redirigir IA)
           • Guerra entre facciones (atraer OVNI sobre campamento duende)
           • Soborno / negociación / cobro de Deuda
           • Contra-emboscada ante falsas rendiciones detectadas
```

#### Cómo manipula la IA al jugador (5 patrones concretos)

1. **Ofertas envenenadas (*Poisoned Offers*):** un emisario duende ofrece una ración o mapa en un momento de `supplies < 30` o `hp < 45%`. Aceptar otorga el beneficio inmediato pero registra **`debt = -35`** oculto o contamina `corruption += 18`, desencadenando una reclamación violenta minutos después.
2. **Desinformación sobre reliquias:** cuando `Sospecha >= 45` o `Confianza < 35`, un informante puede marcar en la brújula/minimapa un *waypoint* desplazado `60–90 m` hacia el centro del `crater_ovni` o la guarida de una bestia territorial. El marcador parece auténtico hasta que el jugador se acerca o lo verifica con `Visión de Grieta`.
3. **Falsas alianzas:** un líder de facción pacta una tregua de `90 s` para "cruzar juntos" un paso. Si `hp` del jugador cae por debajo del `40%` o un tercer grupo ofrece un botín cercano, la utilidad de traición supera la de lealtad (`betrayalUtility > loyaltyUtility`) y el aliado rompe el pacto (`deceptionAlerts++`).
4. **Distracción coordinada:** mientras un duende visible provoca ruidos, lanza una bengala o finge huir en línea recta, un segundo escuadrón espera detrás del ángulo ciego con bombas de hongo o intenta saquear el área.
5. **Amplificación psiónica (Xenón):** cuando `corruption >= 50`, los drones y emisarios transmiten susurros que distorsionan ligeramente las lecturas de `Confianza` o hacen aparecer ecos de enemigos falsos en la periferia de la visión.

#### Cómo manipula el jugador a la IA (4 estrategias emergentes)

1. **Velo de Ilusión y Señuelos:** colocar un señuelo cerca de un nido o barril explosivo desvía patrullas y obliga a los OVNIs a gastar su escaneo en el vacío.
2. **Provocar Guerra de Facciones (*Faction Baiting*):**
   - *Ejemplo clásico:* lanzar una **Bomba de Hongo** o disparar el **Blaster Xenón** desde el borde de `hueco_duendes` hacia un OVNI en patrulla y ocultarse con **Velo de Ilusión** justo sobre el campamento duende.
   - Al impactar el plasma perdido sobre un duende (o viceversa), ambos actualizan sus `threatTable` con el `entityId` del otro y **se enfrentan físicamente con Jolt** (abducción de duendes con rayo tractor mientras los supervivientes arrojan bombas de hongo al casco). El jugador recoge el botín y las reliquias sin gastar casi `hp` ni `supplies`.
3. **Soborno, Negociación y Deuda:** entregar `supplies` o `Cristal Etéreo` en estado `Negotiate` eleva `Confianza` (`+20`) y `Deuda` (`+25`), convirtiendo una patrulla en escolta temporal o abriendo rutas alternativas sin combate.
4. **Explotar la Traición Ajena:** detectar una *falsa rendición* (mediante animación tensa, `Visión de Grieta` o *Mente Xenón*) y disparar un **Pulso Rúnico** rompe el engaño de golpe, aturdiendo al emboscador y su escolta oculta sin penalización de `Confianza` global.

### 7.3 Esquemas TypeScript alineados con `src/ai/`

```ts
// src/ai/ManipulationSystem.ts
export type FactionId = 'duendes' | 'xenon' | 'guardianes_mitos' | 'bestias';

export interface FactionRelation {
  faction: FactionId;
  trust: number;            // 0..100
  suspicion: number;        // 0..100
  debt: number;             // -100..+100 (>0 el clan te debe; <0 les debes)
  truceRemainingSec: number;
  knownLiesCount: number;
}

export type ManipulationTactic =
  | 'oferta_envenenada'
  | 'desinformacion_reliquia'
  | 'falsa_alianza'
  | 'falsa_rendicion'
  | 'distraccion_coordinada'
  | 'amplificacion_corrupcion';

export interface ManipulationEvent {
  id: string;
  faction: FactionId;
  tactic: ManipulationTactic;
  timestamp: number;
  detectedByPlayer: boolean;
  rewardSummary: string;
  hiddenCostSummary: string;
}

export interface ManipulationSnapshot {
  trust: number;            // promedio ponderado visible en window.__UMBRAL_DEBUG__
  deceptionAlerts: number;  // engaños activos o detectados
  activeIllusion: boolean;  // true si Velo de Ilusión o señuelo está activo
  factions: Record<FactionId, FactionRelation>;
  recentEvents: ManipulationEvent[];
}

/**
 * Evalúa si una facción intenta engañar al jugador en este tick de diálogo/IA.
 * Usa reglas deterministas (sin Math.random() no sembrado en tests unitarios).
 */
export function evaluateBetrayalUtility(
  rel: FactionRelation,
  playerHpRatio: number,
  playerCorruption: number,
  rngRoll: number // [0, 1) provisto por PRNG determinista
): { shouldBetray: boolean; utility: number } {
  const weaknessFactor = playerHpRatio < 0.4 ? 0.35 : 0.0;
  const corruptionFactor = (playerCorruption / 100) * 0.25;
  const distrustFactor = ((100 - rel.trust) / 100) * 0.3;
  const debtPenalty = rel.debt < -20 ? 0.2 : 0.0;

  const utility = Math.min(1, weaknessFactor + corruptionFactor + distrustFactor + debtPenalty);
  return { shouldBetray: utility > 0.55 && rngRoll < utility, utility };
}
```

```ts
// src/ai/Perception.ts (contrato de salida consumido por FactionFSM)
export interface AgentMemory {
  agentEntityId: number;
  faction: FactionId;
  fsmState: 'idle' | 'patrol' | 'suspicious' | 'investigate' | 'combat' | 'flee' | 'fake_surrender' | 'negotiate' | 'abduct' | 'unstable';
  perceivedTargetId: number | null;
  lastKnownPos: [number, number, number] | null;
  lastKnownTime: number;
  confidence: number;                  // 0..1
  threatTable: Record<number, number>; // entityId -> amenaza acumulada
}
```

---

## 8. Telemetría, Depuración y Pruebas Deterministas

### 8.1 Integración con `window.__UMBRAL_DEBUG__`

Conforme a `PROJECT.md`, el estado en vivo de supervivencia, armas, poderes, IA y manipulación se expone en modo lectura para inspección en Playwright E2E y en el HUD de desarrollo:
- `hp`, `maxHp`, `stamina`, `energy`, `supplies`, `corruption`
- `activeWeapon`, `activePower`, `relicsFound`, `totalRelics`
- `aiStateSummary: Record<string, number>` (conteo exacto de agentes por estado HFSM: `patrol`, `combat`, `fake_surrender`, `abduct`, `unstable`, etc.)
- `manipulation: { trust: number; deceptionAlerts: number; activeIllusion: boolean }`

### 8.2 Pruebas Unitarias Recomendadas (Vitest + `debug-wasm-compat`)

| Suite de prueba | Invariante determinista a verificar |
| :--- | :--- |
| `tests/unit/gameplay_survival.test.ts` | Con `corruption = 60`, `powerDamageMult === 1.3`, `energyCostMult === 0.8`, `canDetectIllusions === true`. En `corruption = 96`, `hp` desciende exactamente `3.5 / s`. Ración de campo consume `supplies` y restaura `hp` sin superar `maxHp`. |
| `tests/unit/gameplay_weapons.test.ts` | Un proyectil del Báculo Astral a `38 m/s` con `EMotionQuality_LinearCast` **no atraviesa** una pared de `0.2 m` de espesor y refleja su vector velocidad $\mathbf{v}' = \mathbf{v} - 2(\mathbf{v}\cdot\mathbf{n})\mathbf{n}$. El Blaster Xenón usa `CastRay` y entra en `overheated` al alcanzar `100`. |
| `tests/unit/gameplay_powers.test.ts` | La Onda Gravitatoria aplica impulso decreciente con la distancia y la burbuja sensor reduce `gravityFactor` a `0.15` (recuperando `1.0` al expirar). El Pulso Rúnico perturba la altura PID del OVNI durante `4.0 s`. |
| `tests/unit/ai_perception.test.ts` | Un muro `NON_MOVING` bloquea `CastRay` LOS; el señuelo del Velo de Ilusión atrae `perceivedTargetId` dentro de su radio; al cesar LOS, `confidence` decae exponencialmente hasta `0`. |
| `tests/unit/ai_manipulation.test.ts` | `evaluateBetrayalUtility` con PRNG determinista dispara traición cuando `trust` es bajo y `hp < 40%`; un daño cruzado entre `duendes` y `xenon` actualiza `threatTable` y redirige su objetivo mutuo. |
