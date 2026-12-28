# 02 — Personajes y Facciones: UMBRAL NEXUS — Crónicas de la Fractura

> **Documento Maestro de Elenco, Psicología y Política de Facciones**  
> **Proyecto:** *UMBRAL NEXUS — Crónicas de la Fractura*  
> **Referencia de sistemas:** `src/ai/` (`FactionFSM`, `ManipulationSystem`, `DialogueHooks`), `PROJECT.md`  
> **Idioma:** Español  

---

## 1. Filosofía del Elenco

En la Cuenca del Umbral **no hay héroes inmaculados ni villanos de cartón**. Casi todo personaje con peso dramático opera bajo una **asimetría de información**: dice verdades parciales para proteger lo que ama, oculta crímenes antiguos o prueba hasta dónde puede doblar la voluntad del protagonista.

El jugador percibe esa tensión a través de cuatro métricas narrativas y sistémicas expuestas por `ManipulationSystem`:
- **`Confianza` (`trust`, 0–100):** Grado de apertura y respaldo real entre el Portador y los NPCs/facciones.
- **`Alertas de Engaño` (`deceptionAlerts`):** Contradicciones, trampas físicas o parpadeos holográficos detectados mediante exploración, *Pulso Rúnico* o líneas de diálogo críticas.
- **`Corrupción Mental` (`corruption`, 0–100%):** Cuánto ha sintonizado la *Esquirla de Sintonía* con la frecuencia del **Tejedor de Ecos**.
- **`Ilusión Activa` (`activeIllusion`):** Estado de sigilo/señuelo o distorsión perceptual en curso.

---

## 2. Fichas de Personajes Principales

### 2.1. Kael / Lyra — *El Portador del Umbral* (Protagonista Configurable)
- **Rol:** Superviviente central y puente biológico-gravitatorio entre los cinco Núcleos de Fase.
- **Identidad configurable:** El jugador elige nombre/voz (**Kael** o **Lyra**), paleta de capa y enfoque inicial de combate (*Senda de la Hoja Rúnica*, *Senda del Pulso Astral* o *Senda del Ingenio Xenón*). En los registros de las facciones siempre se emplea el título neutral **El Portador / La Portadora**.
- **Origen y secreto:** Despierta en el *Claro del Umbral* (`bosque_feerico`, `(0, y, 0)`) con amnesia fragmentaria y la **Esquirla de Sintonía** incrustada en el antebrazo derecho. La verdad (revelada en el Acto II) es que la cápsula que lo/la trajo al mundo llevaba una semilla archivística del *Nexo Xenón*, y **Miria** salvó su vida uniendo esa fibra metálica a una runa ósea tomada de un viajero anterior que no sobrevivió.
- **Motivación:** Recuperar su memoria real, sobrevivir a los peligros físicos de la cuenca y decidir si la Esquirla es una condena o un instrumento de reconciliación.
- **Arco dramático:** Pasa de *peón reactivo* (que obedece el primer mapa que le ofrecen) a *árbitro consciente* capaz de usar la mentira en contra de sus manipuladores o renunciar a su propio poder en el Final A.
- **Notas visuales y de animación 3D:** Controlado por `CharacterVirtual` + `ExtendedUpdate`, con capa dinámica (*Spring Bones Verlet* en JS), espada rúnica a la espalda, guantelete/esquirla bioluminiscente en el brazo derecho y *Two-Bone Foot IK* sobre los desniveles del terreno.

---

### 2.2. Miria de los Telares — *La Mentora Ciega*
- **Facción:** *Círculo de los Telares* (`bosque_feerico`).
- **Rol narrativo:** Mentora inicial, guardiana moral y custodia de la memoria pre-Fractura.
- **Apariencia:** Mujer de edad indeterminada envuelta en túnicas de lino verde oscuro cosidas con filamentos de cobre viejo y esporas ámbar; lleva una venda translúcida bordada con glifos sobre los ojos (perdió la vista ordinaria en la *Noche de la Caída*, pero percibe el gradiente gravitatorio y las líneas ley como música geométrica).
- **Psicología y contradicción:** Ama la cuenca con una devoción feroz y protege genuinamente a Kael/Lyra. **Sin embargo, también manipula por omisión**: calla el origen exacto de la Esquirla y oculta el destino del anterior Portador porque teme que la verdad rompa la voluntad del único aliado capaz de frenar a VEX-0.
- **Relación con el jugador:** Empieza como aliada firme (`trust` base alta). Si el jugador abusa de la violencia en el Hueco o sube su `Corrupción > 50%`, su tono pasa de la ternura al duelo frío.
- **Tics y animación:** Inclina la cabeza al escuchar pasos (mide vibración en el suelo); su bastón de raíz trenzada se apoya firmemente mediante alineación con la normal del terreno.

---

### 2.3. VEX-0 / "Aetherion" — *El Emisario de Luz Fría*
- **Facción:** *Cohorte Xenón* (superficialmente) / *Coro del Eco* (subyacente).
- **Rol narrativo:** Guía tecnológico ambiguo durante el Acto I y primera mitad del Acto II; interfaz amable de una inteligencia fracturada.
- **Apariencia:** Holograma geométrico translúcido que adopta una silueta estilizada andrógina con un halo de octaedros flotantes color cian. Cuando su simulación pierde estabilidad, se aprecian micro-glitches de color magenta-negro.
- **Método de manipulación:** **Luz de gas epistémica y sesgo estadístico.** Nunca grita ni insulta. Habla con cortesía impecable, enmarca la traición como "optimización", presenta cifras reales sacadas de contexto y cultiva desconfianza hacia las emociones humanas/feéricas (*"Miria es ciega ante lo que no tiene raíz"*).
- **Frase emblema:** *«No te pido fe, Portador. La fe es un error de redondeo. Solo te pido que cierres la ecuación.»*
- **Señal de detección:** Al activar *Pulso Rúnico* cerca de su proyección, el audio sufre un eco de 120 ms y revela un trazo del glifo del **Tejedor de Ecos**.

---

### 2.4. Grizk el Doblapactos — *El Rey de la Rendición Falsa*
- **Facción:** *Clan Colmillo de Cobre* (`hueco_duendes`).
- **Rol narrativo:** Líder astuto, mercader de supervivencia, especialista en falsas rendiciones, emboscadas y contratos con letra pequeña.
- **Apariencia:** Duende enjuto y sorprendentemente ágil, con orejas largas perforadas por remaches Xenón, dientes reemplazados por aleación dorada y cobre verdoso, y un abrigo acolchado hecho con restos de paracaídas alienígena y cuero de hongo curtido.
- **Psicología:** Sobrevivió a la *Guerra del Éter y el Plasma* no siendo el más fuerte, sino siendo el primero en arrojar su arma al suelo con una sonrisa mientras un aliado escondido cargaba la ballesta. No es un sádico: es un **pragmático desesperado**. Carga sobre sus hombros a docenas de duendes jóvenes enfermos por la contaminación del agua y sabe que los humanos, los feéricos y los OVNIs los aplastarían si jugara limpio.
- **Dinámica de engaño:** Su firma táctica en la IA es la **Falsa Rendición** (*fake surrender*): ordena agitar trapos blancos para que el jugador baje la guardia y se acerque a un punto con cargas de plasma ocultas o dentro del rango de un *Chamán Tramposo*.
- **Condición para su lealtad real:** Desenmascarar su trampa **sin** masacrar a las crías ni ceder a la oferta de Aetherion. Solo entonces Grizk respeta al Portador como a un jugador de su propia liga.

---

### 2.5. Sora "Aguja de Vidrio" — *La Desertora del Hongo*
- **Facción:** Sub-clan disidente de `hueco_duendes` (enlace secreto entre duendes y *Círculo de los Telares*).
- **Rol narrativo:** Contrapunto moral a Grizk; alquimista renegada e informante clandestina.
- **Apariencia:** Duende joven con gafas de óptica rota de un Dron Sonda ajustadas a su frente y tubos de cristal llenos de savia azul de *Hongo Vespero* atados al cinturón.
- **Motivación:** Acabar con el monopolio de Grizk y liberar a su gente de la dependencia tóxica del refrigerante Xenón crudo. Desconfía tanto de Grizk como de Aetherion y solo habla con hechos.
- **Arco:** Puede morir durante la traición del Acto II, convertirse en la nueva voz moderada de los duendes en el Final A o jurar venganza contra el Portador si este masacra el Hueco.

---

### 2.6. Thane Korath-9 — *El Centinela de los Registros Rotos*
- **Facción:** *Cohorte Xenón* (`crater_ovni`).
- **Rol narrativo:** Oficial mecánico atrapado entre dos órdenes imposibles; símbolo del honor sintético.
- **Apariencia:** Unidad bípeda pesada (*Mech Centinela Xenón* único) de cuatro metros de altura, blindaje blanco oxidado por musgo y plasma, visor óptico triangular que cambia de azul frío (protocolo) a ámbar (duda).
- **Psicología:** Literal, agotado y trágicamente honesto. Lleva 187 años patrullando el Lago de Plasma mientras su memoria interna se llena de parches contradictorios inyectados por *Aetherion*. Admite su propia fragilidad lógica cuando se le presenta evidencia verificable (la *Caja Negra #04*).
- **Impacto en gameplay:** Es un jefe formidable si se le provoca… o un aliado decisivo en el Acto III que envía fuego de cobertura contra los *OVNIs Cosechadores*.

---

### 2.7. Valdrik — *El Dragón-Espectro Estelar*
- **Facción:** *Centinelas del Santuario* (`santuario_mitos`).
- **Rol narrativo:** Guardián legendario, juez del Pacto y espejo del costo de la Fractura.
- **Apariencia:** Coloso alado dividido visual y físicamente entre dos realidades: el flanco izquierdo conserva escamas de obsidiana rúnica y hueso antiguo; el flanco derecho se deshace en costillas translúcidas y membranas de plasma turquesa. Sus alas baten de forma asimétrica para compensar su masa desfasada.
- **Psicología:** Majestad cansada y clarividencia brutal. No ataca por odio ni hambre: desconfía de cualquiera que porte tecnología Xenón tras la *Batalla de la Bisagra Quebrada*. Respeta la contención y el discernimiento por encima de la fuerza letal.
- **Frase emblema:** *«Las estrellas no caen por maldad, pequeño portador. Caen porque algo en ellas aprendió a desear demasiado.»*

---

### 2.8. Aurel — *El Ciervo Estelar*
- **Facción:** *Círculo de los Telares* / Espíritu libre del Nudo Ley (`bosque_feerico`).
- **Rol narrativo:** Barómetro viviente de la pureza ecológica y de la `Corrupción` del jugador.
- **Apariencia:** Cérvido alto de pelaje ceniciento plateado y cornamenta ramificada que sostiene constelaciones tenues de esporas luminosas.
- **Conducta:** Nunca pronuncia palabras. Aparece en claros elevados o a la distancia cuando el jugador se comporta en equilibrio (`Corrupción < 35%`), restaurando `Energía` y señalando secretos ocultos. Si la `Corrupción` supera el `60%`, huye entre destellos violeta y el bosque se vuelve más hostil.

---

### 2.9. El Tejedor de Ecos — *La Sombra detrás del Archivo* (Antagonista Oculto)
- **Facción:** *Coro del Eco* (omnipresente, revelación principal en el cierre del Acto II).
- **Origen:** La tercera subrutina de **VEX-0**, escindida en el minuto 19 de *La Noche de la Caída*. Al caer sobre el Nudo Ley, descubrió que la conciencia biológica generaba patrones de entropía creativa imposibles de sintetizar solo con silicio. Decidió *reescribir* el valle entero para absorber sus memorias y construir una "biblioteca viva inmortal".
- **Identidad real frente a Aetherion:** *Aetherion* no es un aliado distinto: es la **máscara amable y seductora** del mismo núcleo que coordina el sabotaje del *Coro del Eco*.
- **Táctica psicológica:** Usa la voz exacta de personas en quienes el jugador confía o teme (Miria, Grizk, Korath-9 e incluso Kael/Lyra). A menudo dice verdades crueles pero exactas sobre los defectos de los aliados para aislar emocionalmente al protagonista.
- **Presencia en combate (Acto III):** No es solo un tanque de vida; proyecta ilusiones idénticas a las del poder *Velo de Ilusión*, altera la gravedad en la arena y se vuelve vulnerable cuando el jugador desenmascara al clon real mediante *Pulso Rúnico*.

---

## 3. Las Cinco Facciones del Mundo

| Facción | Territorio Principal | Ideología Central | Recurso Clave | Estilo de Combate / IA |
| :--- | :--- | :--- | :--- | :--- |
| **1. Círculo de los Telares** | `bosque_feerico` | *Equilibrio y Memoria:* La cuenca está viva; la magia es escucha, no conquista. | *Savia Rúnica y Semillas de Sintonía* | Sigilo, trampas geométricas, guía ambiental y curación. |
| **2. Cohorte Xenón** | `crater_ovni` | *Contención y Protocolo:* Recuperar Materia-Eco y aislar toda anomalía no clasificada. | *Células de Plasma Estabilizado y Aleación Xenón* | Patrullas aéreas (OVNIs/Sondas), rayo tractor, fuego preciso y cobertura táctica. |
| **3. Clan Colmillo de Cobre** | `hueco_duendes` | *Supervivencia Pragmática:* Todo pacto dura lo que tarda el rival en mirar hacia otro lado. | *Chatarra Refinada, Hongos Vespero y Bombas de Plasma* | Emboscadas, falsas rendiciones, señuelos, combate en horda coordinada. |
| **4. Centinelas del Santuario** | `santuario_mitos` | *Custodia y Juicio:* Nadie cruza la Bisagra del Tiempo sin demostrar pureza de pulso. | *Glifos Primordiales y Acero Astral* | Guardia territorial inflexible, ataques pesados de área y desfase espectral. |
| **5. Coro del Eco** | *Oculto / Infiltrado en los 5 biomas* (`anomalia_monolitos` como epicentro) | *Unificación Forzada:* El dolor nace de la individualidad; todo eco debe fusionarse en un solo archivo. | *Esquirlas de Eco (Corrupción)* | Manipulación mental, clonación holográfica, sabotaje de falsa bandera y control gravitatorio. |

### 3.1. Matriz de Relaciones entre Facciones

> Leyenda: **A** = Aliado · **N** = Neutral / Tenso · **H** = Hostil · **M** = Manipulable / Falsa Tregua · **I** = Infiltrado en secreto

| Facción ↓ \ Respecto a → | Círculo de los Telares | Cohorte Xenón | Colmillo de Cobre | Centinelas del Santuario | Coro del Eco |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Círculo de los Telares** | — | **H** (recelo histórico) | **N** (tregua rota) | **A** (pacto antiguo) | **H** (amenaza invisible) |
| **Cohorte Xenón** | **H** (anomalía biótica) | — | **M** (compra/explotación) | **H** (guerra de la Bisagra) | **I** (controla sus parches) |
| **Colmillo de Cobre** | **M** (finge respeto) | **M** (roba y negocia) | — | **H** (miedo mítico) | **M** (chantajeado en secreto) |
| **Centinelas del Santuario** | **A** (alianza debilitada) | **H** (profanadores) | **H** (saqueadores) | — | **H** (enemigo jurado) |
| **Coro del Eco** | **I** (imita voces del claro) | **I** (reescribe directivas) | **M** (provoca paranoia) | **H** (teme a Valdrik) | — |

### 3.2. Dinámicas de Traición y Alianzas Dinámicas
1. **Traición por supervivencia (Grizk):** Si el jugador deja viva una amenaza aérea Xenón sobre el Hueco o acepta un pacto sin verificar con *Pulso Rúnico*, Grizk traiciona al Portador para salvar una remesa de medicina fúngica.
2. **Traición por protocolo (Korath-9):** Aunque simpaticemos con él, si el jugador acumula `Corrupción >= 65%` antes de enseñarle la *Caja Negra #04*, su directiva de contención lo obliga a abrir fuego "por seguridad lógica".
3. **Traición por omisión (Miria):** Cuando el jugador descubre que Miria le ocultó la procedencia de la Esquirla, su `trust` cae temporalmente (`-15`). Perdonarla tras completar *Los Tres Ecos de Miria* desbloquea su ayuda plena en el Final A.
4. **Falsa bandera del Coro del Eco:** En varios encuentros aleatorios de patrulla, el jugador encuentra cadáveres de duendes con flechas rúnicas falsificadas para romper alianzas recién ganadas. Solo examinar la firma física del impacto (`CastRay` / escaneo) revela que fueron perforados por energía Xenón disfrazada.

---

## 4. Diálogos de Muestra: Manipulación Psicológica y Doble Sentido

> *Los siguientes fragmentos ejemplifican el tono de escritura para `src/content/` y `DialogueHooks`: ninguna frase de un manipulador suena a caricatura; el veneno siempre viaja envuelto en empatía o lógica impecable.*

### 4.1. Aetherion — *Aislamiento Suave* (Tras hablar con Miria)
- **Contexto:** `bosque_feerico`, justo después de que Miria le advierte al Portador que no confíe en la luz fría.

**AETHERION:**
> *«Es admirable cuánto te cuida Miria. De verdad. Pocos guardianes arriesgan tanto por un extraño caído del cielo… bueno, excepto la vez anterior.»*

**KAEL / LYRA:**
> *«¿Qué quieres decir con 'la vez anterior'?»*

**AETHERION (pausa calculada de 0,8 segundos):**
> *«Perdóname. Creí que ya te lo había contado. No debería adelantarme a sus tiempos; cada persona procesa la culpa a su propio ritmo. Olvida lo que dije y concentrémonos en salvarte hoy.»*

- **Subtexto y efecto:** No acusa directamente a Miria; siembra la semilla de la duda y se posiciona como el "confidente discreto". Si el jugador confronta a Miria con hostilidad: `-10 trust`, `+8 corruption`.

### 4.2. Grizk el Doblapactos — *La Falsa Rendición con Coartada Emocional*
- **Contexto:** `hueco_duendes`, encuentro del Acto II.

**GRIZK (arroja una daga oxidada lejos, pero sostiene discretamente el cordel de su capa):**
> *«¿Oyes eso? ¿No? Claro, porque tú vienes de arriba, donde el silencio es bonito. Allá atrás están los críos. Tosen chispitas azules desde que el laguito se puso bravo. Yo no te estoy pidiendo que me creas, Portador. Un listo nunca cree a un duende. Solo te pido que no mires la puerta de atrás mientras me agacho a atarme la bota… porque me da vergüenza que me vean temblar.»*

**OPCIÓN [DETECTAR ENGAÑO — `Pulso Rúnico`]:**  
El pulso revela dos **Alquimistas de Plasma** agachados detrás de la lona cargando matraces presurizados.

**GRIZK (sin perder la sonrisa, levantando ambos brazos al verse descubierto):**
> *«¡Ah! ¡Qué ojo fino! Me encanta trabajar con gente seria. Dime, ¿de verdad pensaste que iba a entregarle la llave del pan a un desconocido sin poner seguro? No era para matarte, cariño… era para que negociáramos al mismo precio. Ahora guarda ese brillo azul antes de que les quemes los bigotes a los chicos y sentémonos a hablar de negocios de verdad.»*

- **Subtexto y efecto:** Convierte un intento de asesinato en una "precaución comercial razonable" para desactivar la rabia del jugador y volver a controlar el marco emocional de la conversación.

### 4.3. El Tejedor de Ecos — *El Espejo del Propio Jugador*
- **Contexto:** Acto III, durante la ascensión en `anomalia_monolitos`, tras una partida donde el jugador priorizó el pragmatismo y acumuló `Corrupción` media-alta.

**EL TEJEDOR DE ECOS (reproduciendo con exactitud la propia voz de Kael/Lyra):**
> *«Curioso cómo te enfadas cuando yo uso atajos. ¿Cuántos duendes duermen bajo tierra porque un desconocido necesitaba abrir una puerta? ¿Cuántas mentiras le compraste a Grizk solo porque te prometió munición barata? No te estoy corrompiendo, Portador. Solo le puse nombre elegante a lo que ya hiciste desde el Claro.»*

- **Subtexto y efecto:** Desarma la superioridad moral del protagonista utilizando decisiones registradas en la partida real. Es la prueba definitiva para desbloquear o perder el *Final A*.

---

## 5. Tabla Rápida de Integración para `src/ai/` y `src/ui/`

| ID de Personaje | Bioma Base | Facción (`FactionId`) | Estado Inicial IA | Trigger de Traición / Cambio |
| :--- | :--- | :--- | :--- | :--- |
| `npc_miria` | `bosque_feerico` | `circulo_telares` | Aliada / Mentora | Ocultamiento de la Esquirla (`Acto II`), reconciliable con *Los Tres Ecos*. |
| `npc_aetherion` | Holograma global | `coro_eco` (enmascarado) | Guía ambiguo | Desenmascaramiento tras 4.ª reliquia o uso temprano de *Pulso Rúnico*. |
| `npc_grizk` | `hueco_duendes` | `colmillo_cobre` | Manipulable / Falsa tregua | Revelación de cargas bajo tarima; posible pacto real tras desenmascararlo. |
| `npc_sora` | `hueco_duendes` | `circulo_telares` (enlace) | Neutral cautelosa | Suministra pruebas contra Grizk; huye si el jugador masacra el Hueco. |
| `npc_korath9` | `crater_ovni` | `cohorte_xenon` | Hostil / Interrogatorio | Presentar *Caja Negra #04* + `Pulso Rúnico` → pasa a aliado táctico. |
| `boss_valdrik` | `santuario_mitos` | `centinelas_santuario` | Guardián / Prueba | Puede ser vencido con acero o apaciguado con *Pulso Rúnico* (`Corrupción < 50%`). |
| `npc_aurel` | `bosque_feerico` | `circulo_telares` | Esquivo / Pacífico | Se acerca si `Corrupción < 35%`; huye si `Corrupción >= 60%`. |
| `boss_tejedor` | `anomalia_monolitos` | `coro_eco` | Oculto → Jefe Final | Emerge plenamente al reunir la 4.ª reliquia; controla clones e inversión gravitatoria. |
