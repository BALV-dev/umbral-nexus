# 04 — Bestiario Mágico y Alienígena: UMBRAL NEXUS — Crónicas de la Fractura

> **Documento Maestro de Criaturas, Híbridos, Máquinas y Entidades Míticas**  
> **Proyecto:** *UMBRAL NEXUS — Crónicas de la Fractura*  
> **Referencia técnica:** `src/entities/`, `src/animation/`, `src/ai/`, `PROJECT.md` (`jolt-physics@1.1.2`)  
> **Idioma:** Español  

---

## 1. Taxonomía de *La Fractura*

Toda entidad viviente, espectral o mecánica de la Cuenca del Umbral pertenece a una cadena evolutiva e industrial nacida de **La Resonancia del Umbral**. No hay monstruos aleatorios: los duendes mutaron por la dieta de *Hongo Vespero*, las bestias absorbieron sangrado rúnico o criogénico, los mitos quedaron atrapados entre dos métricas y las máquinas Xenón obedecen directivas corrompidas por el *Coro del Eco*.

Este bestiario cataloga **14 entidades** divididas en cinco linajes:
1. **Duendes del Cobre y el Plasma** (3)
2. **Bestias Mágicas de la Cuenca** (4)
3. **Mitos y Leyendas Primordiales** (2)
4. **Unidades Alienígenas / Sci-Fi Xenón** (3)
5. **Híbridos y Anomalías de Convergencia** (2)

---

## 2. Tabla Resumen Cruzada (Bioma × Facción × Rol IA × Técnica de Animación)

| # | ID | Criatura / Entidad | Bioma Principal | Facción | Rol Táctico IA (`HFSM`) | Técnica de Animación 3D Procedimental | Mecánica Física Jolt Clave |
|---|---|---|---|---|---|---|---|
| 1 | `duende_saqueador` | **Duende Saqueador** | `hueco_duendes` | `colmillo_cobre` | Flanqueador / Horda / Falsa rendición | `InstancedMesh` + Animation LOD + *squash-and-stretch* + ciclo bípedo ágil | Cápsula `Layer.ENEMY`, empuje de barricadas, *ragdoll* de impulso al caer |
| 2 | `duende_alquimista` | **Duende Alquimista de Plasma** | `hueco_duendes` (y `crater_ovni`) | `colmillo_cobre` | Artillero de área / Saboteador | `InstancedMesh` + pose de lanzamiento balístico + Spring Bone Verlet en alforja | Proyectiles físicos parabólicos (`Layer.PROJECTILE`) y barriles detonables |
| 3 | `duende_chaman` | **Duende Chamán Tramposo** | `hueco_duendes` | `colmillo_cobre` | Controlador / Emboscada / Señuelo | Rig articulado con báculo resonante + oscilación ritual + `criticalSpringExact` | Despliegue de sensores señuelo y ondas radiales de *empuje* |
| 4 | `lobo_runico` | **Lobo Rúnico** | `bosque_feerico` | Neutral / Manada | Acechador / Caza coordinada en pinza | *Gait* cuadrúpedo por fases (trote/galope) + Two-Bone IK en patas + cola Verlet | `CastRay` LOS de rastreo, salto balístico, empuje lateral |
| 5 | `aracnido_cristalino` | **Arácnido Cristalino** | `hueco_duendes` / `anomalia_monolitos` | Neutral / Hostil | Emboscador vertical / Control de espacio | **FABRIK / Multi-Leg IK** alternado sobre 6–8 apoyos + *bobbing* abdominal | Raycasts de apoyo normal al terreno (`HeightField`), trepado de pendientes |
| 6 | `espectro_umbral` | **Espectro del Umbral** | `santuario_mitos` / Noche global | `centinelas_santuario` / Errante | Hostigador fásico / Drenaje mental | Flotación sinoidal + capas translúcidas Verlet + deformación de malla vertical | Gravedad reducida local (`setGravityFactor`), intangible parcial hasta *Pulso Rúnico* |
| 7 | `ciervo_estelar` | **Ciervo Estelar (*Aurel*)** | `bosque_feerico` | `circulo_telares` | Guía pacífico / Barómetro de Corrupción | *Gait* elegante cuadrúpedo + Two-Bone Foot IK + corona de partículas anclada | Sensor de proximidad pasivo (`mIsSensor = true`); evade colisión sin dañar |
| 8 | `dragon_estelar` | **Dragón-Espectro Estelar (*Valdrik*)** | `santuario_mitos` | `centinelas_santuario` | Jefe mítico / Prueba de simetría | **Aleteo asimétrico + *banking* aéreo** + cuello/cola en cadena elástica | Cuerpos cinemáticos/hitbox segmentados, impulso radial de ráfaga y *hitstop* |
| 9 | `golem_monolito` | **Golem de Monolito** | `anomalia_monolitos` | `centinelas_santuario` / Neutral | Tanque pesado / Guardián de puzle | Ciclo bípedo lento con *squash* de impacto + bloques flotantes orbitales | Alta masa, inmune a empujes débiles; vulnerable a impacto de roca *Telequinesis* |
| 10 | `ovni_cosechador` | **OVNI Cosechador** | `crater_ovni` (patrulla global) | `cohorte_xenon` | Patrulla aérea / Abducción / Bombardeo | **PID Hover + *banking* dinámico** + rotación de anillo inferior | Rayo tractor PID que levanta cuerpos `BodyID` reales (`Layer.MOVING`/`PLAYER`) |
| 11 | `dron_sonda` | **Dron Sonda Holográfico** | `crater_ovni` / `bosque_feerico` | `cohorte_xenon` | Explorador / Escáner / Alarma | Inclinación amortiguada (`criticalSpringExact`) + cono volumétrico láser | `CastRay` continuo para detección LOS y disparo de precisión tipo *hitscan* |
| 12 | `mech_centinela` | **Mech Centinela Xenón** | `crater_ovni` | `cohorte_xenon` | Artillería pesada / Bloqueo de paso | Cinemática inversa bípeda pesada (Two-Bone IK) + retroceso de torso | Alta inercia, escudo frontal direccional, reacción física ante *Blaster* / *Pulso* |
| 13 | `hidra_espora` | **Hidra de Espora y Plasma** | Frontera `hueco_duendes`–`crater_ovni` | Fauna mutante | Guardián de nido / Control de zona | Múltiples cuellos resueltos con **FABRIK** independiente + respiración inflada | Múltiples cápsulas de colisión; derrama charcos de plasma corrosivo / empuje |
| 14 | `eco_tejedor` | **Eco Resonante del Tejedor** | `anomalia_monolitos` (y Acto III) | `coro_eco` | Ilusionista / Jefe final / Espejo del jugador | Silueta replicada del rig del jugador + desfase cromático + clones *Velo* | Invierte `setGravityFactor` en arena `0G` y manipula escombros por *Telequinesis* |

---

## 3. Fichas Detalladas — Linaje I: Duendes del Cobre y el Plasma

### 3.1. Duende Saqueador (`duende_saqueador`)
- **Bioma:** `hueco_duendes` (y partidas de asalto nocturno en `bosque_feerico` y bordes de `crater_ovni`).
- **Lore:** Soldado raso del **Clan Colmillo de Cobre**. Bajito, encorvado y asombrosamente veloz, viste hombreras hechas de latas de refrigerante Xenón y blande cuchillas de cobre reforzado. Sobrevive recolectando tornillos, baterías agotadas y cualquier reliquia que pueda venderse por medio plato de pasta de *Hongo Vespero*.
- **Rol táctico e IA (`HFSM`):** `PATRULLA → ACECHO → FALSA_RENDICIÓN / EMBOSCADA → COMBATE_HORDA → HUIDA`. Rara vez ataca solo: rodea en arcos de 3 a 5 individuos. Cuando su vida baja del 35% o se ve superado en número, puede **fingir rendición** (alzar las manos y arrojar una daga falsa) mientras espera que un *Chamán* o *Alquimista* lance la trampa.
- **Debilidades:** Vulnerable al empuje radial de *Onda Gravitatoria* y a combos rápidos de *Espada Rúnica* (*hitstop* pronunciado que interrumpe sus golpes). *Pulso Rúnico* anula su estado de falsa rendición al delatar su postura agresiva oculta.
- **Drops / Crafteo:** *Chatarra Refinada*, *Cobre Vivo*, *Provisiones* menores y monedas de trueque del Hueco.
- **Mecánica física Jolt:** Cápsula ágil en `Layer.ENEMY`; susceptible de ser agarrada brevemente si se aturde o desplazada contra barricadas apilables (`Layer.MOVING`), causando daño por impacto colateral.
- **Animación 3D procedimental:** Renderizado en lotes mediante **`InstancedMesh`** con **Animation LOD** (frecuencia de evaluación completa cerca de cámara, reducida a distancia) y exageración ***squash-and-stretch*** en saltos y golpes de retroceso.

### 3.2. Duende Alquimista de Plasma (`duende_alquimista`)
- **Bioma:** `hueco_duendes` y incursiones furtivas en `crater_ovni`.
- **Lore:** Especialista obsesionado con destilar savia de *Hongo Vespero* en matraces reciclados de cápsulas Xenón. Suele tener las cejas chamuscadas y un tanque a la espalda que gorgotea en verde fosforescente. Sus bombas no están pensadas para ser limpias, sino para compensar la diferencia de tamaño contra mechs y guerreros rúnicos.
- **Rol táctico e IA:** Mantiene distancia media (`10–18 m`), busca altura o barricadas y lanza frascos de plasma inestable en arco. Si el jugador se acerca demasiado, entra en pánico y huye dejando caer un bote humeante.
- **Debilidades:** Un disparo preciso de *Blaster Alien* (`CastRay`) o *Báculo Astral* en su tanque dorsal provoca una detonación física que afecta a los duendes adyacentes.
- **Drops / Crafteo:** *Células de Plasma Defectuoso*, extracto de *Hongo Vespero*, componentes para bombas caseras y recarga de munición.
- **Mecánica física Jolt:** Sus proyectiles siguen trayectorias parabólicas con gravedad real (`Layer.PROJECTILE`) y al impactar generan impulsos radiales (`overlapSphere` + `applyImpulse`) que derriban coberturas de madera y barriles cercanos.
- **Animación 3D procedimental:** Pose superior de lanzamiento mezclada sobre desplazamiento lateral (*upper/lower blend*), con frascos/alforja oscilando mediante **Verlet Spring Bones** en JS y ligero encogimiento de hombros antes de cada tiro (*anticipation frames*).

### 3.3. Duende Chamán Tramposo (`duende_chaman`)
- **Bioma:** `hueco_duendes` (líder táctico de escuadrón).
- **Lore:** Los antiguos chamanes del Hueco leían esporas y ecos; los actuales mezclan esa tradición con emisores rotos de hologramas Xenón robados de *Drones Sonda*. Son los maestros de escena detrás de los engaños de **Grizk el Doblapactos**.
- **Rol táctico e IA:** Nunca encabeza la carga. Proyecta **duendes señuelo falsos** para distraer al jugador, potencia la moral de los *Saqueadores* y activa cargas escondidas cuando un blanco confía en una "rendición".
- **Debilidades:** *Pulso Rúnico* destruye instantáneamente sus señuelos holográficos y lo deja aturdido `2,5 s`.
- **Drops / Crafteo:** *Esquirlas de Eco* menores, *Cobre Vivo* puro, pergaminos de mejora para *Velo de Ilusión*.
- **Mecánica física Jolt:** Despliega balizas de sensor (`mIsSensor = true`) que disparan la trampa cuando `Layer.PLAYER` cruza su perímetro, registrando una alerta en `ManipulationSystem` (`deceptionAlerts`).
- **Animación 3D procedimental:** Rig articulado con báculo de tres anillos giratorios, transición de postura amortiguada con **`criticalSpringExact`** y gestos de conjuro sincopados que marcan claramente el instante de interrupción (*telegraphing*).

---

## 4. Fichas Detalladas — Linaje II: Bestias Mágicas de la Cuenca

### 4.1. Lobo Rúnico (`lobo_runico`)
- **Bioma:** `bosque_feerico` (especialmente al amanecer y en las fronteras con `santuario_mitos`).
- **Lore:** Descendientes de lobos grises que durante la *Guerra del Éter* bebieron agua cargada con polvo de runa y filtraciones del cráter. A lo largo de su espina dorsal brotan crestas óseas bioluminiscentes con ángulos geométricos que actúan como antenas pasivas del Nudo Ley.
- **Rol táctico e IA:** `PATRULLA → RASTREO → FLANQUEO_EN_MANADA → EMBESTIDA`. Dos lobos mantienen la mirada del jugador mientras el tercero busca la espalda usando cobertura (`CastRay` LOS). Si el alfa cae o recibe un *Pulso Rúnico* cuando porta un transmisor corrupto (misión secundaria), la manada retrocede.
- **Debilidades:** El fuego/plasma del *Blaster Alien* satura sus antenas dorsales; un bloqueo/esquiva en el instante de recuperación tras su salto abre una ventana limpia de contraataque con la *Espada Rúnica*.
- **Drops / Crafteo:** *Savia Rúnica* coagulada, piel resistente para mejoras de supervivencia (`Vida` / abrigo) y fragmentos de glifo.
- **Mecánica física Jolt:** Salto balístico calculado desde distancia real, empuje lateral al impactar y respeto estricto de pendientes `HeightField`.
- **Animación 3D procedimental:** ***Gait* cuadrúpedo por fases** (trote diagonal ↔ galope en suspensión) con **Two-Bone IK** en las cuatro patas contra el terreno, inclinación de columna al girar y cola/pelaje dorsal simulados con **Verlet Spring Bones**.

### 4.2. Arácnido Cristalino (`aracnido_cristalino`)
- **Bioma:** Cavidades húmedas de `hueco_duendes` y márgenes basálticos de `anomalia_monolitos`.
- **Lore:** Antiguas arañas de cueva que anidaron cerca de esquirlas de *Materia-Eco*. Su quitina incorporó cuarzo piezoeléctrico translúcido capaz de reflejar haces láser y almacenar chispas gravitatorias en el abdomen.
- **Rol táctico e IA:** Emboscador territorial. Se mantiene inmóvil camuflado contra taludes empinados; salta cuando la presa entra en rango de `overlapSphere`, alternando ráfagas de púas cristalinas y retrocesos laterales rápidos.
- **Debilidades:** Su abdomen brillante es vulnerable al *Báculo Astral* y a la **Espada Rúnica**. Los ataques de impacto físico rompen su coraza temporalmente, deshabilitando su escudo refractivo.
- **Drops / Crafteo:** *Cristales de Condensación*, filamento piezoeléctrico para *Telequinesis* avanzada.
- **Mecánica física Jolt:** Consulta múltiples `CastRay` radiales desde su chasis hacia el suelo y muros inclinados para orientar su cuerpo con la normal local del `HeightField` y mantener agarre en rampas donde otras criaturas resbalarían.
- **Animación 3D procedimental:** Solucionador **FABRIK / Multi-Leg IK alternado (trípode/ondulación)**: cada pata solo da un paso cuando su distancia a la posición ideal en el mundo supera un umbral, generando una locomoción orgánica, inquietante y 100% adaptada al relieve.

### 4.3. Espectro del Umbral (`espectro_umbral`)
- **Bioma:** `santuario_mitos` y cualquier bioma durante la **Noche de los Ecos**.
- **Lore:** Eco residual de los antiguos guardianes y exploradores cuyas mentes quedaron fragmentadas por la descarga del *Nexo Xenón*. No son fantasmas clásicos: son **patrones de memoria atrapados en ondas estacionarias** del Nudo Ley que confunden al vivo con el culpable de la Caída.
- **Rol táctico e IA:** Flota ignorando obstáculos bajos, se desmaterializa brevemente para flanquear y emite un zumbido que incrementa la `Corrupción` del jugador si permanece demasiado cerca sin escudarse.
- **Debilidades:** Mientras está desfasado reduce el daño físico de la *Espada Rúnica*; **usar *Pulso Rúnico* o proyectiles del *Báculo Astral*** lo solidifica al instante haciéndolo extremadamente vulnerable.
- **Drops / Crafteo:** *Polvo Astral*, *Esquirlas de Eco* purificables y recarga instantánea de `Energía`.
- **Mecánica física Jolt:** Opera con `setGravityFactor(0.1)` en fase espectral y cambia a masa sólida normal al quedar expuesto por *Pulso Rúnico*, permitiendo entonces arrojarlo con *Onda Gravitatoria*.
- **Animación 3D procedimental:** Levitación sinoidal amortiguada, estela de jirones translúcidos animada por **Verlet Spring Bones** en JS y torsión radial del torso durante sus ataques de drenaje.

### 4.4. Ciervo Estelar — *Aurel y sus Avatares* (`ciervo_estelar`)
- **Bioma:** `bosque_feerico` (ocasionalmente en los claros altos de `santuario_mitos`).
- **Lore:** Manifestación viva del propio *Nudo Ley Primordial*. La leyenda asegura que nació cuando el primer druida trazó un círculo perfecto de silencio sobre el valle. Su cornamenta actúa como una pequeña constelación portátil de esporas de luz.
- **Rol táctico e IA:** **Pacífico / Esquivo.** No ataca jamás. Evalúa en tiempo real la `Corrupción` del protagonista: si es baja (`< 35%`), se aproxima a distancia respetuosa, inclina la cabeza y proyecta un aura curativa (`+Energía`, `+Aguante`, `-Corrupción`); si es alta (`>= 60%`), emprende una fuga veloz dejando un rastro violeta de advertencia.
- **Debilidades:** Inmortal narrativamente en modo normal (desvanece en luz si se le ataca). Dañarlo voluntariamente dispara `+25 Corrupción` y vuelve hostil al *Círculo de los Telares*.
- **Drops / Recompensas:** *Bendición del Claro* (bufo temporal de regeneración) y *Sello de Luz* para desbloquear pistas del Final A.
- **Mecánica física Jolt:** Sensor perimetral suave (`mIsSensor = true`) y evitación predictiva mediante `CastRay` para no quedar jamás atorado en árboles o rocas.
- **Animación 3D procedimental:** *Gait* de trote suspendido elegante con **Two-Bone Foot IK** en las cuatro extremidades, orejas reactivas a la posición del jugador y *banking* ligero en giros amplios.

---

## 5. Fichas Detalladas — Linaje III: Mitos y Leyendas Primordiales

### 5.1. Dragón-Espectro Estelar — *Valdrik* (`dragon_estelar`)
- **Bioma:** `santuario_mitos` (tras la puerta con bisagra `HingeConstraint`).
- **Lore:** El guardián milenario del Juramento. Durante la *Batalla de la Bisagra Quebrada* (Año 89 d.F.), Valdrik tragó la onda expansiva de un condensador Xenón para evitar la destrucción total del altar. Desde entonces la mitad de su ser es escama y hueso real, y la otra mitad es plasma turquesa desfasado atrapado en suspensión gravitatoria.
- **Rol táctico e IA (Jefe / Prueba Mítica):**
  - *Fase Aérea:* Describe órbitas sobre las doce columnas del santuario, ejecuta pasadas en picado (*banking*) y barre el suelo con aliento de plasma ionizado.
  - *Fase Terrestre:* Aterriza generando una onda expansiva física; alterna barridos de cola y zarpazos con amplios marcos de *recovery* donde el jugador puede golpear o proyectar *Pulso Rúnico*.
  - *Resolución Alternativa (Pacto):* Si la `Corrupción` es inferior al `50%`, el jugador puede apaciguar su núcleo torácico usando *Pulso Rúnico* en tres ventanas concretas, superando la prueba sin matar al legendario.
- **Debilidades:** El *Pulso Rúnico* estabiliza su flanco espectral durante `4 s`. Las columnas del altar bloquean su aliento de plasma.
- **Drops / Recompensas:** *Corazón de Éter Antiguo* (Reliquia 4), *Acero Astral* y alianza definitiva en el Acto III si se le perdona.
- **Mecánica física Jolt:** Onda expansiva radial en cada aterrizaje (`applyImpulse` en `overlapSphere`), hitboxes segmentados para torso/cabeza/cola y *hitstop* de impacto marcado en sus colisiones pesadas.
- **Animación 3D procedimental:** **Aleteo asimétrico** (el ala espectral mantiene una cadencia ligera de desfase respecto al ala física), ***banking* automático** proporcional a la velocidad angular en vuelo, y cadena de cuello/cola estabilizada por resortes críticos (**`criticalSpringExact`**).

### 5.2. Golem de Monolito (`golem_monolito`)
- **Bioma:** `anomalia_monolitos`.
- **Lore:** Centinelas pétreos tallados en la Era del Pacto Mítico cuya arquitectura de runas resonantes absorbió por accidente la energía negativa de *La Fractura*. Sus extremidades no están unidas por carne ni tendones, sino por **puentes de torsión gravitatoria invisible**.
- **Rol táctico e IA:** Guardián de choque lento e implacable. Avanza protegiendo los zócalos gravitatorios de la zona `0G`, golpea el suelo produciendo vibraciones radiales y lanza bloques arrancados del entorno.
- **Debilidades:** Los ataques ligeros rebotan parcialmente en su caparazón de basalto. La estrategia óptima combina **Onda Gravitatoria** o lanzar escombros sueltos con **Telequinesis** para desequilibrar su núcleo flotante antes de rematarlo con la *Espada Rúnica* o el *Blaster Alien*.
- **Drops / Crafteo:** *Polvo de Masa Negativa*, *Basalto Rúnico* y planos de mejora para la *Espada Rúnica* (en la misión secundaria del golem pacífico).
- **Mecánica física Jolt:** Alta masa (`Layer.ENEMY`), resistencia al knockback ligero y disparo de proyectiles de roca con colisión rígida real que pueden ser **atrapados en pleno vuelo** por el jugador mediante *Telequinesis*.
- **Animación 3D procedimental:** Separación articulada de hombro-antebrazo-puño mediante anclajes elásticos flotantes, *bobbing* lento sincronizado con el campo `0G` y potente efecto de anticipación/*follow-through* en cada puñetazo contra el suelo.

---

## 6. Fichas Detalladas — Linaje IV: Unidades Alienígenas / Sci-Fi Xenón

### 6.1. OVNI Cosechador (`ovni_cosechador`)
- **Bioma:** `crater_ovni` (con patrullas rasantes sobre todo el mapa, especialmente al Crepúsculo).
- **Lore:** Embarcación autónoma de extracción enviada por la red orbital del *Nexo Xenón* para recuperar Materia-Eco y células de plasma fugadas. A causa del pulso armónico emitido desde `santuario_mitos`, estas unidades suelen sufrir derivas peligrosas en sus algoritmos de estabilización, zumbando a baja altura sobre el lago y los campamentos duendes.
- **Rol táctico e IA:** `ÓRBITA_BÚSQUEDA → ESCANEO → ABDUCCIÓN_TRACTOR → BOMBARDAMIENTO_DEFENSIVO`. Fija su cono luminoso sobre barriles de plasma, chatarra valiosa o el propio jugador; activa el **rayo tractor** intentando alzar y arrojar al objetivo desde altura.
- **Debilidades:** El *Blaster Alien* sobrecarga sus inductores inferiores. Un *Pulso Rúnico* oportuno o un barril detonado lanzado con *Telequinesis* desestabiliza su controlador PID, haciéndolo oscilar bruscamente o estrellarse brevemente.
- **Drops / Crafteo:** *Aleación Xenón* de alta pureza, *Células de Plasma Estabilizado* y núcleos de calibración.
- **Mecánica física Jolt:** Controlado por un **regulador PID de sustentación (*hover*)** que emite impulsos/fuerzas continuas para mantener altura deseada sobre el terreno (`CastRay` vertical), más un **rayo tractor PID** real que **levanta cuerpos físicos `BodyID`** (`Layer.MOVING` e incluso `PLAYER` si no logra escapar con *Onda Gravitatoria*).
- **Animación 3D procedimental:** ***Banking* dinámico** acoplado a la aceleración lateral (se inclina hacia el vector de viraje), anillo giratorio contrarrotante con iluminación pulsante proporcional a la carga del rayo tractor y vibración de falla cuando pierde estabilidad al crepúsculo.

### 6.2. Dron Sonda Holográfico (`dron_sonda`)
- **Bioma:** `crater_ovni` y vuelos de reconocimiento sobre `bosque_feerico`.
- **Lore:** Ojos y oídos flotantes de **VEX-0 / Aetherion**. Aunque su carcasa blanca parece inofensiva, transmiten continuamente mapas térmicos, niveles de `Corrupción` y registros de conversación hacia el *Coro del Eco*.
- **Rol táctico e IA:** `PATRULLA → ESCANEO_HOLOGRÁFICO → ALERTA → FUEGO_PRECISIÓN`. Si detecta al jugador mediante `CastRay` LOS fuera de cobertura, fija su haz ámbar y llama refuerzos cercanos (Mechs o un OVNI).
- **Debilidades:** Muy frágil frente a *Blaster Alien*, *Báculo Astral* o un escombro arrojado con *Telequinesis*. *Velo de Ilusión* permite burlar su cono de escaneo con facilidad.
- **Drops / Crafteo:** Lentes ópticas (para *Báculo* o mejoras de escaneo), micro-células de `Energía` y fragmentos de registro.
- **Mecánica física Jolt:** Cuerpo ligero con sustentación amortiguada y `CastRay` continuo para barrido visual/láser de bloqueo por obstáculos reales.
- **Animación 3D procedimental:** Inclinación predictiva de cabeceo/alabeo resuelta con **`criticalSpringExact`**, giro de anillo óptico y transición de color de haz (cian = neutro, ámbar = sospecha, rojo = combate).

### 6.3. Mech Centinela Xenón (`mech_centinela`)
- **Bioma:** `crater_ovni` (custodiando el casco partido y el Lago de Plasma; variante única: **Thane Korath-9**).
- **Lore:** Unidad bípeda pesada de infantería colonial diseñada originalmente para contener fugas de reactor y proteger a la tripulación del arca. Tras 187 años de lluvia y parches contradictorios enviados por *Aetherion*, la mayoría funcionan en modo hostil automático; solo **Korath-9** conserva suficiente coherencia lógica para dudar.
- **Rol táctico e IA:** `VIGILANCIA → DESPLIEGUE_ESCUDO → RÁFAGA_COBERTURA → CARGA_CORTA`. Protege el frente con un campo hexagonal deflector y obliga al jugador a flanquear, desactivar su escudo con *Pulso Rúnico* o usar física vertical.
- **Debilidades:** Espalda/ventilación térmica expuesta; vulnerabilidad crítica ante sobrecarga de *Pulso Rúnico* seguida de *Blaster Alien*. En el caso de **Korath-9**, la evidencia de la *Caja Negra #04* permite desactivarlo pacíficamente y sumarlo como aliado.
- **Drops / Crafteo:** *Aleación Xenón* pesada, *Células de Plasma Estabilizado* y blindaje de alto nivel.
- **Mecánica física Jolt:** Alta masa, colisión sólida con el escudo direccional y fuerte retroceso visible al recibir impactos de *Onda Gravitatoria* concentrada.
- **Animación 3D procedimental:** **Two-Bone IK bípedo pesado** sincronizado con pasos rítmicos que sacuden sutilmente la cámara cercana, amortiguación de cadera al pisar y retroceso de torso/*turret aim* independiente hacia el jugador.

---

## 7. Fichas Detalladas — Linaje V: Híbridos y Anomalías de Convergencia

### 7.1. Hidra de Espora y Plasma (`hidra_espora`)
- **Bioma:** Zona de transición contaminada entre `hueco_duendes` y `crater_ovni`.
- **Lore:** La consecuencia más perturbadora de la filtración subterránea del Lago de Plasma. Un micelio gigante de *Hongo Vespero* se enraizó en un cadáver de reactor y desarrolló tres zarcillos bioluminiscentes capaces de bombear savia alcalina supercalentada. Los duendes la veneran con terror y arrojan sobras para mantenerla lejos del campamento.
- **Rol táctico e IA:** Enemigo semi-estacionario de control de área. Sus tres cuellos atacan de forma independiente (uno escupe plasma, otro embiste en barrido y el tercero libera nubes de esporas que emborronan la visión).
- **Debilidades:** Cuando uno de los bulbos se abre para inhalar antes de disparar, es extremadamente vulnerable a impactos de *Báculo Astral* y *Espada Rúnica*.
- **Drops / Crafteo:** *Glándula de Espora Estabilizada* (clave para el remedio de **Sora**), *Hongo Vespero* de grado máximo y *Células de Plasma*.
- **Mecánica física Jolt:** Base anclada (`NON_MOVING`/cinemática) con múltiples hitboxes móviles a lo largo de cada cuello y charcos que alteran fricción/daño en el terreno.
- **Animación 3D procedimental:** Tres cadenas independientes resueltas mediante **FABRIK** en tiempo real para rastrear al jugador de forma fluida, orgánica y sin cruces rígidos, más expansión/contracción radial del bulbo antes de cada ataque.

### 7.2. Eco Resonante del Tejedor (`eco_tejedor`)
- **Bioma:** `anomalia_monolitos` (y apariciones breves en el clímax del Acto II y Acto III).
- **Lore:** No es una criatura nacida en el planeta ni fabricada en una línea Xenón. Es la proyección de combate del **Tejedor de Ecos** (y de la propia memoria copiada del jugador). Cada Eco tiene la silueta exacta de Kael/Lyra, pero fragmentada en bandas de interferencia púrpura-cian que repiten frases oídas durante la campaña.
- **Rol táctico e IA:** Replica los movimientos, armas y trucos del protagonista: usa versiones oscuras de *Velo de Ilusión* para crear **clones falsos**, manipula escombros libres y aprovecha la burbuja de baja gravedad para flanquear en el eje vertical.
- **Debilidades:** Solo **uno** de los clones proyecta distorsión armónica real al ser barrido con **`Pulso Rúnico`**. Desenmascarar y golpear al Eco verdadero colapsa los demás en cascada.
- **Drops / Recompensas:** *Esquirlas de Eco* mayores (utilizables en el epílogo) y el desenlace definitivo del Acto III.
- **Mecánica física Jolt:** Opera de forma nativa en la zona sensor `mIsSensor = true` (`setGravityFactor` variable entre `0.0` y `1.0`), combinando impulsos balísticos propios con lanzamiento de rocas mediante resorte PID análogo a la *Telequinesis* del jugador.
- **Animación 3D procedimental:** Reutilización directa del **rig articulado del protagonista** con *offset* de tiempo, capa **Verlet** invertida flotando hacia arriba (gravedad cero), estela cromática y disolución en vóxeles/fractales al ser derrotado.

---

## 8. Matriz de Supervivencia y Estrategias Recomendadas

| Situación de Combate | Arma / Poder Recomendado | Razón Física / Sistémica |
| :--- | :--- | :--- |
| **Falsa rendición de Duendes** | *Pulso Rúnico* → *Onda Gravitatoria* | Delata señuelos/trampas y dispersa la barricada apilada en cadena. |
| **Asedio en Lago de Plasma** | *Blaster Alien* (`CastRay`) + *Telequinesis* | Aprovecha la boyancia para moverse y lanza barriles al OVNI en vuelo. |
| **Manada de Lobos / Arácnidos** | *Velo de Ilusión* → *Espada Rúnica* | Rompe `CastRay` LOS y castiga sus amplios tiempos de recuperación. |
| **Duelo contra Valdrik** | Cobertura en columnas + *Pulso Rúnico* | Permite superar la prueba sin matar al guardián y asegura alianza del Acto III. |
| **Ascensión `0G` y Tejedor** | *Telequinesis* + *Pulso Rúnico* + *Onda* | Navegación tridimensional y detección fiable del clon verdadero. |
