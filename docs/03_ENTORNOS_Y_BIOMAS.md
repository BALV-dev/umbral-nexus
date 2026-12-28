# 03 — Entornos y Biomas: UMBRAL NEXUS — Crónicas de la Fractura

> **Documento Maestro de Geografía, Ecología, Clima y Física de Entorno**  
> **Proyecto:** *UMBRAL NEXUS — Crónicas de la Fractura*  
> **Referencia técnica:** `PROJECT.md` (`WORLD_SIZE = 512`, `[-256, +256]`, chunks `128 × 128 m`, `jolt-physics@1.1.2`)  
> **Idioma:** Español  

---

## 1. Topología Global de la Cuenca del Umbral

La zona jugable representa el núcleo de **La Cuenca del Umbral**: un valle cerrado de **`512 m × 512 m`** (`X ∈ [-256, +256]`, `Z ∈ [-256, +256]`), dividido en una cuadrícula de **`4 × 4` chunks de `128 m × 128 m`** (`65 × 65` muestras de altura por chunk, `cellSize = 2 m`). Una única función determinista pura (`getTerrainHeight(x, z)`) alimenta simultáneamente a los cuerpos estáticos `HeightFieldShapeSettings` de **Jolt Physics** y a la geometría visual de **Three.js**, garantizando correspondencia milimétrica entre lo que el jugador ve y lo que pisa (*cero suelos fantasma, cero flotación accidental*).

### 1.1. Mapa Esquemático de Orientación (`[-256, +256]`)

```text
                    NORTE (-Z = -256)
     ┌─────────────────────┬─────────────────────┐
     │   santuario_mitos   │     crater_ovni     │
     │     (Noroeste)      │     (Noreste)       │
     │  Altar · Bisagra    │  Casco Nexo Xenón   │
     │  Valdrik · (-140,   │  Lago de Plasma     │
     │           -145)     │  (+140, -135)       │
OESTE│         ╲           │           ╱         │ESTE
(-X) │           ┌─────────┴─────────┐           │(+X)
     │           │  bosque_feerico   │           │
     │           │  Claro (0, y, 0)  │           │
     │           │   (Centro-Oeste)  │           │
     │           └─────────┬─────────┘           │
     │         ╱           │           ╲         │
     │   hueco_duendes     │  anomalia_monolitos │
     │    (Suroeste)       │     (Sureste)       │
     │  Hongos Vespero     │  Monolitos + 0G     │
     │  Campamento Grizk   │  Octaedro (+135,    │
     │  (-145, +150)       │           +135)     │
     └─────────────────────┴─────────────────────┘
                     SUR (+Z = +256)
```

### 1.2. Ciclo Día / Noche y Clima Dinámico de la Fractura

Debido a la torsión atmosférica generada por *La Fractura*, el cielo no es un simple fondo decorativo sino un **indicador sistémico de peligro e IA**:

| Fase del Ciclo | Iluminación y Cielo | Efectos Narrativos y Sistémicos |
| :--- | :--- | :--- |
| **Amanecer Turquesa** | Niebla baja ámbar-aguamarina, sombras largas, horizonte claro (`#8CE8DE` / `#1D3545`). | Los *Hongos Vespero* cierran sus esporas; los *Lobos Rúnicos* patrullan cerca de los senderos. Óptimo para explorar `bosque_feerico`. |
| **Cenit de la Fractura** | Cielo azul cobalto rasgado por la grieta violeta-cian (`#65D6F4` / `#3E215F`). Visibilidad máxima. | Calibración óptima del *Pulso Rúnico*; reflejos intensos sobre el Lago de Plasma. |
| **Crepúsculo Armónico** | Púrpura cobrizo y resplandores aurorales (`#E68B55` / `#31183D`). | El *Santuario de los Mitos* emite su pulso gravitatorio diario; **los OVNIs Cosechadores sufren inestabilidad PID** y aumentan los avistamientos rasantes. |
| **Noche de los Ecos** | Índigo profundo iluminado por bioluminiscencia, plasma y la Fractura (`#0E1428` / `#2DF2C4`). | Mayor densidad de *Espectros del Umbral* y emboscadas duendes. Los *Drones Sonda* encienden conos de escaneo de alto contraste. |

---

## 2. Los Cinco Biomas Interconectados

### 2.1. `bosque_feerico` — Bosque Feérico *(Centro-Oeste)*
- **Coordenadas lógicas:** Centro de referencia `(-40, y, 10)`; zona de transición principal `X ∈ [-120, +60]`, `Z ∈ [-80, +100]`. Punto de inicio (`spawn`): **Claro del Umbral en `(0, y, 0)`**.
- **Identidad y Lore:** El único sector que conserva el pulso casi intacto del antiguo *Nudo Ley Primordial*. Aquí se alzan los árboles bioluminiscentes cuyas raíces beben agua ionizada filtrada desde las capas freáticas del norte y del suroeste. Fue el primer refugio del *Círculo de los Telares* y el lugar donde cayó la cápsula de **Kael / Lyra**.
- **Clima:** Bruma cálida y esporas suspendidas; brisa constante que agita copas y capas. Sin tormentas destructivas salvo durante el eclipse del Acto II.
- **Paleta visual:**
  - Suelo/musgo: `#1F4A3B` / `#2E6A4E`
  - Bioluminiscencia feérica: `#4CF2C8` (esporas y runas suaves)
  - Madera/piedra antigua: `#3E362E` / `#6F7A73`
  - Acento solar: `#F0C674`
- **Flora y recursos:** *Lirios de Sintonía* (restauran `Energía`), *Savia Rúnica* (crafteo de mejoras para *Espada Rúnica* y *Báculo Astral*), madera seca para antorchas/provisión, bayas de musgo (`Provisiones`).
- **Causalidad Física (Jolt Physics):**
  - **Desniveles suaves y raíces expuestas:** Terreno `HeightField` ideal para demostrar `CharacterVirtual` + `ExtendedUpdate` con seguimiento de pendiente y **Two-Bone Foot IK** (los pies del personaje se nivelan en tiempo real sobre rocas y raíces mediante `CastRay`).
  - **Losas derrumbadas y bloques de dolmen (`Layer.MOVING`):** Cuerpos rígidos dinámicos que el jugador aprende a mover con *Telequinesis* (resorte PID sobre `BodyID`) en el prólogo.
  - **Capa de vegetación/cobertura (`CastRay` LOS):** Troncos y menhires bloquean la línea de visión de los *Drones Sonda* y de las manadas rúnicas, habilitando sigilo real con *Velo de Ilusión*.
- **Landmarks y Secretos Ambientales (*Environmental Storytelling*):**
  - `spawn` — **Claro del Umbral `(0, y, 0)`:** Cápsula híbrida (hueso rúnico + aleación Xenón) medio hundida entre raíces jóvenes que la abrazan como si hubieran crecido alrededor durante 187 años.
  - **Ruina del Telar Partido:** Un arco megalítico cuyas vetas metálicas brillan en línea recta apuntando al `crater_ovni` (guía visual natural de orientación sin necesidad de marcadores intrusivos).
  - *Secreto:* Detrás de una cortina de helechos luminosos yace un **bastón feérico partido y un casco Xenón** apoyados el uno contra el otro: la evidencia silenciosa de una tregua olvidada durante la *Guerra del Éter*.

---

### 2.2. `crater_ovni` — Cráter del OVNI *(Noreste)*
- **Coordenadas lógicas:** Centro de referencia `(+140, y, -135)`; extensión aproximada `X ∈ [+40, +235]`, `Z ∈ [-235, -30]`.
- **Identidad y Lore:** La herida abierta donde se estrelló la proa del arca **Nexo Xenón** en el Año 0 d.F. Un embudo de tierra vitrificada rodeado por anillos de fuselaje partido, antenas torcidas y chatarra alienígena que los *OVNIs Cosechadores* aún intentan extraer. En la depresión central descansa el **Lago de Plasma Flotante**: una mezcla de refrigerante criogénico Xenón y agua de manantial cargada con Materia-Eco.
- **Clima:** Aire seco, chispas estáticas, ráfagas de vapor turquesa que brotan del lago y zumbido sub-grave constante proveniente del reactor agonizante.
- **Paleta visual:**
  - Suelo vitrificado/ceniza: `#2B2E36` / `#4B4E57`
  - Aleación Xenón: `#B8C8D4` / `#557285`
  - Plasma criogénico del lago: `#22E4FF` / `#7C4DFF`
  - Óxido cálido/alertas: `#FF7A3D`
- **Flora y recursos:** Casi sin vegetación natural; crecen *Cristales de Condensación* (mejoras del *Blaster Alien*), *Células de Plasma Estabilizado*, *Aleación Xenón* y placas térmicas. En los bordes húmedos aparecen brotes aislados de *Hongo Vespero* —la prueba ecológica de su vínculo con `hueco_duendes`.
- **Causalidad Física (Jolt Physics):**
  - **Lago de Plasma con Boyancia Real (`ApplyBuoyancyImpulse`):** El lago no es una lámina visual inerte. Funciona como un volumen hidrodinámico que ejerce **fuerza de empuje de Arquímedes + arrastre** sobre contenedores metálicos, escombros del casco y el propio jugador, permitiéndole cruzar tramos usando cajas flotantes o lanzar enemigos al fluido cargado.
  - **Taludes empinados del embudo (`HeightField` + `mMaxSlopeAngle`):** El borde interior del cráter exige elegir senderos escalonados o impulsarse con *Onda Gravitatoria* para evitar deslizarse hacia la hondonada.
  - **Chatarra reactiva (`Layer.MOVING`):** Barriles de plasma y paneles del arca responden a impulsos físicos, detonaciones y rayos tractores PID de los *OVNIs Cosechadores*.
- **Landmarks y Secretos Ambientales:**
  - `ufo_crash` — **Proa del Nexo Xenón `(+140, y, -135)`:** Medio casco monumental inclinado a 32°, con luz interior intermitente que actúa como faro nocturno.
  - `plasma_lake` — **Lago de Plasma `(+160, y, -110)`:** Foso brillante repleto de cápsulas flotantes que oscilan con las ondas.
  - *Secreto:* **La Caja Negra #04** está alojada en una esclusa medio abierta; su registro contradice la versión oficial de *Aetherion* y muestra que los frenos del arca fueron desconectados *desde dentro*. También pueden verse huellas pequeñas de botas duendes junto a tubos de drenaje improvisados que conducen hacia el sur.

---

### 2.3. `hueco_duendes` — Hueco de los Duendes *(Suroeste)*
- **Coordenadas lógicas:** Centro de referencia `(-135, y, +135)`; extensión aproximada `X ∈ [-235, -30]`, `Z ∈ [+30, +235]`.
- **Identidad y Lore:** Una cuenca hundida de piedra caliza horadada por cuevas someras, arcos de roca y bosques subterráneos de **Hongos Vespero gigantes** que mutaron al filtrar el plasma procedente del noreste. Es el hogar del **Clan Colmillo de Cobre** liderado por **Grizk el Doblapactos**. Todo en el bioma respira improvisación inteligente: chapas Xenón usadas como tejados, tuberías de cobre robadas y banderas blancas desgastadas que se izan y bajan en cuestión de segundos.
- **Clima:** Húmedo, neblina verdosa-cobriza a ras de suelo, lluvias ligeras de esporas fosforescentes durante la noche.
- **Paleta visual:**
  - Piedra caliza/barro húmedo: `#4A3F35` / `#6E5A47`
  - Hongos Vespero (bioluminiscentes): `#9CF24C` / `#FF9F3B`
  - Cobre oxidado/chatarra: `#3E8A7A` / `#C26B36`
  - Sombras de caverna: `#1A171C`
- **Flora y recursos:** *Hongo Vespero* (ingrediente base para alquimia, bombas de plasma y antídoto de **Sora**), *Cobre Vivo*, *Chatarra Refinada*, *Provisiones* curativas y células de plasma defectuosas.
- **Causalidad Física (Jolt Physics):**
  - **Barricadas y torres apilables (`Layer.MOVING`):** Las defensas duendes están construidas con vigas, cajones y barriles físicos reales. Un impacto de *Onda Gravitatoria* o un disparo de *Báculo Astral* provoca derrumbes en cadena que sepultan o dispersan a la horda.
  - **Cobertura acústica y espacial (`CastRay` + `overlapSphere`):** Cavidades y setas gigantes rompen la línea de visión creando arenas de emboscada donde los duendes aplican su táctica de flanqueo y **falsa rendición**.
  - **Barriles explosivos encadenables:** Cargas de plasma fúngico sujetas a impulsos cinéticos que generan reacciones en cadena (muy útiles tanto para el jugador como para las trampas de Grizk).
- **Landmarks y Secretos Ambientales:**
  - `goblin_camp` — **Campamento Colmillo de Cobre `(-145, y, +150)`:** Un laberinto de pasarelas de chatarra, linternas de espora y la *Tarima del Trono Invertido* (un reactor Xenón dado la vuelta que sirve de silla a Grizk).
  - *Secreto:* En un nicho lateral protegido por hongos espesos se halla la **Guardería de las Crías**: pequeñas hamacas junto a filtros improvisados hechos con máscaras rotas de pilotos Xenón y raíces feéricas trenzadas. Esta escena explica sin una sola palabra por qué Grizk miente y extorsiona para sobrevivir.

---

### 2.4. `santuario_mitos` — Santuario de los Mitos *(Noroeste)*
- **Coordenadas lógicas:** Centro de referencia `(-135, y, -135)`; extensión aproximada `X ∈ [-235, -30]`, `Z ∈ [-235, -30]`.
- **Identidad y Lore:** El corazón sagrado de la antigua *Aethelgard*. Levantado hace más de dos milenios sobre la cresta noroeste para amplificar el pulso estabilizador del Nudo Ley, el santuario conserva columnas rúnicas ciclópeas, escalinatas erosionadas y un anfiteatro abierto al cielo donde **Valdrik, el Dragón-Espectro Estelar**, custodia el *Corazón de Éter Antiguo*. Su propia frecuencia gravitatoria es el "canto de sirena" que confunde a los OVNIs desde el Año 0.
- **Clima:** Aire frío y cristalino; vientos de altura que arrastran partículas doradas hacia arriba cuando la Fractura se estrecha. Acústica con reverberación prolongada.
- **Paleta visual:**
  - Mármol/piedra rúnica: `#8E9098` / `#555966`
  - Grabados rúnicos (activos): `#FFD875` / `#5CE1E6`
  - Musgo de altura: `#2F4F48`
  - Espectro astral de Valdrik: `#7FFFD4` / `#9E6BFF`
- **Flora y recursos:** *Líquenes Astrales*, *Glifos Primordiales*, *Acero Astral* (componente superior para la *Espada Rúnica*) y aguas lustrales de recuperación rápida (`Vida` y `Aguante`).
- **Causalidad Física (Jolt Physics):**
  - **Puerta del Sello con bisagra real (`HingeConstraint`):** El acceso al altar interior no es un teletransporte ni una animación fija: es una doble hoja monolítica articulada mediante un `HingeConstraint` físico en Jolt. El jugador debe liberar los contrapesos o aplicar un impulso real (empuje, *Telequinesis* u *Onda Gravitatoria*) para abrirla según su ángulo y amortiguación.
  - **Arena de columnas destructibles/protectoras:** Las columnas rúnicas ofrecen cobertura sólida contra los barridos de plasma espectral de Valdrik y sirven de ancla visual para el *banking* aéreo del dragón.
  - **Escalinatas de alta pendiente:** Validan el comportamiento antideslizamiento del `CharacterVirtual` y las posturas dinámicas de *Foot IK*.
- **Landmarks y Secretos Ambientales:**
  - `myth_shrine` — **Altar de la Bisagra del Tiempo `(-140, y, -145)`:** La gran plaza circular rodeada por doce columnas que coinciden exactamente con los armónicos del arca Xenón.
  - *Secreto:* **La Cicatriz de la Batalla de la Bisagra Quebrada.** En un ángulo apartado se conserva el brazo de un *Mech Centinela Xenón* fundido literalmente dentro de una columna de mármol, con una runa intacta atravesándole el blindaje: prueba física de la guerra del Año 89 d.F. y del momento en que Valdrik quedó partido entre materia y espectro.

---

### 2.5. `anomalia_monolitos` — Anomalía de los Monolitos *(Sureste)*
- **Coordenadas lógicas:** Centro de referencia `(+135, y, +135)`; extensión aproximada `X ∈ [+30, +235]`, `Z ∈ [+30, +235]`.
- **Identidad y Lore:** El epicentro de la inversión gravitatoria creada por el latigazo de *La Fractura*. Decenas de bloques basálticos y pilares antiguos se arrancaron del lecho terrestre y ahora permanecen suspendidos en espiral ascendente alrededor de un obelisco mayor. En la cúspide gira el **Octaedro de Gravedad Cero**, la última pieza que **El Tejedor de Ecos** necesita para reescribir toda la cuenca.
- **Clima:** Extrañamente silencioso, sin viento terrestre; polvo mineral flotando verticalmente, distorsión cromática sutil y arcos de luz violeta-cian entre monolitos.
- **Paleta visual:**
  - Basalto oscuro fractal: `#1D1B2A` / `#35304C`
  - Campo 0G / distorsión: `#8A5CFF` / `#37F2D0`
  - Acentos de Eco corrupto: `#FF387A`
  - Arena pálida seca: `#827B8E`
- **Flora y recursos:** Flora cristalizada inmóvil (*Helechos de Vidrio*), *Esquirlas de Eco*, *Polvo de Masa Negativa* (mejoras avanzadas de *Telequinesis* y *Onda Gravitatoria*).
- **Causalidad Física (Jolt Physics):**
  - **Zona de Gravedad Cero / Baja-G (`mIsSensor = true`):** Una esfera sensora en Jolt detecta la entrada del jugador y de cualquier cuerpo rígido (`Layer.PLAYER`, `ENEMY`, `MOVING`), aplicando `setGravityFactor` reducido (`0.15`–`0.25`, o `0.0` en el núcleo interno). Al salir, la gravedad normal (`1.0`) se restaura al instante.
  - **Monolitos flotantes y plataformas móviles (`moveKinematic` / cuerpos cinemáticos):** Los pilares se elevan y giran suavemente en sincronía con la frecuencia de la cámara de convergencia; el `UpdateGroundVelocity()` del `CharacterVirtual` evita que el jugador resbale al posarse sobre bloques en movimiento.
  - **Proyectiles y escombros en trayectoria balística alterada:** Dentro de la burbuja sensor, los barriles y rocas lanzados por *Telequinesis* conservan su momento casi en línea recta, transformando el combate vertical en un ajedrez tridimensional.
- **Landmarks y Secretos Ambientales:**
  - `zero_g` — **Burbuja de Gravedad Invertida `(+135, y, +135)`:** Área central visible a kilómetros por las rocas que ascienden lentamente en órbita.
  - `monolith` — **Obelisco Corona `(+165, y, +160)`:** El monolito principal bajo el *Octaedro de Gravedad Cero*, sede del enfrentamiento final contra el **Tejedor de Ecos**.
  - *Secreto:* **La Galería de los Portadores Caídos.** Tres cápsulas menores flotan atrapadas en un ángulo muerto del campo 0G. En sus carcasas se leen los mismos números de serie que en la cápsula del Claro… demostrando que Kael/Lyra no fue el primero que *Aetherion* intentó usar como llave.

---

## 3. Red Ecológica y Causalidad Inter-Bioma

Ningún bioma existe aislado. El mapa `512 × 512 m` funciona como un **ecosistema físico cerrado**:

| Flujo / Conexión | Bioma Origen → Bioma Destino | Mecanismo Ecológico / Narrativo |
| :--- | :--- | :--- |
| **Filtración de Plasma** | `crater_ovni` → `hueco_duendes` | El refrigerante Xenón se filtra por las grietas subterráneas y alimenta al *Hongo Vespero*, forzando el robo y la economía duende. |
| **Señal del Falso Faro** | `santuario_mitos` → `crater_ovni` | El pulso armónico lunar del Santuario interfiere con el PID de los *OVNIs Cosechadores*, provocando nuevas caídas. |
| **Resonancia de Raíces** | `santuario_mitos` + `crater_ovni` → `bosque_feerico` | Las aguas de ambos lados convergen bajo el *Claro del Umbral*, permitiendo la aparición de flora bioluminiscente y la supervivencia de *Aurel*. |
| **Contragolpe Gravitatorio** | `crater_ovni` → `anomalia_monolitos` | El vector de impacto de la proa del arca proyectó ondas de torsión hacia el sureste, desprendiendo la roca madre y abriendo la zona `0G`. |
| **Infiltración del Eco** | `anomalia_monolitos` → Todos los biomas | Las balizas de *Coro del Eco* propagan micro-interferencias que alteran parches de *Korath-9*, siembran desconfianza en *Grizk* y corrompen *Lobos Rúnicos*. |

### 3.1. Rutas de Transición y Lenguaje Visual
- **`bosque_feerico` → `crater_ovni`:** La hierba verde se apaga gradualmente hacia arena gris vitrificada; aparecen restos de aluminio alienígena clavados en troncos como flechas gigantes.
- **`bosque_feerico` → `hueco_duendes`:** El musgo se vuelve húmedo y oscuro; surgen estacas de cobre, faroles de *Hongo Vespero* colgados de ramas y letreros improvisados de falsa bienvenida.
- **`bosque_feerico` → `santuario_mitos`:** Senderos empedrados ascendentes flanqueados por estelas rúnicas cada vez más altas y despejadas.
- **`bosque_feerico` → `anomalia_monolitos`:** Guijarros sueltos empiezan a vibrar y flotar centímetros sobre la arena antes de entrar en la burbuja sensor `mIsSensor = true`.

---

## 4. Tabla Maestra de Landmarks (`WorldLandmark`)

Alineada con el contrato `interface WorldLandmark` de `PROJECT.md`:

| `id` | `name` | `biome` (`BiomeId`) | `type` | Coordenada Lógica `(X, Z)` | Radio (m) | Función Narrativa / Física |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| `lm_spawn_claro` | Claro del Umbral | `bosque_feerico` | `spawn` | `(0, 0)` | `18` | Inicio del juego, cápsula híbrida, tutorial Foot IK + Telequinesis. |
| `lm_ufo_proa` | Proa del Nexo Xenón | `crater_ovni` | `ufo_crash` | `(+140, -135)` | `28` | Casco estrellado, *Caja Negra #04*, patrulla de *Korath-9*. |
| `lm_lago_plasma` | Lago de Plasma Flotante | `crater_ovni` | `plasma_lake` | `(+160, -110)` | `24` | Boyancia Jolt (`ApplyBuoyancyImpulse`), células de plasma, *Núcleo Criogénico*. |
| `lm_camp_duendes` | Campamento Colmillo de Cobre | `hueco_duendes` | `goblin_camp` | `(-145, +150)` | `26` | Barricadas apilables, escena de falsa rendición de *Grizk*, *Amuleto de Cobre*. |
| `lm_altar_mitos` | Altar de la Bisagra del Tiempo | `santuario_mitos` | `myth_shrine` | `(-140, -145)` | `28` | Puerta `HingeConstraint`, arena de *Valdrik*, *Corazón de Éter*. |
| `lm_burbuja_0g` | Burbuja de Gravedad Cero | `anomalia_monolitos` | `zero_g` | `(+135, +135)` | `32` | Volumen sensor Jolt (`mIsSensor = true`, `setGravityFactor`). |
| `lm_obelisco_corona` | Obelisco Corona | `anomalia_monolitos` | `monolith` | `(+165, +160)` | `18` | Monolito principal, *Octaedro de Gravedad Cero*, combate final. |

*(Nota: la altura `y` exacta de cada landmark se calcula dinámicamente en tiempo de ejecución mediante `getTerrainHeight(x, z)` en `src/world/` para asegurar sincronía perfecta con `HeightFieldShapeSettings`.)*
