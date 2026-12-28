# 06 — Guía Experta de Animación 3D y Arquitectura Aplicada a UMBRAL NEXUS

> **Perspectiva:** Dirección Técnica de Animación 3D — Videojuegos de Acción / RPG de Mundo Abierto  
> **Stack objetivo:** `three@0.188.0` + `jolt-physics@1.1.2` (WASM single-thread `wasm-compat` / `debug-wasm-compat`) + Vite + TypeScript  
> **Módulos de implementación:** `src/animation/`, `src/entities/`, `src/physics/`, `src/ui/` (*Laboratorio de Animación 3D*)  
> **Base de evidencia:** Todos los papers, especificaciones, APIs, métricas y trampas WASM citados en esta guía han sido verificados directamente en la investigación técnica de `jolt-physics@1.1.2`, *Three.js*, *Khronos glTF 2.0* y literatura primaria de animación por computadora.

---

## Resumen Ejecutivo — La Tríada de Oro para RPG de Mundo Abierto en Web

Construir un videojuego 3D de acción-supervivencia en mundo abierto que mezcle fantasía medieval, ciencia ficción alienígena, OVNIs, duendes, mitos, dragones y poderes físicos con **Three.js + Jolt Physics (WASM)** exige resolver tres retos simultáneos: **responsividad de combate**, **diversidad de criaturas no humanoides** y **rendimiento estable en navegador (incluso bajo WebGL2 por software)**.

La arquitectura óptima verificada se apoya en tres pilares:
1. **Locomoción *In-Place Velocity-Driven* acoplada a `Jolt.CharacterVirtual`**, evitando depender de *root motion* complejo, sincronizando la fase del paso con `timeScale = v / v_clip` y utilizando **coordenadas locales** para caminar sobre plataformas u OVNIs móviles.
2. **Animación reactiva híbrida: IK analítico/iterativo (Two-Bone IK + FABRIK) + resortes exactos críticamente amortiguados (`criticalSpringExact`, Holden 2021) + física secundaria Verlet (`VRMC_springBone`) + Active Ragdolls (`Jolt.Ragdoll`)** estrictamente sincronizados al paso fijo (`FIXED_DT = 1/60 s`).
3. **Optimización de mundo abierto por capas (`AnimationLOD` de 4 bandas + `InstancedMesh` + *Bone-Matrix Textures* / VAT)** junto a un pipeline de producción **Blender / Mixamo → glTF 2.0 / GLB + Meshopt + KTX2 (Basis Universal)**.

```text
  src/physics/ (Jolt WASM a 60 Hz fijos, sin DOM ni Three.js)
       │  • CharacterVirtual + raycasts NarrowPhaseQuery.CastRay (Foot IK)
       │  • Cuerpos rígidos, impulsos, PID hover de OVNIs, Ragdoll
       ▼
  src/animation/ (matemática pura, reutilizable en Node/Vitest y navegador)
       │  • SpringMath.ts (criticalSpringExact, inercialización)
       │  • IKSolver.ts (Two-Bone analítico + FABRIK + Look-At)
       │  • VerletSpringBone.ts (capas, orejas de duende, colas)
       │  • CombatFrames.ts (startup / active / recovery + hitstop)
       │  • AnimLOD.ts (4 bandas por distancia y frustum)
       ▼
  src/entities/ + Three.js 0.188.0 (render interpolado α = accumulator / FIXED_DT)
       │  • ProceduralRigs / SkinnedMesh / InstancedMesh / Bone-Matrix Texture
       └─► src/ui/ (Laboratorio de Animación 3D en vivo)
```

---

## 1. Fundamentos Matemáticos: Rigging, Skinning, Morph Targets y Curvas

### 1.1 Esqueletos y Skinning: LBS vs. DQS

Cada vértice $\mathbf{v}_0$ en espacio de pose de reposo (*bind pose*) es influenciado por hasta 4 huesos $j$ con pesos normalizados $w_j$ ($\sum_j w_j = 1$).

#### A. Linear Blend Skinning (LBS) — Estándar nativo de Three.js (`THREE.SkinnedMesh`)

$$\mathbf{v}' = \left(\sum_{j=1}^{k} w_j \mathbf{M}_j \mathbf{B}_j^{-1}\right) \mathbf{v}_0$$

donde $\mathbf{B}_j^{-1}$ es la *inverse bind matrix* (`skeleton.boneInverses[j]`) y $\mathbf{M}_j$ la matriz mundial actual del hueso $j$.

- **Ventajas:** ultrarrápido en GPU, nativo en WebGL2/WebGPU y en `THREE.SkinnedMesh`.
- **Defecto clásico (*candy wrapper*):** la combinación lineal de matrices de rotación no pertenece al grupo de rotaciones $SO(3)$, lo que colapsa el volumen en muñecas, antebrazos, hombros y colas cuando la torsión supera `90°`.
- **Mitigaciones prácticas sin tocar el shader:**
  1. **Huesos de torsión (*twist bones*)** intermedios en antebrazo y muslo que reparten la rotación axial.
  2. **Corrective blend shapes / morph targets** activados por ángulo articular.

#### B. Dual Quaternion Skinning (DQS) — Kavan et al. (2007 / 2008)

En lugar de mezclar matrices, DQS codifica cada transformación rígida $(\mathbf{q}_{r,j}, \mathbf{t}_j)$ como un **cuaternión dual unitario**:

$$\hat{\mathbf{q}}_j = \mathbf{q}_{r,j} + \varepsilon \frac{1}{2} (0, \mathbf{t}_j)\mathbf{q}_{r,j}, \quad \varepsilon^2 = 0$$

La mezcla se realiza en el mismo hemisferio (si $\mathbf{q}_{r,0} \cdot \mathbf{q}_{r,j} < 0$, se niega $\hat{\mathbf{q}}_j$) y luego se normaliza:

$$\hat{\mathbf{b}} = \frac{\sum_j w_j \hat{\mathbf{q}}_j}{\left\|\sum_j w_j \mathbf{q}_{r,j}\right\|}$$

| Criterio | LBS | DQS (Kavan 2007/2008) |
| :--- | :--- | :--- |
| **Tamaño por hueso** | `12 floats` (matriz afín 3×4) / `16` (4×4) | **`8 floats`** (2 cuaterniones) |
| **Preservación de volumen** | Colapsa en torsiones > 90° (*candy wrapper*) | **Preserva rigidez y volumen** sin *candy wrapper* |
| **Escala no uniforme (*squash-and-stretch*)** | Soportada nativamente | **No soportada** en el mismo hueso |
| **Soporte en Three.js** | Nativo en `MeshStandardMaterial` | Requiere parchear `onBeforeCompile` (`skinning_vertex`, `skinnormal_vertex`) o WebGPU/TSL |
| **Artefacto propio** | Pellizco / colapso | Ligero abultamiento en flexiones extremas de hombro/rodilla |
| **Decisión para *UMBRAL NEXUS*** | Por defecto en todo el mundo + *twist bones* | Selectivo en héroe, jefes o extremidades alienígenas con torsión extrema |

### 1.2 Morph Targets / Blend Shapes

En glTF 2.0, cada *morph target* almacena desplazamientos delta $(\Delta\mathbf{p}_i, \Delta\mathbf{n}_i)$ sobre la malla base:

$$\mathbf{v}_{\text{morphed}} = \mathbf{v}_0 + \sum_{i=1}^{m} \alpha_i \, \Delta\mathbf{p}_i$$

- **Aplicaciones en *UMBRAL NEXUS*:**
  - Expresiones faciales del héroe, aliados y duendes (rabia, burla en *falsa rendición*, alerta, daño).
  - Metamorfosis alienígena (mandíbulas retráctiles, pulsaciones bioluminiscentes, apertura de cráneo psiónico).
  - Runas y reliquias (deformación geométrica sincronizada con emisión de shader).
- **Presupuesto web:** mantener **`≤ 8` morph targets activos simultáneamente** en WebGL2 y comprimir deltas con `KHR_mesh_quantization` + `EXT_meshopt_compression`.

### 1.3 Curvas de Keyframes: Bezier/CUBICSPLINE vs. SLERP / NLERP

- **Posición, escala y pesos de morph:**
  - `STEP`: cortes secos y disparo de eventos.
  - `LINEAR`: óptimo para clips densos horneados (*baked*) a `30 fps`.
  - `CUBICSPLINE`: curva Hermite/Bezier con tangentes de entrada y salida (`AnimationUtils.hasTangents()`) para anticipación y *ease-in/out*.
- **Rotación (Shoemake, 1985):** **jamás** interpolar ángulos de Euler por canal separado (provoca *gimbal lock* y arcos erráticos). Usar **SLERP** sobre la hiperesfera unitaria $S^3$:

$$\operatorname{slerp}(\mathbf{q}_0, \mathbf{q}_1; t) = \frac{\sin((1-t)\Omega)}{\sin\Omega}\mathbf{q}_0 + \frac{\sin(t\Omega)}{\sin\Omega}\mathbf{q}_1, \quad \cos\Omega = \mathbf{q}_0 \cdot \mathbf{q}_1$$

  - *Regla de arco más corto:* si $\mathbf{q}_0 \cdot \mathbf{q}_1 < 0$, negar $\mathbf{q}_1$ antes de interpolar.
  - *Optimización en multitudes:* **NLERP** ($\operatorname{normalize}((1-t)\mathbf{q}_0 + t\mathbf{q}_1)$) es mucho más barato computacionalmente y conmutativo al mezclar `N > 2` poses simultáneas.

---

## 2. Pipeline de Producción: Blender → glTF 2.0 / GLB → Three.js

> *Nota de entorno:* En la fase inicial actual de *UMBRAL NEXUS*, Blender no está instalado en el sandbox, por lo que la app arranca con rigs procedimentales articulados (*Fase 1*). Esta sección documenta el pipeline exacto de producción para incorporar modelos `.glb` en la *Fase 2* sin reescribir lógica física ni de IA.

### 2.1 Estándar glTF 2.0 / 2.1 y Extensiones Clave

El formato binario **GLB** evita aproximadamente un **33% de sobrecarga** frente a geometrías/texturas incrustadas en base64. Extensiones relevantes del registro Khronos:
- `EXT_meshopt_compression`: compresión ultrarrápida (~20–22 KB gzip decoder), segura para *skins*, animación y *morph targets*.
- `KHR_draco_mesh_compression`: compresión agresiva ideal para geometría estática muy densa (monolitos, ruinas, escaneos).
- `KHR_mesh_quantization`: cuantización de atributos (posiciones, normales, UVs).
- `KHR_texture_basisu`: texturas **KTX2 / Basis Universal** que permanecen comprimidas en VRAM (evitan expansión a RGBA8).
- `EXT_texture_webp`: alternativa ligera para texturas de interfaz o difusión simple.
- `EXT_mesh_gpu_instancing`: instanciación de nodos declarada en el propio archivo.
- `KHR_animation_pointer`: animación directa de propiedades arbitrarias de material o escena.

### 2.2 Reglas de exportación en Blender y Mixamo

1. **Sistema de coordenadas:** `+Y` arriba, `+Z` al frente (Blender convierte Z-up → Y-up al exportar glTF), **1 unidad = 1 metro**, *Apply Scale* `(1, 1, 1)`.
2. **Esqueleto limpio:** activar *Export → Data → Armature → Only Deform Bones* para descartar huesos de control IK/FK y *helpers*.
3. **Clips nombrados en NLA Tracks:** un track semántico por acción (`loco_idle`, `loco_walk`, `loco_run`, `combat_slash_01`, `alien_hover`). Activar muestreo constante (`30 fps`) si existen *constraints* en Blender.
4. **Retargeting desde Mixamo:** normalizar todos los clips descargados (`idle`, `walk`, `run`, `strafe`, `jump`, `slash`, `cast`, `hit`, `death`) hacia un **único esqueleto maestro** dentro de Blender mediante *NLA Editor*, *Rokoko* o *Auto-Rig Pro*.

### 2.3 Optimización CLI con `gltf-transform`

```bash
# 1. Inspeccionar peso por categoría (geometría vs. texturas vs. animaciones)
npx @gltf-transform/cli inspect hero_raw.glb

# 2. Optimización para personajes animados / criaturas (Meshopt + KTX2)
npx @gltf-transform/cli optimize hero_raw.glb hero_opt.glb \
  --compress meshopt \
  --texture-compress ktx2 \
  --texture-size 1024 \
  --simplify false
```

- **Por qué `--simplify false` en personajes:** la simplificación global sin ponderar pesos de *skinning* (`simplifyWithAttributes`) o bloquear vértices articulares puede colapsar codos y rodillas al deformar.
- **Meshopt vs. DRACO:** **Meshopt** para cualquier malla animada, con *skinning* o *morph targets* (también comprime buffers de animación). **DRACO** exclusivamente para mallas estáticas densas (rocas, estatuas, monolitos).
- **KTX2 UASTC vs. ETC1S:** usar **UASTC** para mapas de normales y ORM (evita artefactos de iluminación) y **ETC1S** para albedo difuso.

### 2.4 Inicialización Singleton en Three.js (`GLTFLoader`)

```ts
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export function createAssetLoader(renderer: THREE.WebGLRenderer): GLTFLoader {
  const draco = new DRACOLoader().setDecoderPath('/decoders/draco/');
  // detectSupport() debe llamarse una sola vez por contexto WebGL
  const ktx2 = new KTX2Loader()
    .setTranscoderPath('/decoders/basis/')
    .detectSupport(renderer);

  return new GLTFLoader()
    .setDRACOLoader(draco)
    .setKTX2Loader(ktx2)
    .setMeshoptDecoder(MeshoptDecoder);
}

// Clonar siempre SkinnedMesh con SkeletonUtils.clone() para esqueletos independientes
export function instantiateCharacter(gltfScene: THREE.Object3D): THREE.Object3D {
  return cloneSkinned(gltfScene);
}
```

---

## 3. Locomoción y Arquitectura en Capas

### 3.1 Grafo de Animación en 6 Capas (*Layered Animation Graph*)

```text
  [1] Locomoción Base (HFSM + Blend Space 1D / 2D)
        ├─ Ground: idle ↔ walk ↔ run ↔ sprint ↔ strafe (8-dir)
        ├─ Air:    jump_start → fall_loop → land
        ├─ Water:  swim_idle ↔ swim_forward (lago de plasma con boyancia)
        └─ Flight: hover ↔ fly_boost (dragón / OVNI)
  [2] Transición (Crossfade sincronizado o Inercialización por resorte crítico)
  [3] Capa Superior con Máscara (Upper-Body Mask: spine_01 → head, arms, weapon)
        └─ Lanzar hechizo, disparar Blaster, parry, gestos mientras las piernas corren
  [4] Capa Aditiva (THREE.AdditiveAnimationBlendMode)
        └─ Respiración, retroceso de plasma, hit-flinch direccional, lean en curvas
  [5] Post-proceso Procedimental / IK (en espacio de mundo tras mixer.update)
        └─ Foot IK (2 raycasts Jolt) → Look-At / Aim IK → Spring Bones Verlet
  [6] Interacción Física / Active Ragdoll (Jolt.Ragdoll en impactos fuertes o muerte)
```

### 3.2 HFSM y Blend Spaces 1D / 2D

- **HFSM (Máquina de Estados Finitos Jerárquica):** desacoplar la *Sub-FSM de Locomoción* (`Grounded`, `Airborne`, `Swimming`, `Flying`, `Mounted`, `Ragdoll`) de la *Sub-FSM de Acción* (`None`, `MeleeCombo`, `Aiming`, `Casting`, `Dodging`, `Staggered`). Reduce la explosión combinatoria de transiciones de `N × M` a **`N + M`**.
- **Blend Space 1D (velocidad escalar $v = \|\mathbf{v}_{xz}\|$):** para eliminar el patinaje de pies (*footskating*), escalar la reproducción y sincronizar fases durante el *crossfade*:
  $$\text{timeScale} = \frac{v}{v_{\text{clip}}}, \qquad \text{actionB.syncWith(actionA)}$$
- **Blend Space 2D (combate con *lock-on* / *strafing*):** proyectar la velocidad en ejes locales $(v_x, v_z)$ del personaje y ponderar los clips cardinales `(0,0)=idle, (0,1)=fwd, (0,-1)=back, (-1,0)=left, (1,0)=right` usando pesos baricéntricos o *inverse-distance weighting* (IDW).

### 3.3 Layering, Avatar Masks y Clips Aditivos en Three.js

Three.js no incluye un editor gráfico de *Avatar Masks*, pero se implementa filtrando `clip.tracks` al inicializar cada arquetipo:

```ts
import * as THREE from 'three';

/** Filtra tracks de animación para aplicar solo a un subconjunto de huesos (ej. torso superior). */
export function maskClipByBones(
  clip: THREE.AnimationClip,
  allowedBoneNames: Set<string>,
): THREE.AnimationClip {
  const tracks = clip.tracks.filter((track) => {
    const boneName = track.name.split('.')[0];
    return allowedBoneNames.has(boneName);
  });
  return new THREE.AnimationClip(`${clip.name}_masked`, clip.duration, tracks);
}

/** Convierte un clip de reacción (recoil, respiración, flinch) en capa aditiva. */
export function createAdditiveAction(
  mixer: THREE.AnimationMixer,
  hitFlinchClip: THREE.AnimationClip,
  idleClip: THREE.AnimationClip,
): THREE.AnimationAction {
  const additiveClip = THREE.AnimationUtils.makeClipAdditive(hitFlinchClip, 0, idleClip, 30);
  const action = mixer.clipAction(additiveClip, undefined, THREE.AdditiveAnimationBlendMode);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = false;
  return action;
}
```

### 3.4 Análisis Definitivo: *Root Motion* vs. *In-Place Velocity-Driven* con `Jolt.CharacterVirtual`

| Criterio | *Root Motion* (el clip mueve al personaje) | *In-Place Velocity-Driven* (Jolt mueve, la animación sigue) |
| :--- | :--- | :--- |
| **Control y responsividad** | Más pesado; requiere *motion warping* para no fallar saltos o golpes. | **Excelente** (instantáneo para esquiva, *dash*, salto y combate ágil). |
| **Integración con `Jolt.CharacterVirtual`** | Complejo: extraer $\Delta\mathbf{p}, \Delta\mathbf{q}$ del hueso raíz, inyectar $\mathbf{v} = \Delta\mathbf{p}/\Delta t$, riesgo de *desync* en escalones y pendientes. | **Nativo y robusto:** `ExtendedUpdate` resuelve pendientes, escalones, *stick-to-floor* y colisiones; la animación lee la velocidad física real. |
| **Caminar sobre OVNIs / naves en movimiento** | Muy frágil si el marco de referencia rota/acelera. | **Directo:** `Jolt.CharacterVirtual` soporta **coordenadas locales** y `UpdateGroundVelocity()` para caminar dentro de una nave alienígena en vuelo con "amortiguadores inerciales". |
| **Riesgo de *footskating*** | Bajo en suelo plano. | Medio; se elimina combinando `timeScale = v / v_clip` + Foot IK. |
| **Veredicto para *UMBRAL NEXUS*** | Solo opcional para un ataque especial muy coreografiado (vía curva de velocidad extraída). | **Estándar en el 95% del juego.** |

---

## 4. Motion Matching y Técnicas de Nueva Generación

### 4.1 Vector de características (Holden et al., 2020) y función de costo

*Motion Matching* (Büttner & Clavet 2015; Clavet 2016 GDC; Holden et al. 2020 *Learned Motion Matching*; UE5 *Pose Search*) reemplaza las redes gigantes de transiciones FSM por una búsqueda sobre una base de poses indexada mediante un **vector de características** $\mathbf{f}_i$.

El diseño clásico de Holden utiliza **27 floats por frame**:
- **15 floats de pose actual:** posiciones y velocidades de pie izquierdo, pie derecho y velocidad de cadera.
- **12 floats de trayectoria futura proyectada en suelo:** 3 posiciones y 3 direcciones futuras (típicamente a `+0.2 s`, `+0.4 s` y `+0.6 s`).

Cada componente se normaliza como $(x - \mu_k) / s_b$ (media y desviación estándar) y en runtime (cada `50–100 ms` o ante giro brusco) se selecciona la pose $i^*$ de mínimo costo:

$$i^* = \arg\min_i \sum_k w_k \left(\frac{f_{i,k} - q_k}{\sigma_k}\right)^2 + c_{\text{transition}} \cdot \mathbb{I}(i \neq i_{\text{cur}})$$

### 4.2 Inercialización Quíntica (Bollo 2018) vs. *Dead Blending* (Holden 2023)

En lugar de mezclar dos clips completos durante un *crossfade*, la **inercialización** salta inmediatamente al nuevo clip y decae el *offset* residual $(\mathbf{x}_0, \mathbf{v}_0, \mathbf{a}_0)$ con un polinomio quíntico:

$$\mathbf{x}(t) = a t^5 + b t^4 + c t^3 + \frac{1}{2}a_0 t^2 + v_0 t + x_0$$

(o bien con un resorte críticamente amortiguado, §5.4).

Por su parte, ***Dead Blending*** (Holden, 2023) extrapola la pose del clip saliente con **decaimiento exponencial de velocidad** en lugar de mantener el offset fijo al clip entrante. Resulta más suave y natural bajo **interrupciones encadenadas** (ej. cancelar ataque → esquiva → golpe recibido).

### 4.3 Equivalente Web Ligero: *Mini Motion Matching + `criticalSpringExact`*

*Motion Matching* AAA requiere minutos/horas de MoCap y decenas de MB (y *Learned Motion Matching* exige entrenar 3 pequeñas redes offline: *Stepper, Decompressor, Projector*). Para la web y criaturas fantásticas sin MoCap (duendes, dragones, arácnidos):
1. **Base (actual):** Blend Space 2D de locomoción + inercialización mediante `criticalSpringExact`.
2. **Con clips Mixamo/MoCap (*Fase 2/3*):** índice ligero en `Float32Array` de `500–2,000` poses (`< 250 KB`) con `12–18` floats por pose (velocidad local + 3 puntos de trayectoria futura), búsqueda lineal cada `100 ms` (`< 0.05 ms/frame` en JS, cero *compute shaders*).
3. **Escalado nativo opcional:** si en el futuro se requiriera evaluar miles de esqueletos en CPU, **`ozz-animation`** (C++17 agnóstico de motor, compilable a WASM con SIMD/SoA y *toolchain* desde glTF/FBX) ofrece la ruta verificada de máximo rendimiento.

---

## 5. Cinemática Inversa (IK), Física Secundaria y Active Ragdolls con Jolt

### 5.1 Two-Bone IK Analítico (Ley de Cosenos) y Foot Placement

Para una cadena cadera/hombro ($A$), rodilla/codo ($B$) y tobillo/muñeca ($C$) con longitudes $l_1 = \|B - A\|$, $l_2 = \|C - B\|$ y distancia acotada $d = \operatorname{clamp}(\|T - A\|, |l_1 - l_2| + \epsilon, l_1 + l_2 - \epsilon)$:

$$\theta_A = \arccos\!\left(\operatorname{clamp}\!\left(\frac{l_1^2 + d^2 - l_2^2}{2 l_1 d}, -1, 1\right)\right), \qquad \theta_B = \arccos\!\left(\operatorname{clamp}\!\left(\frac{l_1^2 + l_2^2 - d^2}{2 l_1 l_2}, -1, 1\right)\right)$$

**Foot Placement sobre terreno irregular (`HeightField` Jolt):**
1. Lanzar **2 raycasts verticales** (`PhysicsSystem::GetNarrowPhaseQuery().CastRay`) por pie desde `+0.6 m` arriba hasta `-0.9 m` abajo, ignorando el `BodyID` del propio personaje.
2. Ajustar la pelvis hacia el pie más bajo: $\Delta y_{\text{pelvis}} = \min(\Delta y_L, \Delta y_R)$, suavizado con `criticalSpringExact` (impide estirar una pierna más allá de $l_1 + l_2$).
3. Orientar el pie a la normal de impacto $\mathbf{n}$ (`Quaternion.setFromUnitVectors(UP, normal)`) ponderado por el peso de apoyo (*stance*).
4. Resolver las rotaciones con el *pole vector* (dirección frontal de la rodilla).

### 5.2 FABRIK (Aristidou & Lasenby, 2011) para Cadenas Arbitrarias

Usado en **tentáculos eldritch, colas de dragón, cuellos serpentinos y brazos de mechs**: opera en espacio posicional sin Jacobianos ni singularidades trigonométricas, convergiendo en **3–10 iteraciones**:
1. Si $\|T - p_0\| > \sum l_i$, alinear todos los segmentos en línea recta hacia el objetivo $T$ (sin `NaN`).
2. Si es alcanzable, repetir `maxIter = 4..8` veces hasta $\|p_n - T\| < \epsilon$:
   - **Forward pass (punta → raíz):** $p_n = T$; para $i = n - 1 \dots 0$, $p_i = p_{i+1} + l_i \frac{p_i - p_{i+1}}{\|p_i - p_{i+1}\|}$.
   - **Backward pass (raíz → punta):** $p_0 = \text{base}$; para $i = 0 \dots n - 1$, $p_{i+1} = p_i + l_i \frac{p_{i+1} - p_i}{\|p_{i+1} - p_i\|}$.
3. Reconstruir rotaciones de huesos con `setFromUnitVectors(restDir, currentDir)` y *swing-twist clamp* si existen límites anatómicos.

### 5.3 Look-At / Aim IK

Distribuir *yaw* y *pitch* hacia el objetivo a lo largo de la columna para evitar rigidez de muñeco:
- `spine_01`: **20%** · `spine_02`: **30%** · `neck`: **20%** · `head`: **30%**
- Límites angulares: **`±75°` yaw**, **`±45°` pitch**, suavizados por `criticalSpringExact`. Si el objetivo queda detrás de la espalda, mezclar el peso suavemente hacia `0`.

### 5.4 Resorte Críticamente Amortiguado Exacto (Holden, 2021)

La parametrización por *half-life* ($\text{halflife\_to\_damping}(h) = 4\ln(2)/h \approx 2.77258872224 / h$) es **invariante al timestep**: dar 1 paso de `0.1 s` o 10 pasos de `0.01 s` produce idéntico resultado sin explosiones numéricas en caídas de FPS.

```ts
// Basado en Daniel Holden, "Spring-It-On" (2021) — theorangeduck.com
// Usado en suavizado de IK, cámara, inercialización, hover de OVNIs y squash-and-stretch.
export function criticalSpringExact(
  x: number,
  v: number,
  xGoal: number,
  halflife: number,
  dt: number,
): [number, number] {
  const y = ((4.0 * 0.69314718056) / Math.max(halflife, 1e-5)) * 0.5; // damping / 2
  const j0 = x - xGoal;
  const j1 = v + j0 * y;
  const eydt = Math.exp(-y * dt);
  return [
    eydt * (j0 + j1 * dt) + xGoal,
    eydt * (v - j1 * y * dt),
  ];
}
```

### 5.5 Física Secundaria: Spring Bones Verlet vs. `Jolt.SoftBody`

- **Spring Bones Verlet (`Jakobsen 2001` / estándar `VRMC_springBone` VRM 1.0):** opción recomendada en JS para **capas, bufandas, orejas largas de duendes, trenzas, colas y zarcillos**, ya que no cruza la frontera JS↔WASM por cada hueso:
  $$\mathbf{x}_{t+\Delta t} = \mathbf{x}_t + (1 - d_{\text{drag}})(\mathbf{x}_t - \mathbf{x}_{t-\Delta t}) + \mathbf{a}_{\text{ext}} \Delta t^2$$
  Seguido de `2–4` pasadas de relajación de longitud fija y empuje contra esferas/cápsulas colisionadoras. Añadir un nodo `center` (patrón `VRMC_springBone`) permite calcular parte de la inercia en espacio local y evita latigazos irreales al esprintar o teletransportarse.
- **`Jolt.SoftBody` (WASM):** soporta `mFacesDoubleSided` y **barras de Cosserat** para vegetación. Sin embargo, simular decenas de telas en un solo hilo WASM es costoso; reservarlo para **banderas de campamentos de duendes, vegetación mágica heroica o velos de altares** que realmente requieran colisión física con proyectiles o el jugador.

### 5.6 `Jolt.Ragdoll`, Active Ragdolls, *Hitstop* y Get-Up Blend

#### Parámetros de motores de posición en Jolt
- Rango válido de frecuencia: **`(0, 0.5 * sim_freq]`**.
- A `60 Hz`: **`20 Hz`** equivale a resorte rígido (`~1 / (4 · 20) = 0.0125 s` sin amortiguamiento); **`2 Hz`** a resorte blando (`~0.125 s`).
- Amortiguamiento `ζ ∈ [0, 1]` (`ζ = 1`: amortiguamiento crítico). Integrador: *Symplectic Euler*.

#### Tres modos operativos
1. **Animado normal:** `CharacterVirtual` + cuerpo *kinematic*, o ragdoll con **`DriveToPoseUsingKinematics(pose, fixedStep)`**.  
   > **Trampa verificada (`JoltPhysics.js` Discussion #122):** pasar el `dt` variable de `requestAnimationFrame` desincronizado del paso físico provoca velocidades gigantes que **lanzan el ragdoll al espacio**. Ejecutar siempre dentro del paso fijo `FIXED_DT = 1/60`.
2. **Active Ragdoll / *Stagger* físico:** activar **`DriveToPoseUsingMotors(pose)`** (`SwingTwistConstraint` y `HingeConstraint::SetTargetOrientationBS`, usando `CalculateConstraintPriorities()`). Bajar la frecuencia del motor de `12–20 Hz` (alerta) a `2–4 Hz` (*stun*) y `0` (muerte). Aplicar impulso localizado con `bodyInterface.AddImpulse(bodyId, impulseVec, hitPoint)`.
3. **Hitstop (Sakurai):** congelar `AnimationMixer.timeScale` y el *step* local de atacante/víctima durante **`2–4 frames` (`33–66 ms`)** en ataques ligeros y **`6–10 frames` (`100–166 ms`)** en golpes pesados o *parry* perfecto. Durante la pausa siguen vivas las chispas VFX y una vibración visual (`±2–4 cm` solo en el mesh, **sin mover el collider**).
4. **Get-up blend:** al terminar el *stun*/ragdoll, capturar la pose mundial, decidir `get_up_front` o `get_up_back` según el signo de `dot(chestForward, WORLD_UP)` e inercializar / hacer *crossfade* durante **`0.30–0.45 s`**.

---

## 6. Animación Procedimental para Todo el Universo de UMBRAL NEXUS

Cada arquetipo combina geometría articulada (o futura malla `.glb`) con reglas matemáticas concretas para transmitir personalidad, masa y amenaza:

### 6.1 Héroe humanoide y Duendes (*Overgrowth* / Rosen, GDC 2014)
- David Rosen demostró en *Overgrowth* que **solo 13 poses clave** moduladas procedimentalmente (inclinación por velocidad, respiración, balance) producen combate y parkour sumamente expresivos.
- **Duendes (`hueco_duendes`):** cadencia nerviosa (`freq × 1.35`), rebote vertical `y = |sin(φ)| * amp`, inclinación frontal `pitch = clamp(v * 0.08, 0, 0.35)`, orejas/gorro con Spring Bones Verlet y **`squash-and-stretch` que conserva volumen** al saltar o aterrizar:
  $$s_y = 1 + e, \qquad s_x = s_z = \frac{1}{\sqrt{s_y}}$$

### 6.2 Bestias cuadrúpedas (`bosque_feerico` / `santuario_mitos`)
Fases normalizadas para `[FL, FR, BL, BR]`:
- **Walk:** `[0.0, 0.5, 0.25, 0.75]`
- **Trot:** `[0.0, 0.5, 0.5, 0.0]`
- **Gallop:** `[0.0, 0.1, 0.5, 0.6]`
- **Advertencia verificada de Rune Skovbo Johansen (2025):** en cuadrúpedos rápidos (galope), animar solo las patas resulta robótico; es indispensable ondular la **columna, el cuello y la cola** (FABRIK / Spring Bones) en contrafase al ciclo de zancada.

### 6.3 Dragón / Centinela alado (`santuario_mitos`)
- **Aleteo asimétrico** (bajada rápida de potencia, subida lenta de recuperación):
  $$\text{wingY} = \sin(\varphi - 0.35\cos\varphi), \qquad \text{fold} = \max(0, \sin\varphi)$$
- **Banking aerodinámico** proporcional a la velocidad angular $\omega_y$ y rapidez $v$:
  $$\text{roll} = \operatorname{clamp}(-\omega_y \cdot v \cdot k, -0.7, 0.7)$$
- En descenso (`vy < 0`), transición hacia *glide* con turbulencia suave de ruido Perlin/simplex.

### 6.4 Entidades serpentinas y tentáculos eldritch
- *Follow-the-leader* (restricción iterativa de distancia $d_0$ / FABRIK) sumado a onda viajera lateral en espacio local:
  $$\text{offset}_i = \sin(t \cdot \omega - i \cdot k_{\text{phase}}) \cdot A \cdot \left(\frac{i}{N}\right)^{1.5}$$

### 6.5 Arácnidos y bestias multipata
- ***Alternating tetrapod gait* (8 patas):** dividir en dos grupos `(L1, R2, L3, R4)` y `(R1, L2, R3, L4)`.
- Un pie solo inicia el paso cuando **(a)** su distancia al *rest target* proyectado supera `stepThreshold` y **(b)** el grupo opuesto está apoyado (*grounded*).
- Arco parabólico de zancada:
  $$y(u) = \operatorname{lerp}(y_0, y_1, u) + 4 \cdot h_{\text{step}} \cdot u (1 - u), \quad u \in [0, 1]$$
- El cuerpo flota en el promedio de altura de las patas suavizado con `criticalSpringExact`.

### 6.6 OVNIs, naves alienígenas y reliquias flotantes (`crater_ovni` / `anomalia_monolitos`)
- **Controlador PID de sustentación** usando raycast Jolt inferior para medir altura real $h$ frente a la objetivo $h^*$ ($e = h^* - h$):
  $$F_y = m g + K_p e + K_i \int e\,dt + K_d \dot{e}$$
  *(incluir límite **anti-windup** sobre la integral; el poder `Pulso Rúnico` perturba este error durante `4.0 s`).*
- **Banking:** inclinación proporcional a la aceleración horizontal `tilt = clamp(a_xz * k, -0.4, 0.4)`.
- **Tractor beam:** cono aditivo con *UV scrolling*, oscilación senoidal de radio y fuerza vertical real en Jolt sobre cuerpos `MOVING` y `CharacterVirtual`.
- **Runas orbitales:** $\text{pos}_i = \mathbf{c} + R\left[\cos(\omega t + \varphi_i), \; a\sin(2\omega t + \varphi_i), \; \sin(\omega t + \varphi_i)\right]$.

### 6.7 Mechs alienígenas articulados
- *Pelvis bobbing* marcado + pausa breve en el impacto de cada pie acompañada de partículas de polvo y *micro-shake* radial de cámara.
- El torso gira de forma independiente a las piernas usando un resorte crítico más pesado (`halflife ≈ 0.18 s`).

### 6.8 Combate, Poderes y VFX
- **Fases JSON externas:** `startup` → `active` (hitbox Jolt + cinta de estela *slash ribbon* UV fade) → `recovery`.
- **Telequinesis:** curvas Bézier de energía que unen la mano al `BodyID` agarrado por el controlador PD/PID.
- **Disolución rúnica/alienígena:** *fragment shader* con ruido 3D/simplex (`discard` cuando `noise < uDissolve`, borde emisivo brillante en `uDissolve + 0.08`).

---

## 7. Optimización de Mundo Abierto y Trampas Verificadas de `jolt-physics@1.1.2`

### 7.1 Presupuestos por entidad y restricciones SwiftShader WebGL2

Objetivo base: `60 FPS` en portátil medio (`30–60` en móvil) y ejecución fluida en Playwright/SwiftShader (sin GPU dedicada en CI):
- **Héroe / Jefes:** `15k–45k` triángulos, `40–65` huesos, texturas `1024–2048 px` KTX2.
- **NPCs / Bestias medianas:** `5k–15k` triángulos, `25–40` huesos, texturas `512–1024 px` KTX2.
- **Horda de duendes / fauna (instanciada):** `800–3,000` triángulos (LOD0) → `300–800` (LOD1), `16–24` huesos (o VAT / *bone-matrix texture*).
- **Draw calls totales:** `< 150–250` draw calls activos (usando `InstancedMesh`, `BatchedMesh` y atlas de materiales).
- **Guardarraíles gráficos en navegador/SwiftShader:** shadow maps moderados (`1024–2048`), `devicePixelRatio <= 2`, presets de calidad `Baja / Media / Alta` configurables desde UI.

### 7.2 `AnimationLOD` de 4 bandas y frustum culling

| Banda | Distancia ($D$) | Frecuencia Animación / IK | Física Secundaria |
| :--- | :---: | :--- | :--- |
| **LOD0 (Cerca)** | `0 – 20 m` | `60 Hz` (`AnimationMixer` + Foot IK + Look-At) | Spring Bones activos + Ragdoll disponible |
| **LOD1 (Media)** | `20 – 55 m` | `20–30 Hz` (*time-slicing* round-robin) | Sin Foot IK ni Spring Bones |
| **LOD2 (Lejos)** | `55 – 120 m` | `5–10 Hz` o **VAT / bone-matrix texture en GPU** | Solo raíz / cápsula simplificada |
| **LOD3 (Oculto)** | `> 120 m` o fuera de frustum | `0 Hz` (solo avanza lógica IA/estado) | Cuerpo dormido o desactivado en Jolt |

- **Advertencia Three.js:** ampliar `geometry.computeBoundingSphere()` con margen (o desactivar `frustumCulled`) en `SkinnedMesh` cuyas animaciones alejan vértices del origen para evitar desapariciones repentinas en los bordes de pantalla.

### 7.3 Multitudes: `InstancedMesh` vs. *Bone-Matrix Textures* vs. VAT

| Técnica | Estructura de Textura | Tamaño / Rendimiento Verificado | Mejor Uso en *UMBRAL NEXUS* |
| :--- | :--- | :--- | :--- |
| **`InstancedMesh` + rig simple** | Matrices de instancia | 1 draw call por pieza/malla compartida | *Fase 1* procedimental (horda de duendes y flora) |
| **Bone-Matrix Texture** | `N_huesos × N_frames` (`RGBA16F` / `RGBA32F`) | **24 huesos × 120 frames ≈ `46 KB`** en half-float; benchmark de multitud: **`401 → 17` draw submissions** | *Fase 2/3* para hordas esqueléticas de duendes y soldados alienígenas con blending entre 2 clips en vertex shader |
| **VAT Posicional (Vertex Animation Texture)** | `N_vértices × N_frames` (EXR / half-float, `NearestFilter`, sin mipmaps) | Con LOD por instancia (`InstancedMesh2` + `meshoptimizer`) se han demostrado **5,000 personajes (~76M → ~500K triángulos dibujados)** | Simulaciones sin esqueleto: enjambres, destrucción de monolitos, telas o magias horneadas en Houdini/Blender |

> **Guardarraíl anti-bug verificado en VAT / Bone-Matrix Textures:** al empaquetar varios clips en filas contiguas de la misma textura, el frame siguiente al último de un clip hace ***pop*** visual hacia el primer frame del clip adyacente. **Calcular siempre `frame0` y `frame1` acotados a `[clip.start, clip.end]` en CPU** y pasarlos explícitamente como atributos de instancia.

### 7.4 `ResourceTracker` y orden estricto de destrucción

Al descargar *chunks* del mundo abierto, un `ResourceTracker` libera `geometry.dispose()`, `material.dispose()`, `texture.dispose()` y cuerpos Jolt respetando este orden estricto:
**`constraints` → `bodies` (`RemoveBody`/`DestroyBody` o batch) → `CharacterVirtual` y *listeners* → `JoltInterface` → `JoltSettings`**.  
Verificar ausencia de fugas mediante `JoltInterface.prototype.sGetFreeMemory()` tras `500` ciclos *spawn/destroy*.

### 7.5 Tabla Completa de Trampas Empíricas Verificadas en `jolt-physics@1.1.2`

| # | Trampa / Limitación Verificada | Evidencia Empírica | Mitigación Obligatoria en *UMBRAL NEXUS* |
| :---: | :--- | :--- | :--- |
| 1 | **Aliasing de slot estático WebIDL** (`BodyID`, `RVec3`, `Vec3`, `Quat`) | `floor === sphere` es **`true`** tras dos llamadas a `CreateAndAddBody` (mismo puntero reutilizado) | Copiar inmediatamente `new Jolt.BodyID(tmp.GetIndexAndSequenceNumber())` o guardar `uint32`; extraer `x,y,z,w` a `Float32Array`. |
| 2 | **`SkeletonMapper` ausente** | `typeof Jolt.SkeletonMapper === "undefined"` en `1.1.2` (pese a figurar en README) | Hacer el retargeting animación → ragdoll en espacio de huesos de Three.js / JS. |
| 3 | ***Hair system* no expuesto en WASM** | Compute shaders no compatibles con binding JS de `JoltPhysics.js` (v5.6.0) | Usar **Spring Bones Verlet** en JS para capas, orejas, pelo y colas. |
| 4 | **`Jolt._malloc`, `Jolt._free`, `TempAllocator`, `JobSystem` no expuestos** | `Jolt._malloc === undefined`; `TempAllocator` es propiedad interna de `JoltInterface` | Usar `ArrayBodyID` y `HEAPF32` sobre buffers propiedad de Jolt (`GetTempAllocator()`). |
| 5 | **`DebugRendererJS` ausente en release y sin tipos TS** | `undefined` en `wasm-compat`; solo existe en `debug-wasm-compat` y sin entradas en `dist/types.d.ts` | Usar `debug-wasm-compat` solo en tests/dev; en producción construir `DebugOverlay` con `Jolt.ShapeGetTriangles` o wireframes Three.js. |
| 6 | **`mUserData` truncado a 32 bits** | `bcs.mUserData = 0x1_0000_0005` almacena `5` | Guardar solo `entityId: number` (`uint32`) indexado en `Map<number, EntityRef>`. |
| 7 | **`RVec3` es float32 (precisión simple)** | `RVec3(100000.123456789).GetX()` devuelve `100000.125` | Mantener el mundo dentro de `±2,000 m` (nuestro mundo: `512 m × 512 m`, rango `[-256, +256]`). |
| 8 | **`CharacterVirtual.ExtendedUpdate` no integra gravedad** | Sin actualización manual, el personaje quedó flotando en `y = 3.000` (`InAir`) | Llamar siempre `UpdateGroundVelocity()` → integrar gravedad si no está `OnGround` → `SetLinearVelocity()` → `ExtendedUpdate()`. |
| 9 | **`RotatedTranslatedShapeSettings` exige `ShapeSettings`** | Pasar un `CapsuleShape` provocó `RuntimeError: memory access out of bounds` | Pasar siempre `*ShapeSettings` (aplica también a `ScaledShapeSettings` y `OffsetCenterOfMassShapeSettings`). |
| 10 | **Incompatibilidad de `*-multithread`** | `SharedArrayBuffer = false` y `crossOriginIsolated = false` (sin COOP/COEP en GitHub Pages) | Usar **`jolt-physics/wasm-compat`** single-thread en producción y `debug-wasm-compat` en tests. |
| 11 | **Typo en README oficial para Vite** | Importar `"jolt-physics"` resuelve a `wasm-compat` (base64), no al `.wasm` externo | Si se quiere `.wasm` separado, importar específicamente `"jolt-physics/wasm"` con `locateFile`. |
| 12 | **Mutación dentro de `ContactListenerJS`** | Riesgo de corrupción/bloqueo durante `jolt.Step()` | Encolar comandos (`AddForce`, `RemoveBody`, rebote, daño) y aplicarlos **después** de `Step()`. |
| 13 | **`PhysicsMaterial` sin campos de fricción en JS** | Solo expone `GetRefCount`, `AddRef`, `Release` | Configurar fricción y restitución en `BodyCreationSettings` / `BodyInterface`. |
| 14 | **`DriveToPoseUsingKinematics` desincronizado** | Discussion #122: pasar `dt` variable lanza el ragdoll al espacio | Ejecutar siempre sincronizado con `FIXED_DT = 1/60`. |

---

## 8. Guía Paso a Paso de Aplicación Directa en UMBRAL NEXUS

### Fase 1 — Implementación Inmediata *Zero-Asset* (Procedimental en Three.js + Jolt)
*Objetivo:* juego 3D completo, responsivo y demostrable desde el primer commit sin esperar `.glb`.
1. **`src/physics/`:** bucle `fixed-timestep` (`FIXED_DT = 1/60`, `MAX_FRAME_DT = 0.1`), capas `0..6`, `BodyHandleTable` (`uint32`), `HeightFieldShapeSettings` + `MeshShapeSettings` + `ArrayBodyID`.
2. **`src/animation/`:** implementar módulos puros sin DOM:
   - `SpringMath.ts` (`criticalSpringExact`)
   - `IKSolver.ts` (Two-Bone IK + FABRIK)
   - `VerletSpringBone.ts` (capa, orejas de duende, cola)
   - `CombatFrames.ts` (máquina de fases `startup / active / recovery` + *hitstop*)
   - `AnimLOD.ts` (clasificador de 4 bandas + *time-slicing*)
3. **`src/entities/`:**
   - `PlayerController.ts` (`Jolt.CharacterVirtual` + `ExtendedUpdate` + gravedad manual + Foot IK 2 raycasts)
   - `ProceduralRigs.ts` (articulaciones jerárquicas con `Group`s y locomoción *Overgrowth*-style)
   - `GoblinHorde.ts` (`InstancedMesh` + *squash-and-stretch* + *Animation LOD*)
   - `Beasts.ts` (gait por fases Walk/Trot/Gallop o arácnido + IK sobre el `HeightField`)
   - `Dragon.ts` (aleteo asimétrico + *banking* + *glide*)
   - `UFO.ts` (controlador PID hover + *banking* + rayo tractor sobre cuerpos Jolt)
4. **`src/ui/AnimLabPanel.ts` (Laboratorio 3D en vivo):** controles conectados a `window.__UMBRAL_DEBUG__.labFlags`: `footIK`, `hitstop`, `debugPhysics`, `animLOD`, `ufoPID` y `quality` (`low / medium / high`).

### Fase 2 — Pipeline de Producción Blender / Mixamo / glTF 2.0
1. Crear o importar rigs cumpliendo `+Y up`, `1 m`, escala `(1,1,1)` y *Only Deform Bones*.
2. Retargetear clips de Mixamo a un esqueleto maestro por arquetipo.
3. Optimizar cada `.glb` con `gltf-transform` (**Meshopt + KTX2**, `--simplify false` en mallas animadas).
4. Sustituir `ProceduralRigs` por `SkinnedMesh` (`SkeletonUtils.clone()` o *Bone-Matrix Texture* para la horda de duendes), **conservando intactas** las capas de IK, Spring Bones, HFSM, *frame data* JSON y Jolt Physics.

### Fase 3 — Calidad AA / Indie Avanzada
1. Activar `Jolt.Ragdoll` con `DriveToPoseUsingMotors` en élites y jefes (*active ragdolls* + *get-up blend*).
2. Añadir *Mini Motion Matching* (`Float32Array < 250 KB` + `criticalSpringExact`).
3. Integrar **DQS selectivo** (`onBeforeCompile` o WebGPU/TSL) en articulaciones con torsión extrema.
4. Completar *streaming* de *chunks* del mundo abierto + *Animation LOD* completo + `ResourceTracker`.

---

## 9. Matriz de Pruebas Unitarias Matemáticas y Verificación

| Solver / Módulo | Prueba Unitaria Determinista (Vitest) | Criterio de Éxito / Invariante |
| :--- | :--- | :--- |
| **`IKSolver` (Two-Bone IK)** | Objetivos aleatorios sembrados dentro de `[|l1 - l2| + ε, l1 + l2 - ε]` | `|dist(endEffector, target)| < 1e-4`, `|len(upper) - l1| < 1e-5`, `|len(lower) - l2| < 1e-5`. |
| **`IKSolver` (FABRIK)** | Cadena de 6 segmentos hacia objetivos alcanzables e inalcanzables | Alcanzable: error `< 1e-3` en `≤ 10` iteraciones. Inalcanzable: extensión recta sin `NaN`. |
| **`SpringMath` (`criticalSpringExact`)** | Comparar `1` paso de `dt = 0.1 s` contra `10` pasos de `dt = 0.01 s` | Diferencia final `< 1e-4` (invarianza respecto al *timestep*). |
| **`SLERP / NLERP`** | Interpolar cuaterniones opuestos ($\mathbf{q}_0 \cdot \mathbf{q}_1 < 0$) | Toma siempre el arco más corto, norma unitaria `|‖q‖ - 1| < 1e-5`. |
| **`VAT / Bone-Matrix` Bounds** | Recorrer tiempos `[0, duration * 3]` con múltiples clips contiguos | `frame0` y `frame1` permanecen estrictamente dentro de `[clip.start, clip.end]`. |
| **`UFO PID Hover`** | Simular caída desde `12 m` hacia `h* = 8 m` + perturbación de `Pulso Rúnico` | Estabiliza en `±0.25 m` sin oscilación divergente; recupera tras la perturbación. |
| **`AnimLOD`** | Evaluar distancias `[5, 35, 80, 150] m` y bandera `inFrustum = false` | Devuelve exactamente `LOD0`, `LOD1`, `LOD2`, `LOD3`. |
| **Memoria Jolt (`sGetFreeMemory`)** | 500 ciclos de *spawn* + *destroy* de cuerpos/constraints en `debug-wasm-compat` | Memoria libre estabilizada sin drenaje monótono. |

**Validación de futuros assets glTF/GLB:**
```bash
npx @gltf-transform/cli inspect model.glb
npx gltf-validator model.glb
```
*(Éxito: 0 errores de esquema, escala `(1,1,1)`, `+Y up`, extensiones soportadas por `GLTFLoader` y texturas comprimidas en KTX2).*

**Verificación en ejecución (Three.js + Playwright):** comprobar en `window.__UMBRAL_DEBUG__` que `drawCalls < 250` con la horda activa, sin *desync* entre colliders Jolt (`debugPhysics = true`) y mallas visuales, y sin errores de consola.

---

## 10. Bibliografía y Fuentes Técnicas Verificadas

1. **Kavan, L., Collins, S., Zara, J., & O'Sullivan, C. (2007).** *"Skinning with Dual Quaternions"*, *Proc. I3D 2007*. [PDF](https://users.cs.utah.edu/~ladislav/kavan07skinning/kavan07skinning.pdf)
2. **Kavan, L., Collins, S., Zara, J., & O'Sullivan, C. (2008).** *"Geometric Skinning with Approximate Dual Quaternion Blending"*, *ACM TOG*. [PDF](https://users.cs.utah.edu/~ladislav/kavan08geometric/kavan08geometric.pdf)
3. **Shoemake, K. (1985).** *"Animating Rotation with Quaternion Curves"*, *SIGGRAPH Computer Graphics* 19(3):245–254. [DOI](https://doi.org/10.1145/325165.325242) · [PDF](https://www.engr.colostate.edu/ECE481A2/Readings/Rotation_Animation.pdf)
4. **Khronos Group.** *glTF 2.0 Specification*, [Spec](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) · [Morph Targets Tutorial](https://github.khronos.org/glTF-Tutorials/gltfTutorial/gltfTutorial_018_MorphTargets.html) · [Extensions Registry](https://github.com/KhronosGroup/glTF/blob/main/extensions/README.md) · [glTF 2.1 Blog](https://www.khronos.org/blog/introducing-gltf-2.1-with-complex-scenes)
5. **Three.js Documentation.** [`GLTFLoader`](https://threejs.org/docs/pages/GLTFLoader.html) · [`KTX2Loader`](https://threejs.org/docs/pages/KTX2Loader.html) · [`AnimationMixer`](https://threejs.org/docs/pages/AnimationMixer.html) · [`AnimationAction`](https://threejs.org/docs/pages/AnimationAction.html) · [`AnimationUtils`](https://threejs.org/docs/pages/AnimationUtils.html) · [`SkeletonUtils`](https://threejs.org/docs/pages/module-SkeletonUtils.html) · [`InstancedMesh`](https://threejs.org/docs/pages/InstancedMesh.html) · [`BatchedMesh`](https://threejs.org/docs/pages/BatchedMesh.html)
6. **glTF Transform.** *CLI & API de optimización (Meshopt, KTX2, prune, dedup)*. [gltf-transform.dev](https://gltf-transform.dev/)
7. **Rouwe, J. — Jolt Physics & `JoltPhysics.js`.** [Architecture Docs v5.0.0](https://jrouwe.github.io/JoltPhysicsDocs/5.0.0/index.html) · [`Ragdoll` Class](https://jrouwe.github.io/JoltPhysicsDocs/5.0.0/class_ragdoll.html) · [Jolt Main Docs](https://jrouwe.github.io/JoltPhysics/) · [JoltPhysics.js Releases](https://github.com/jrouwe/JoltPhysics.js/releases) · [Discussion #122 (`DriveToPoseUsingKinematics`)](https://github.com/jrouwe/JoltPhysics.js/discussions/122)
8. **Holden, D., Kanoun, O., Perepichka, M., & Popa, T. (2020).** *"Learned Motion Matching"*, *ACM TOG*. [PDF](https://theorangeduck.com/media/uploads/other_stuff/Learned_Motion_Matching.pdf)
9. **Holden, D. (2021 / 2023 / 2026).** *"Spring-It-On" (Exact Springs)* [Artículo](https://theorangeduck.com/page/spring-roll-call) · *"Fitting Code Driven Displacement Revisited"* [Artículo](https://theorangeduck.com/page/fitting-code-driven-displacement-revisited) · *Inertialization & Dead Blending* [Análisis](https://animforgesystems.com/blog/inertialization-and-dead-blending.html)
10. **Epic Games.** *Unreal Engine Pose Search API* (referencia industrial de *Motion Matching*). [Docs](https://dev.epicgames.com/documentation/unreal-engine/API/PluginIndex/PoseSearch)
11. **Aristidou, A., & Lasenby, J. (2011).** *"FABRIK: A fast, iterative solver for the Inverse Kinematics problem"*, *Graphical Models* 73(5):243–260. [PDF](https://www.andreasaristidou.com/publications/papers/FABRIK.pdf)
12. **Aristidou, A., Lasenby, J., Chrysanthou, Y., & Shamir, A. (2018).** *"Inverse Kinematics Techniques in Computer Graphics: A Survey"*. [PDF](https://andreasaristidou.com/publications/papers/IK_survey.pdf)
13. **Jakobsen, T. (2001).** *"Advanced Character Physics"*, GDC 2001. [PDF](https://achrafkassioui.com/library/Thomas-Jakobsen-Advanced-Character-Physics-2001.pdf) · Estándar `VRMC_springBone` ([ADR-316](https://adr.decentraland.org/adr/ADR-316))
14. **Rosen, D. — Wolfire Games (2014).** *"An Indie Approach to Procedural Animation"*, GDC 2014. [GDC Vault](https://gdcvault.com/play/1020049/Animation-Bootcamp-An-Indie-Approach)
15. **Johansen, R. S. (2009 / 2025).** Tesis *Automated Semi-Procedural Animation for Character Locomotion* [PDF](https://runevision.com/thesis/rune_skovbo_johansen_thesis.pdf) · *"Procedural Creature Progress 2021–2024"* [Blog 2025](https://blog.runevision.com/2025/01/procedural-creature-progress-2021-2024.html)
16. **Blanc, G. — `ozz-animation`.** Librería C++17 / WASM de animación esquelética orientada a datos. [GitHub](https://github.com/guillaumeblanc/ozz-animation)
17. **VAT & Multitudes en Three.js.** [Houdini VAT 3.0 → Three.js](https://threejsresources.com/3d-software/houdini-to-three-js) · [Caso real VAT `ARCHITECTURE.md`](https://github.com/alzin/The-Great-Mosque-of-Mecca-Masjid-al-Haram/blob/main/ARCHITECTURE.md) · [Benchmark `threeforge`](https://npm.io/package/threeforge)
