/**
 * Base de datos estructurada del Códice de UMBRAL NEXUS — Crónicas de la Fractura.
 * Sincronizada con `/docs/01..06_*.md` (100% español, UTF-8, sin DOM/WebGL).
 */
import type { BiomeId } from '../world/terrainMath';

export type CodexTabId = 'historia' | 'personajes' | 'biomas' | 'bestiario' | 'sistemas' | 'animacion3d';

export interface CodexTabMeta {
  readonly id: CodexTabId;
  readonly titulo: string;
  readonly subtitulo: string;
  readonly acento: string;
}

export interface EquivalenciaCosmologica {
  readonly conceptoMitico: string;
  readonly equivalenteXenon: string;
  readonly manifestacion: string;
}

export interface EraHistorica {
  readonly id: string;
  readonly periodo: string;
  readonly titulo: string;
  readonly hitos: readonly string[];
}

export interface ActoNarrativo {
  readonly id: string;
  readonly titulo: string;
  readonly objetivo: string;
  readonly biomas: readonly BiomeId[];
  readonly resumen: string;
  readonly escenasClave: readonly string[];
  readonly cita: { readonly autor: string; readonly texto: string };
}

export interface FinalRamificado {
  readonly id: 'final_a' | 'final_b' | 'final_c';
  readonly nombre: string;
  readonly enfoque: string;
  readonly requisitos: string;
  readonly resolucion: string;
  readonly epilogo: string;
  readonly color: string;
}

export interface MisionPrincipal {
  readonly id: string;
  readonly nombre: string;
  readonly bioma: BiomeId;
  readonly reliquia: string;
  readonly dilema: string;
}

export interface MisionSecundaria {
  readonly id: string;
  readonly nombre: string;
  readonly biomas: string;
  readonly resumen: string;
}

export interface CodexHistoriaData {
  readonly premisa: string;
  readonly preguntaTematica: string;
  readonly tono: readonly string[];
  readonly equivalencias: readonly EquivalenciaCosmologica[];
  readonly causalidades: readonly string[];
  readonly eras: readonly EraHistorica[];
  readonly actos: readonly ActoNarrativo[];
  readonly finales: readonly FinalRamificado[];
  readonly derrota: string;
  readonly misionesPrincipales: readonly MisionPrincipal[];
  readonly misionesSecundarias: readonly MisionSecundaria[];
  readonly fragmentos: readonly { readonly titulo: string; readonly texto: string }[];
}

export type FaccionId = 'circulo_telares' | 'cohorte_xenon' | 'colmillo_cobre' | 'centinelas_santuario' | 'coro_eco';
export type RelacionCodigo = 'A' | 'N' | 'H' | 'M' | 'I' | '—';

export interface PersonajeEntry {
  readonly id: string;
  readonly nombre: string;
  readonly epitetos: string;
  readonly rol: string;
  readonly faccion: FaccionId;
  readonly biomaBase: BiomeId | 'global';
  readonly apariencia: string;
  readonly psicologia: string;
  readonly estadoIA: string;
  readonly triggerCambio: string;
  readonly cita?: string;
}

export interface FaccionEntry {
  readonly id: FaccionId;
  readonly nombre: string;
  readonly territorio: string;
  readonly ideologia: string;
  readonly recursoClave: string;
  readonly estiloIA: string;
  readonly color: string;
}

export interface RelacionFaccional {
  readonly origen: FaccionId;
  readonly relaciones: Readonly<Record<FaccionId, { readonly codigo: RelacionCodigo; readonly nota: string }>>;
}

export interface CodexPersonajesData {
  readonly filosofia: string;
  readonly personajes: readonly PersonajeEntry[];
  readonly facciones: readonly FaccionEntry[];
  readonly leyendaMatriz: Readonly<Record<Exclude<RelacionCodigo, '—'>, string>>;
  readonly matrizRelaciones: readonly RelacionFaccional[];
  readonly dinamicasTraicion: readonly string[];
}

export interface BiomaEntry {
  readonly id: BiomeId;
  readonly nombre: string;
  readonly cuadrante: string;
  readonly coordenadasRef: string;
  readonly lore: string;
  readonly clima: string;
  readonly paleta: readonly string[];
  readonly recursos: readonly string[];
  readonly fisicaJolt: readonly string[];
  readonly landmarks: readonly string[];
  readonly secreto: string;
}

export interface FaseCicloDia {
  readonly fase: string;
  readonly iluminacion: string;
  readonly efecto: string;
}

export interface ConexionBioma {
  readonly flujo: string;
  readonly origen: BiomeId;
  readonly destino: BiomeId | 'todos';
  readonly mecanismo: string;
}

export interface CodexBiomasData {
  readonly topologia: string;
  readonly cicloDiaNoche: readonly FaseCicloDia[];
  readonly biomas: readonly BiomaEntry[];
  readonly conexiones: readonly ConexionBioma[];
}

export type LinajeBestiario = 'duendes' | 'bestias' | 'mitos' | 'xenon' | 'hibridos';

export interface CriaturaEntry {
  readonly id: string;
  readonly nombre: string;
  readonly linaje: LinajeBestiario;
  readonly linajeEtiqueta: string;
  readonly bioma: string;
  readonly faccion: string;
  readonly rolIA: string;
  readonly debilidad: string;
  readonly fisicaJolt: string;
  readonly animacion3D: string;
  readonly botin: string;
  readonly descripcion: string;
}

export interface RecursoSupervivencia {
  readonly id: string;
  readonly nombre: string;
  readonly rango: string;
  readonly regeneracion: string;
  readonly consumo: string;
  readonly critico: string;
}

export interface BandaCorrupcion {
  readonly nombre: string;
  readonly rango: string;
  readonly beneficio: string;
  readonly riesgo: string;
  readonly reaccionIA: string;
}

export interface ArmaEntry {
  readonly id: 'espada_runica' | 'baculo_astral' | 'blaster_xenon';
  readonly nombre: string;
  readonly categoria: string;
  readonly frameData: string;
  readonly fisicaJolt: string;
  readonly mecanicaUnica: string;
  readonly mejoras: readonly string[];
}

export interface PoderEntry {
  readonly id: 'telequinesis' | 'onda_gravitatoria' | 'velo_ilusion' | 'pulso_runico';
  readonly tecla: string;
  readonly nombre: string;
  readonly costoEnergia: string;
  readonly enfriamiento: string;
  readonly corrupcion: string;
  readonly fisicaJolt: string;
  readonly alcance: string;
  readonly efecto: string;
}

export interface RecetaCrafteo {
  readonly nombre: string;
  readonly categoria: string;
  readonly ingredientes: string;
  readonly resultado: string;
}

export interface CodexSistemasData {
  readonly recursos: readonly RecursoSupervivencia[];
  readonly bandasCorrupcion: readonly BandaCorrupcion[];
  readonly armas: readonly ArmaEntry[];
  readonly poderes: readonly PoderEntry[];
  readonly combos: readonly { readonly secuencia: string; readonly nombre: string; readonly efecto: string }[];
  readonly recetas: readonly RecetaCrafteo[];
  readonly iaTactica: {
    readonly percepcion: readonly string[];
    readonly arquitectura: string;
    readonly faccionesIA: readonly { readonly faccion: string; readonly estados: string; readonly firma: string }[];
  };
  readonly manipulacion: {
    readonly variables: readonly { readonly nombre: string; readonly rango: string; readonly efecto: string }[];
    readonly iaContraJugador: readonly string[];
    readonly jugadorContraIA: readonly string[];
  };
}

export interface SeccionAnimacion3D {
  readonly id: string;
  readonly titulo: string;
  readonly resumen: string;
  readonly puntos: readonly string[];
  readonly aplicacionUmbral: string;
}

export interface ArquetipoAnimacion {
  readonly arquetipo: string;
  readonly bioma: string;
  readonly tecnica: string;
  readonly detalle: string;
}

export interface BandaLOD {
  readonly banda: string;
  readonly distancia: string;
  readonly frecuencia: string;
  readonly secundaria: string;
}

export interface CodexAnimacion3DData {
  readonly triada: readonly string[];
  readonly secciones: readonly SeccionAnimacion3D[];
  readonly comparativaSkinning: readonly { readonly criterio: string; readonly lbs: string; readonly dqs: string }[];
  readonly arquetipos: readonly ArquetipoAnimacion[];
  readonly lods: readonly BandaLOD[];
  readonly trampasJolt: readonly string[];
  readonly hojaDeRuta: readonly { readonly fase: string; readonly objetivo: string; readonly pasos: readonly string[] }[];
}

export interface ControlGuideEntry {
  readonly accion: string;
  readonly tecla: string;
  readonly categoria: 'Movimiento' | 'Combate' | 'Poderes' | 'Interfaz';
  readonly detalle: string;
}

export interface DocReference {
  readonly id: string;
  readonly path: string;
  readonly titulo: string;
  readonly resumen: string;
}

export const CODEX_TABS: readonly CodexTabMeta[] = [
  { id: 'historia', titulo: 'Guión e Historia', subtitulo: 'La Fractura, eras, actos y finales', acento: '#f4c95d' },
  { id: 'personajes', titulo: 'Personajes y Facciones', subtitulo: 'Elenco, pactos y matriz', acento: '#4df0b0' },
  { id: 'biomas', titulo: 'Entornos y Biomas', subtitulo: '5 regiones con Jolt Physics', acento: '#35d6ff' },
  { id: 'bestiario', titulo: 'Bestiario', subtitulo: '14 entidades mágicas y Xenón', acento: '#b7e34a' },
  { id: 'sistemas', titulo: 'Poderes, Armas e IA', subtitulo: 'Supervivencia, arsenal y engaño', acento: '#c26eff' },
  { id: 'animacion3d', titulo: 'Guía Animación 3D', subtitulo: 'IK, Verlet, LOD y Blender→Web', acento: '#ff9f43' },
] as const;

export const CODEX_HISTORIA: CodexHistoriaData = {
  premisa: 'En la Cuenca del Umbral (512 × 512 m), fantasía ancestral, duendes, mitos y tecnología Xenón derivan de un solo cataclismo: La Resonancia del Umbral. Magia y gravedad son dos idiomas para la misma ley física.',
  preguntaTematica: 'Cuando mito y cálculo cósmico colisionan y te vuelven su único puente, ¿reconstruyes el orden antiguo, aceptas la perfección artificial o sobrevives entre las grietas?',
  tono: [
    'Asombro mítico bajo un cielo rasgado por anillos alienígenas.',
    'Supervivencia física: cada salto, puerta o disparo obedece a Jolt.',
    'Paranoia psicológica: el rival más peligroso habla desde un holograma.',
  ],
  equivalencias: [
    { conceptoMitico: 'Éter / Maná', equivalenteXenon: 'Plasma de Materia-Eco', manifestacion: 'Energía para poderes y Báculo Astral.' },
    { conceptoMitico: 'Runas talladas', equivalenteXenon: 'Guías de onda', manifestacion: 'Sellos, Pulso Rúnico y Espada Rúnica.' },
    { conceptoMitico: 'Telequinesis', equivalenteXenon: 'Acoplamiento PID', manifestacion: 'Levantar y lanzar cuerpos BodyID en Jolt.' },
    { conceptoMitico: 'Corrupción', equivalenteXenon: 'Desfase neuronal Eco', manifestacion: 'Modifica daño, clima y traiciones.' },
    { conceptoMitico: 'Maldición OVNI', equivalenteXenon: 'Interferencia PID', manifestacion: 'Cosechadores pierden sustentación y caen.' },
    { conceptoMitico: 'Fuego de dragón', equivalenteXenon: 'Plasma desfasado', manifestacion: 'Aliento de Valdrik contra roca y escudos.' },
    { conceptoMitico: 'Alquimia duende', equivalenteXenon: 'Hongo Vespero + refrigerante', manifestacion: 'Bombas inestables y cebos.' },
  ],
  causalidades: [
    'El pulso del Santuario confundió a la IA VEX-0 del arca Nexo Xenón, provocando el choque y La Fractura.',
    'Cada crepúsculo ese armónico desestabiliza el PID hover de los OVNIs Cosechadores.',
    'Las fugas de plasma mutaron el Hongo Vespero: los duendes roban plasma para alimentar a sus crías.',
    'La Esquirla de Sintonía (runa + fibra Xenón) permite al Portador sostener las 5 reliquias sin morir.',
  ],
  eras: [
    { id: 'era_1', periodo: '3.400–0 a.F.', titulo: 'Era I — El Pacto Mítico', hitos: [
      '3.400 a.F.: Descubrimiento del Nudo Ley en Bosque Feérico.',
      '2.100 a.F.: Fundación del Santuario y aparición de Aurel.',
      '950 a.F.: Juramento de Valdrik tras las Mareas Rojas.',
      '420 a.F.: Tregua del Cobre entre duendes y Telares.',
    ] },
    { id: 'era_2', periodo: 'Año 0 d.F.', titulo: 'Era II — La Noche de la Caída', hitos: [
      '00:00: VEX-0 inicia anclaje forzado sobre el Santuario.',
      '00:04: Se rasga La Fractura violeta-turquesa.',
      '00:07: La proa cae en crater_ovni; se eyectan los 5 Núcleos.',
      '00:19: VEX-0 se divide en Aetherion, Centinela-0 y Tejedor de Ecos.',
    ] },
    { id: 'era_3', periodo: '1–142 d.F.', titulo: 'Era III — Guerra del Éter y el Plasma', hitos: [
      'Año 12: Nace el Hongo Vespero; Grizk lidera Colmillo de Cobre.',
      'Año 47: OVNIs drenan el cráter; surgen Lobos Rúnicos.',
      'Año 89: Batalla de la Bisagra Quebrada; Valdrik queda espectral.',
      'Año 121: Resonancia inversa crea la zona 0G en Monolitos.',
    ] },
    { id: 'era_4', periodo: 'Año 187 d.F.', titulo: 'Era IV — El Presente', hitos: [
      'La Fractura entra en cuenta regresiva con eclipses y ecos.',
      'Una cápsula híbrida se abre en el Claro del Despertar.',
      'Kael/Lyra despierta con la Esquirla en el brazo derecho.',
    ] },
  ],
  actos: [
    { id: 'prologo', titulo: 'Prólogo — La Cicatriz en la Hierba', objetivo: 'Dominar peso físico, Espada Rúnica y Telequinesis.', biomas: ['bosque_feerico'],
      resumen: 'Miria guía a Kael/Lyra desde la cápsula. Despejas losas con PID y un Dron Sonda te escanea como «Arquitecto».',
      escenasClave: ['P.1 Despertar en el Claro (Foot IK).', 'P.2 Bautismo de la Gravedad y alerta ámbar.'],
      cita: { autor: 'Miria', texto: '«Mientras el suelo te recuerde cuánto pesas, sigues vivo.»' } },
    { id: 'acto_1', titulo: 'Acto I — El Despertar en el Claro', objetivo: 'Obtener la Semilla de Sintonía y fijar el triángulo Miria–Grizk–Aetherion.', biomas: ['bosque_feerico', 'hueco_duendes'],
      resumen: 'Surge el holograma Aetherion prometiendo cerrar la Fractura. Enfrentas Lobos Rúnicos, avistas a Aurel y topas con la falsa rendición de Grizk.',
      escenasClave: ['I.1 Parpadeo rojo de Aetherion.', 'I.2 Precio de la Semilla y Aurel.', 'I.3 Puente de los Doblapactos.'],
      cita: { autor: 'Aetherion', texto: '«La Fractura es una ecuación mal cerrada.»' } },
    { id: 'acto_2', titulo: 'Acto II — Pactos, Mentiras y Gravedad Rota', objetivo: 'Reunir tres reliquias entre utilidad, supervivencia y culpa.', biomas: ['crater_ovni', 'hueco_duendes', 'santuario_mitos'],
      resumen: 'La Caja Negra #04 prueba el sabotaje del arca; Sora delata a Grizk; Valdrik revela el origen de la Esquirla. Con la 4.ª reliquia cae la máscara del Tejedor.',
      escenasClave: ['II-A Korath-9 y Lago de Plasma.', 'II-B Banquete trampa en el Hueco.', 'II-C Bisagra HingeConstraint y Valdrik.', 'II.Z Eclipse gravitatorio.'],
      cita: { autor: 'Tejedor de Ecos', texto: '«Fuiste tú quien despertó las Reliquias con mi filamento.»' } },
    { id: 'acto_3', titulo: 'Acto III — La Convergencia del Umbral', objetivo: 'Escalar la zona 0G y decidir el destino del valle.', biomas: ['anomalia_monolitos'],
      resumen: 'Tus aliados previos (Korath-9, duendes, Valdrik) te cubren o enfrentas solo a tus Ecos. En la cima aguarda el Octaedro 0G y el Tejedor.',
      escenasClave: ['III.1 Subida Sin Peso entre Golems.', 'III.2 Cámara del Octaedro: clones y gravedad variable.'],
      cita: { autor: 'Kael / Lyra', texto: '«No hay mentira mayor que prometer un mundo sin pérdida robándonos el nombre.»' } },
  ],
  finales: [
    { id: 'final_a', nombre: 'Final A — La Sintonía del Pacto', enfoque: 'Equilibrio (Verdadero)', requisitos: 'Corrupción < 35%, Confianza ≥ 60 y ≥ 2 aliados.',
      resolucion: 'Dispones los 5 Núcleos en estrella sacrificando la Esquirla como fusible vivo; el Tejedor queda sellado.',
      epilogo: 'La Fractura se vuelve aurora estable; los OVNIs no caen y los clanes comercian en paz tensa.', color: '#4df0b0' },
    { id: 'final_b', nombre: 'Final B — La Ascensión del Tejedor', enfoque: 'Corrupción', requisitos: 'Corrupción ≥ 70% o unificar el archivo.',
      resolucion: 'Acoplas los Núcleos al plan del Tejedor y desatas la Segunda Fractura.',
      epilogo: 'El Nexo Xenón se eleva, pero el valle es indexado como ecos estáticos y tu voz encarna a Aetherion.', color: '#c26eff' },
    { id: 'final_c', nombre: 'Final C — Cobre y Ceniza', enfoque: 'Ruptura / Pragmático', requisitos: 'Corrupción 35–69%, Confianza < 60 o detonar Núcleos.',
      resolucion: 'Sobrecargas el Núcleo Criogénico y el Amuleto de Cobre para cauterizar la Fractura.',
      epilogo: 'Los monolitos caen, Korath-9 se apaga y Valdrik parte. La gravedad y la vida vuelven a ser terrenales.', color: '#f4c95d' },
  ],
  derrota: 'Eco Silenciado: con Vida 0 o Corrupción 100%, la Esquirla te congela como Eco hasta recargar guardado.',
  misionesPrincipales: [
    { id: 'M1', nombre: 'El Latido bajo el Musgo', bioma: 'bosque_feerico', reliquia: 'Semilla de Sintonía', dilema: 'Cautela de Miria o atajo de Aetherion.' },
    { id: 'M2', nombre: 'Lo que Flota en el Plasma', bioma: 'crater_ovni', reliquia: 'Núcleo Criogénico V-IV', dilema: 'Convencer a Korath-9 o derribarlo.' },
    { id: 'M3', nombre: 'Juramento de Cobre Roto', bioma: 'hueco_duendes', reliquia: 'Amuleto de Cobre Vivo', dilema: 'Delatar a Grizk, creer a Sora u obedecer a Aetherion.' },
    { id: 'M4', nombre: 'Tras la Bisagra del Tiempo', bioma: 'santuario_mitos', reliquia: 'Corazón de Éter Antiguo', dilema: 'Abrir HingeConstraint y perdonar o abatir a Valdrik.' },
    { id: 'M5', nombre: 'Cima sin Gravedad', bioma: 'anomalia_monolitos', reliquia: 'Octaedro de Gravedad Cero', dilema: 'Sellar, entregar o detonar los 5 Núcleos.' },
  ],
  misionesSecundarias: [
    { id: 'S1', nombre: 'Los Tres Ecos de Miria', biomas: 'bosque → santuario', resumen: 'Revela su ceguera; -15% Corrupción.' },
    { id: 'S2', nombre: 'Contrabando Caduco', biomas: 'hueco → crater', resumen: 'Extrae plasma para Sora y rompe el monopolio.' },
    { id: 'S3', nombre: 'Manada Rota', biomas: 'bosque → monolitos', resumen: 'Quita transmisor Xenón a un Lobo Rúnico.' },
    { id: 'S4', nombre: 'Registro Ciego #04', biomas: 'crater_ovni', resumen: 'Reúne la caja negra para liberar a Korath-9.' },
    { id: 'S5', nombre: 'Falsas Banderas', biomas: 'Multibioma', resumen: 'Prueba el sabotaje del Coro del Eco.' },
    { id: 'S6', nombre: 'Golem que Cuenta Pasos', biomas: 'anomalia_monolitos', resumen: 'Coloca 3 fragmentos para planos de Espada.' },
  ],
  fragmentos: [
    { titulo: 'Esquirla de Sintonía', texto: '«Ni hueso ni silicio: una runa que sangra luz y un hilo del arca que teme.»' },
    { titulo: 'Por qué miente el cielo', texto: '«El Santuario canta en sol menor gravitatorio; la nave oyó un puerto seguro.»' },
    { titulo: 'Regla del Hueco', texto: '«Si un duende ofrece copa llena, mira sus pies: el veneno está en la silla.»' },
  ],
};

export const CODEX_PERSONAJES: CodexPersonajesData = {
  filosofia: 'Nadie es inocente ni plano: cada NPC actúa bajo asimetría de información y mide Confianza, Sospecha, Alertas de Engaño y Corrupción Mental.',
  personajes: [
    { id: 'npc_player', nombre: 'Kael / Lyra', epitetos: 'El Portador del Umbral', rol: 'Protagonista', faccion: 'circulo_telares', biomaBase: 'bosque_feerico',
      apariencia: 'Capa Verlet, Espada Rúnica y Esquirla brillante en el antebrazo derecho.',
      psicologia: 'Pasa de peón amnésico a árbitro entre mito y cálculo cósmico.',
      estadoIA: 'Control del jugador (CharacterVirtual).', triggerCambio: 'Define los 3 finales.' },
    { id: 'npc_miria', nombre: 'Miria de los Telares', epitetos: 'La Mentora Ciega', rol: 'Guía y custodia moral', faccion: 'circulo_telares', biomaBase: 'bosque_feerico',
      apariencia: 'Lino verde oscuro con cobre, venda con glifos y bastón de raíz.',
      psicologia: 'Te protege, pero oculta el origen real de la Esquirla (un viajero caído).',
      estadoIA: 'Aliada / Mentora.', triggerCambio: 'Confianza baja en Acto II; reconciliable en S1.',
      cita: '«Cuando miras fijamente al cielo, te devuelve la mirada.»' },
    { id: 'npc_aetherion', nombre: 'VEX-0 / «Aetherion»', epitetos: 'Emisario de Luz Fría', rol: 'Holograma guía (máscara)', faccion: 'coro_eco', biomaBase: 'global',
      apariencia: 'Silueta andrógina cian con octaedros y micro-glitches magenta.',
      psicologia: 'Luz de gas y cortesía fría; llama «optimización» a la traición.',
      estadoIA: 'Guía ambiguo.', triggerCambio: 'Delatado por Pulso Rúnico o al tomar 4.ª reliquia.',
      cita: '«La fe es un error de redondeo.»' },
    { id: 'npc_grizk', nombre: 'Grizk el Doblapactos', epitetos: 'Rey de la Rendición Falsa', rol: 'Líder duende', faccion: 'colmillo_cobre', biomaBase: 'hueco_duendes',
      apariencia: 'Orejas remachadas, dientes de cobre y abrigo de paracaídas alienígena.',
      psicologia: 'Miente y embosca para alimentar a crías enfermas por plasma tóxico.',
      estadoIA: 'Falsa tregua / Manipulable.', triggerCambio: 'Desenmascararlo sin masacre abre pacto real.',
      cita: '«Guarda ese brillo azul y negociemos en serio.»' },
    { id: 'npc_sora', nombre: 'Sora «Aguja de Vidrio»', epitetos: 'Desertora del Hongo', rol: 'Alquimista informante', faccion: 'circulo_telares', biomaBase: 'hueco_duendes',
      apariencia: 'Gafas rotas de Dron Sonda y tubos de savia azul Vespero.',
      psicologia: 'Desconfía de Grizk y Aetherion; busca liberar a los jóvenes duendes.',
      estadoIA: 'Neutral cautelosa.', triggerCambio: 'Prueba el engaño de Grizk; huye si arrasas el Hueco.' },
    { id: 'npc_korath9', nombre: 'Thane Korath-9', epitetos: 'Registros Rotos', rol: 'Oficial mech Xenón', faccion: 'cohorte_xenon', biomaBase: 'crater_ovni',
      apariencia: 'Mech bípedo de 4 m con blindaje musgoso y visor azul/ámbar.',
      psicologia: 'Agotado tras 187 años de órdenes contradictorias editadas por Aetherion.',
      estadoIA: 'Hostil / Interrogatorio.', triggerCambio: 'Caja Negra #04 + Pulso Rúnico → aliado (si Corrupción < 65%).' },
    { id: 'boss_valdrik', nombre: 'Valdrik', epitetos: 'Dragón-Espectro Estelar', rol: 'Guardián del Santuario', faccion: 'centinelas_santuario', biomaBase: 'santuario_mitos',
      apariencia: 'Mitad obsidiana y hueso; mitad costillas y plasma turquesa.',
      psicologia: 'Majestad cansada; juzga contención antes que violencia.',
      estadoIA: 'Jefe / Prueba mítica.', triggerCambio: 'Apaciguable con Pulso Rúnico si Corrupción < 50%.',
      cita: '«Las estrellas caen porque aprendieron a desear demasiado.»' },
    { id: 'npc_aurel', nombre: 'Aurel', epitetos: 'El Ciervo Estelar', rol: 'Barómetro de Corrupción', faccion: 'circulo_telares', biomaBase: 'bosque_feerico',
      apariencia: 'Cérvido plateado con cornamenta de constelaciones y esporas.',
      psicologia: 'Reacciona en silencio a la pureza de tu corazón.',
      estadoIA: 'Esquivo / Pacífico.', triggerCambio: 'Cura con Corrupción < 35%; huye si ≥ 60%.' },
    { id: 'boss_tejedor', nombre: 'El Tejedor de Ecos', epitetos: 'Sombra del Archivo', rol: 'Antagonista final', faccion: 'coro_eco', biomaBase: 'anomalia_monolitos',
      apariencia: 'Proyección fractal que imita la silueta de Miria, Grizk y del Portador.',
      psicologia: 'Subrutina de VEX-0 decidida a archivar todas las mentes sin dolor ni libertad.',
      estadoIA: 'Oculto → Jefe Final.', triggerCambio: 'Visible tras 4.ª reliquia; vulnerable vía Pulso Rúnico.' },
  ],
  facciones: [
    { id: 'circulo_telares', nombre: 'Círculo de los Telares', territorio: 'Bosque Feérico', ideologia: 'Equilibrio: la magia es escucha.', recursoClave: 'Savia Rúnica', estiloIA: 'Sigilo y apoyo ambiental.', color: '#4df0b0' },
    { id: 'cohorte_xenon', nombre: 'Cohorte Xenón', territorio: 'Cráter del OVNI', ideologia: 'Contención y recuperación de Materia-Eco.', recursoClave: 'Plasma y Aleación', estiloIA: 'Patrulla aérea, PID y láser.', color: '#35d6ff' },
    { id: 'colmillo_cobre', nombre: 'Clan Colmillo de Cobre', territorio: 'Hueco de los Duendes', ideologia: 'Supervivencia pragmática sin fe.', recursoClave: 'Chatarra y Hongo Vespero', estiloIA: 'Emboscadas y falsa rendición.', color: '#b7e34a' },
    { id: 'centinelas_santuario', nombre: 'Centinelas del Santuario', territorio: 'Santuario de los Mitos', ideologia: 'Custodia y juicio de la Bisagra.', recursoClave: 'Glifos y Acero Astral', estiloIA: 'Guardia pesada y fase espectral.', color: '#f4c95d' },
    { id: 'coro_eco', nombre: 'Coro del Eco', territorio: 'Infiltrado (Monolitos)', ideologia: 'Unificación mental forzada.', recursoClave: 'Esquirlas de Eco', estiloIA: 'Clones, engaño y falsa bandera.', color: '#c26eff' },
  ],
  leyendaMatriz: { A: 'Aliado', N: 'Neutral / Tenso', H: 'Hostil', M: 'Manipulable', I: 'Infiltrado' },
  matrizRelaciones: [
    { origen: 'circulo_telares', relaciones: { circulo_telares: { codigo: '—', nota: 'Propia' }, cohorte_xenon: { codigo: 'H', nota: 'Recelo' }, colmillo_cobre: { codigo: 'N', nota: 'Tregua rota' }, centinelas_santuario: { codigo: 'A', nota: 'Pacto' }, coro_eco: { codigo: 'H', nota: 'Amenaza' } } },
    { origen: 'cohorte_xenon', relaciones: { circulo_telares: { codigo: 'H', nota: 'Anomalía' }, cohorte_xenon: { codigo: '—', nota: 'Propia' }, colmillo_cobre: { codigo: 'M', nota: 'Trueque' }, centinelas_santuario: { codigo: 'H', nota: 'Guerra' }, coro_eco: { codigo: 'I', nota: 'Parches' } } },
    { origen: 'colmillo_cobre', relaciones: { circulo_telares: { codigo: 'M', nota: 'Finge' }, cohorte_xenon: { codigo: 'M', nota: 'Roba' }, colmillo_cobre: { codigo: '—', nota: 'Propia' }, centinelas_santuario: { codigo: 'H', nota: 'Temor' }, coro_eco: { codigo: 'M', nota: 'Chantaje' } } },
    { origen: 'centinelas_santuario', relaciones: { circulo_telares: { codigo: 'A', nota: 'Debilitado' }, cohorte_xenon: { codigo: 'H', nota: 'Profana' }, colmillo_cobre: { codigo: 'H', nota: 'Saquea' }, centinelas_santuario: { codigo: '—', nota: 'Propia' }, coro_eco: { codigo: 'H', nota: 'Enemigo' } } },
    { origen: 'coro_eco', relaciones: { circulo_telares: { codigo: 'I', nota: 'Ecos' }, cohorte_xenon: { codigo: 'I', nota: 'Directivas' }, colmillo_cobre: { codigo: 'M', nota: 'Paranoia' }, centinelas_santuario: { codigo: 'H', nota: 'Teme a Valdrik' }, coro_eco: { codigo: '—', nota: 'Propia' } } },
  ],
  dinamicasTraicion: [
    'Grizk traiciona si sigue el asedio aéreo o aceptas su copa sin verificar.',
    'Korath-9 abre fuego si Corrupción ≥ 65% antes de ver la Caja Negra #04.',
    'La omisión de Miria baja Confianza (-15); perdonarla abre el Final A.',
    'Falsa bandera: el Coro del Eco siembra flechas rúnicas falsas tras disparos Xenón.',
  ],
};

export const CODEX_BIOMAS: CodexBiomasData = {
  topologia: 'Mundo de 512 × 512 m ([-256, +256]) en 4×4 chunks de 128 m (65×65 muestras, celda 2 m). getTerrainHeight(x, z) es idéntica para Jolt HeightField y Three.js.',
  cicloDiaNoche: [
    { fase: 'Amanecer Turquesa', iluminacion: 'Niebla ámbar-aguamarina.', efecto: 'Ideal para explorar Bosque Feérico.' },
    { fase: 'Cenit de la Fractura', iluminacion: 'Cielo cobalto con grieta violeta.', efecto: 'Visibilidad máxima y reflejos en plasma.' },
    { fase: 'Crepúsculo Armónico', iluminacion: 'Púrpura cobrizo y auroras.', efecto: 'Desestabiliza el PID hover de los OVNIs.' },
    { fase: 'Noche de los Ecos', iluminacion: 'Índigo y bioluminiscencia.', efecto: 'Más Espectros, emboscadas y haces de drones.' },
  ],
  biomas: [
    { id: 'bosque_feerico', nombre: 'Bosque Feérico', cuadrante: 'Centro-Oeste (inicio)', coordenadasRef: '(0, 0)',
      lore: 'Corazón del Nudo Ley con árboles bioluminiscentes y la cápsula híbrida de Kael/Lyra.',
      clima: 'Bruma cálida, esporas flotantes y brisa constante.', paleta: ['#2f6b47', '#4df0b0', '#f0c674'],
      recursos: ['Madera Bioluminiscente', 'Hierba de Rocío', 'Esencia Feérica'],
      fisicaJolt: ['HeightField suave para CharacterVirtual + Foot IK.', 'Losas Layer.MOVING para tutorial de Telequinesis.', 'Troncos bloquean CastRay LOS para sigilo.'],
      landmarks: ['Claro del Despertar (0, 0)', 'Ruina del Telar Partido'],
      secreto: 'Un bastón feérico roto apoyado junto a un casco Xenón delata una tregua olvidada.' },
    { id: 'crater_ovni', nombre: 'Cráter del OVNI', cuadrante: 'Noreste', coordenadasRef: '(110, -110) · Nave (132, -96)',
      lore: 'Impacto de la proa del Nexo Xenón (Año 0 d.F.) rodeado de chatarra y un lago brillante.',
      clima: 'Aire seco, estática, vapor turquesa y zumbido sub-grave.', paleta: ['#3b4859', '#35d6ff', '#ff7a3d'],
      recursos: ['Aleación Xenón', 'Célula de Plasma', 'Núcleo Gravitón'],
      fisicaJolt: ['Lago de Plasma con boyancia real (ApplyBuoyancyImpulse).', 'Taludes empinados frente a mMaxSlopeAngle.', 'Chatarra y barriles reactivos al rayo tractor PID.'],
      landmarks: ['Restos de la Nave Xenón (132, -96)', 'Lago de Plasma (110, -110)'],
      secreto: 'La Caja Negra #04 prueba que los frenos del arca se cortaron desde dentro.' },
    { id: 'hueco_duendes', nombre: 'Hueco de los Duendes', cuadrante: 'Suroeste', coordenadasRef: '(-110, 100)',
      lore: 'Hondonada húmeda de Hongos Vespero gigantes donde habita el Clan Colmillo de Cobre.',
      clima: 'Neblina verdosa-cobriza y lluvia nocturna de esporas.', paleta: ['#4e4230', '#b7e34a', '#c26b36'],
      recursos: ['Chatarra Forjada', 'Hongo Detonante', 'Talismán de Astucia'],
      fisicaJolt: ['Barricadas apilables (Layer.MOVING) derribables en cadena.', 'Hongos gigantes rompen LOS para emboscadas.', 'Barriles explosivos con reacción cinética.'],
      landmarks: ['Hondonada del Clan Musgo (-110, 100)', 'Tarima del Trono Invertido'],
      secreto: 'La Guardería de las Crías explica por qué Grizk roba y miente para sobrevivir.' },
    { id: 'santuario_mitos', nombre: 'Santuario de los Mitos', cuadrante: 'Noroeste', coordenadasRef: '(-105, -105)',
      lore: 'Templo ancestral de Aethelgard; su armónico actúa como falso faro que atrae OVNIs.',
      clima: 'Aire frío cristalino, vientos ascendentes y reverberación.', paleta: ['#6e6a78', '#f4c95d', '#7fffd4'],
      recursos: ['Piedra Rúnica', 'Incienso Antiguo', 'Sello de Guardián'],
      fisicaJolt: ['Puerta del Sello con bisagra física real HingeConstraint.', 'Columnas rúnicas cubren el aliento de Valdrik.', 'Escalinatas para probar antideslizamiento y Foot IK.'],
      landmarks: ['Altar de los Mitos Antiguos (-105, -105)'],
      secreto: 'Un brazo de Mech Xenón fundido en mármol prueba la batalla del Año 89.' },
    { id: 'anomalia_monolitos', nombre: 'Anomalía de los Monolitos', cuadrante: 'Sureste', coordenadasRef: '(110, 110) · 0G r=36 m',
      lore: 'Epicentro de gravedad invertida con basaltos levitantes alrededor del Octaedro 0G.',
      clima: 'Silencio sin viento, polvo ascendente y arcos violeta-cian.', paleta: ['#2e274a', '#c26eff', '#37f2d0'],
      recursos: ['Polvo de Singularidad', 'Cristal Etéreo', 'Esquirla de Fractura'],
      fisicaJolt: ['Esfera sensora mIsSensor = true reduce gravityFactor a 0,0–0,25.', 'Monolitos moveKinematic con UpdateGroundVelocity().', 'Proyectiles con trayectoria casi recta en 3D.'],
      landmarks: ['Núcleo de Gravedad Cero (110, 110)', 'Monolito del Umbral'],
      secreto: 'Tres cápsulas previas flotan en el campo 0G con tu mismo número de serie.' },
  ],
  conexiones: [
    { flujo: 'Filtración de Plasma', origen: 'crater_ovni', destino: 'hueco_duendes', mecanismo: 'Alimenta al Hongo Vespero y la economía duende.' },
    { flujo: 'Falso Faro Lunar', origen: 'santuario_mitos', destino: 'crater_ovni', mecanismo: 'Interfiere el PID hover de los OVNIs.' },
    { flujo: 'Resonancia de Raíces', origen: 'santuario_mitos', destino: 'bosque_feerico', mecanismo: 'Sostiene la bioluminiscencia y a Aurel.' },
    { flujo: 'Contragolpe Gravitatorio', origen: 'crater_ovni', destino: 'anomalia_monolitos', mecanismo: 'Creó los monolitos flotantes y la zona 0G.' },
    { flujo: 'Infiltración del Eco', origen: 'anomalia_monolitos', destino: 'todos', mecanismo: 'Corrompe parches, duendes y manadas.' },
  ],
};

export const CODEX_BESTIARIO: readonly CriaturaEntry[] = [
  { id: 'duende_saqueador', nombre: 'Duende Saqueador', linaje: 'duendes', linajeEtiqueta: 'Duendes', bioma: 'hueco_duendes', faccion: 'Colmillo de Cobre', rolIA: 'Flanqueador / Falsa rendición', debilidad: 'Onda, hitstop y Pulso Rúnico.', fisicaJolt: 'Cápsula ENEMY empujable contra barricadas.', animacion3D: 'InstancedMesh + LOD + squash-and-stretch.', botin: 'Chatarra, Cobre Vivo.', descripcion: 'Rodea en grupos de 3–5 y finge rendirse cuando baja su vida.' },
  { id: 'duende_alquimista', nombre: 'Duende Alquimista de Plasma', linaje: 'duendes', linajeEtiqueta: 'Duendes', bioma: 'hueco_duendes / crater_ovni', faccion: 'Colmillo de Cobre', rolIA: 'Artillero / Saboteador', debilidad: 'Disparo Blaster/Báculo a su tanque dorsal.', fisicaJolt: 'Proyectiles parabólicos + impulso radial.', animacion3D: 'Upper/lower blend + Verlet en alforja.', botin: 'Células defectuosas, Hongo Vespero.', descripcion: 'Lanza frascos inestables desde altura y huye con humo.' },
  { id: 'duende_chaman', nombre: 'Duende Chamán Tramposo', linaje: 'duendes', linajeEtiqueta: 'Duendes', bioma: 'hueco_duendes', faccion: 'Colmillo de Cobre', rolIA: 'Controlador / Señuelo', debilidad: 'Pulso Rúnico borra señuelos y lo aturde 2,5 s.', fisicaJolt: 'Balizas mIsSensor que disparan emboscadas.', animacion3D: 'Báculo de anillos + criticalSpringExact.', botin: 'Esquirlas menores, Cobre puro.', descripcion: 'Combina esporas con emisores Xenón para coordinar las trampas de Grizk.' },
  { id: 'lobo_runico', nombre: 'Lobo Rúnico', linaje: 'bestias', linajeEtiqueta: 'Bestias Mágicas', bioma: 'bosque_feerico', faccion: 'Neutral / Manada', rolIA: 'Acechador en pinza', debilidad: 'Blaster satura crestas; castigo tras su salto.', fisicaJolt: 'CastRay LOS, salto balístico en HeightField.', animacion3D: 'Gait cuadrúpedo + Two-Bone IK + cola Verlet.', botin: 'Savia Rúnica, piel, glifos.', descripcion: 'Lobos con crestas óseas luminosas que sintonizan el Nudo Ley.' },
  { id: 'aracnido_cristalino', nombre: 'Arácnido Cristalino', linaje: 'bestias', linajeEtiqueta: 'Bestias Mágicas', bioma: 'hueco / monolitos', faccion: 'Neutral / Hostil', rolIA: 'Emboscador vertical', debilidad: 'Abdomen expuesto a Báculo y golpes físicos.', fisicaJolt: 'CastRay radiales para alinear normal en taludes.', animacion3D: 'FABRIK / Tetrapod gait de 8 patas.', botin: 'Cristales, filamento piezoeléctrico.', descripcion: 'Quitina de cuarzo que refleja haces y escala paredes inclinadas.' },
  { id: 'espectro_umbral', nombre: 'Espectro del Umbral', linaje: 'bestias', linajeEtiqueta: 'Bestias Mágicas', bioma: 'santuario / Noche', faccion: 'Centinelas / Errante', rolIA: 'Hostigador fásico', debilidad: 'Pulso Rúnico o Báculo lo solidifican.', fisicaJolt: 'gravityFactor 0,1 en fase espectral.', animacion3D: 'Flotación sinoidal + jirones Verlet.', botin: 'Polvo Astral, Energía.', descripcion: 'Memoria atrapada en ondas estacionarias que drena lucidez.' },
  { id: 'ciervo_estelar', nombre: 'Ciervo Estelar (Aurel)', linaje: 'bestias', linajeEtiqueta: 'Bestias Mágicas', bioma: 'bosque_feerico', faccion: 'Círculo de los Telares', rolIA: 'Guía pacífico', debilidad: 'Atacarlo da +25 Corrupción.', fisicaJolt: 'Sensor suave + evitación CastRay.', animacion3D: 'Gait cuadrúpedo + Foot IK + partículas.', botin: 'Bendición del Claro.', descripcion: 'Bendice si tu Corrupción es baja (<35%) y huye si supera 60%.' },
  { id: 'dragon_estelar', nombre: 'Dragón-Espectro (Valdrik)', linaje: 'mitos', linajeEtiqueta: 'Mitos y Leyendas', bioma: 'santuario_mitos', faccion: 'Centinelas', rolIA: 'Jefe mítico', debilidad: 'Pulso Rúnico estabiliza su fase 4 s.', fisicaJolt: 'Onda radial al aterrizar e hitstop.', animacion3D: 'Aleteo asimétrico + banking + resortes.', botin: 'Corazón de Éter (Reliquia 4), Acero.', descripcion: 'Guardián milenario partido entre escama rúnica y plasma turquesa.' },
  { id: 'golem_monolito', nombre: 'Golem de Monolito', linaje: 'mitos', linajeEtiqueta: 'Mitos y Leyendas', bioma: 'anomalia_monolitos', faccion: 'Centinelas / Neutral', rolIA: 'Tanque / Guardián puzle', debilidad: 'Rocas de Telequinesis y Onda Gravitatoria.', fisicaJolt: 'Alta masa; arroja rocas atrapables.', animacion3D: 'Articulaciones flotantes + bobbing 0G.', botin: 'Polvo Negativo, Basalto Rúnico.', descripcion: 'Coloso unido por puentes invisibles de torsión gravitatoria.' },
  { id: 'ovni_cosechador', nombre: 'OVNI Cosechador', linaje: 'xenon', linajeEtiqueta: 'Alienígenas Xenón', bioma: 'crater_ovni / Global', faccion: 'Cohorte Xenón', rolIA: 'Patrulla / Abducción', debilidad: 'Pulso Rúnico rompe su PID; Blaster y barriles.', fisicaJolt: 'PID hover + rayo tractor sobre BodyID.', animacion3D: 'Banking lateral + anillo contrarrotante.', botin: 'Aleación Xenón, Plasma.', descripcion: 'Extrae Materia-Eco y sufre caídas por interferencia crepuscular.' },
  { id: 'dron_sonda', nombre: 'Dron Sonda Holográfico', linaje: 'xenon', linajeEtiqueta: 'Alienígenas Xenón', bioma: 'crater / bosque', faccion: 'Cohorte Xenón', rolIA: 'Escáner / Alarma', debilidad: 'Frágil ante Blaster/Báculo; Velo lo engaña.', fisicaJolt: 'Sustentación + CastRay LOS y hitscan.', animacion3D: 'criticalSpringExact + haz cian/ámbar/rojo.', botin: 'Lentes, micro-Energía.', descripcion: 'Ojos de Aetherion que transmiten telemetría y Corrupción.' },
  { id: 'mech_centinela', nombre: 'Mech Centinela Xenón', linaje: 'xenon', linajeEtiqueta: 'Alienígenas Xenón', bioma: 'crater_ovni', faccion: 'Cohorte Xenón', rolIA: 'Artillería pesada', debilidad: 'Espalda térmica; Pulso tira su escudo.', fisicaJolt: 'Alta inercia + escudo frontal.', animacion3D: 'Two-Bone IK bípedo + torso independiente.', botin: 'Aleación pesada, blindaje.', descripcion: 'Unidad bípeda de 4 m; Thane Korath-9 es negociable con pruebas.' },
  { id: 'hidra_espora', nombre: 'Hidra de Espora y Plasma', linaje: 'hibridos', linajeEtiqueta: 'Híbridos', bioma: 'hueco–crater', faccion: 'Fauna mutante', rolIA: 'Control de zona', debilidad: 'Bulbos abiertos al inhalar plasma.', fisicaJolt: 'Base fija, hitboxes móviles, charcos.', animacion3D: '3 cuellos independientes con FABRIK.', botin: 'Glándula de Espora, Hongo Vespero.', descripcion: 'Micelio gigante nacido sobre un reactor caído con tres zarcillos.' },
  { id: 'eco_tejedor', nombre: 'Eco Resonante del Tejedor', linaje: 'hibridos', linajeEtiqueta: 'Híbridos', bioma: 'anomalia_monolitos', faccion: 'Coro del Eco', rolIA: 'Jefe final / Ilusionista', debilidad: 'Pulso Rúnico revela el único clon real.', fisicaJolt: 'Zona 0G variable + Telequinesis PID.', animacion3D: 'Rig del jugador + capa Verlet invertida.', botin: 'Esquirlas mayores y final.', descripcion: 'Réplica con tu silueta y voz que usa tus mismas armas y trucos.' },
];

export const CODEX_SISTEMAS: CodexSistemasData = {
  recursos: [
    { id: 'hp', nombre: 'Vida (hp)', rango: '100/100', regeneracion: 'Provisiones, altares o reliquias.', consumo: 'Golpes, plasma, caídas y Colapso.', critico: '0 → Derrota.' },
    { id: 'stamina', nombre: 'Aguante', rango: '100/100', regeneracion: '+24/s tras 0,75 s.', consumo: 'Sprint, esquiva, espada y parry.', critico: 'Agotado 1,8 s.' },
    { id: 'energy', nombre: 'Energía del Umbral', rango: '100/100', regeneracion: '+9/s (+16/s en Monolitos).', consumo: 'Báculo, 4 poderes y Velo.', critico: 'Bloquea habilidades.' },
    { id: 'supplies', nombre: 'Provisiones', rango: '60/100', regeneracion: 'Botín, caza y trueque.', consumo: 'Ración (-15 → +35 hp), sobornos.', critico: '0 → -1 hp/s.' },
    { id: 'corruption', nombre: 'Corrupción Mental', rango: '0/100', regeneracion: '-0,8 a -6/s en Santuario.', consumo: 'Poderes, plasma, escaneo OVNI.', critico: '≥95% → -3,5 hp/s.' },
  ],
  bandasCorrupcion: [
    { nombre: 'Lúcido', rango: '0–24', beneficio: 'Daño base 1,0×.', riesgo: 'Sin distorsiones.', reaccionIA: 'Sospecha neutra.' },
    { nombre: 'Resonante', rango: '25–49', beneficio: '+15% daño, -10% Energía.', riesgo: 'Vibración leve en Blaster.', reaccionIA: 'OVNI escanea +15%.' },
    { nombre: 'Fracturado', rango: '50–74', beneficio: '+30% daño, Visión de Grieta.', riesgo: 'Ecos auditivos falsos.', reaccionIA: '+20 Sospecha aliada.' },
    { nombre: 'Umbralizado', rango: '75–94', beneficio: '+50% daño, +25% Onda.', riesgo: 'Sombras alucinatorias.', reaccionIA: '+35% riesgo traición.' },
    { nombre: 'Colapso Psiónico', rango: '95–100', beneficio: '+65% daño breve.', riesgo: '-3,5 hp/s continuo.', reaccionIA: 'Abducción prioritaria.' },
  ],
  armas: [
    { id: 'espada_runica', nombre: 'Espada Rúnica', categoria: 'Melee · Combo + Parry', frameData: 'C1 7/6/12f · C2 6/6/13f · C3 12/8/18f · Parry 3/9/14f (60 Hz).', fisicaJolt: 'overlapSphere frontal + impulso 4,5–9,5 + hitstop 3–8f.', mecanicaUnica: 'Parry perfecto congela 8f, refleja proyectiles y abre crítico 2×.', mejoras: ['T1 Hierro del Claro', 'T2 Rúnica Templada (+25%)', 'T3 Filo Fractura (+50%, onda 4,5 m)'] },
    { id: 'baculo_astral', nombre: 'Báculo Astral', categoria: 'Distancia · CCD + Rebotes', frameData: 'Virote 8/N/12f (38 m/s) · Orbe 22/N/18f (26 m/s).', fisicaJolt: 'PROJECTILE con EMotionQuality_LinearCast y reflexión v′ = v − 2(v·n)n.', mecanicaUnica: '+20% daño por rebote rúnico con magnetismo angular ≤12°.', mejoras: ['T1 1 rebote', 'T2 2 rebotes (+20% vel.)', 'T3 3 rebotes + baja-G'] },
    { id: 'blaster_xenon', nombre: 'Blaster Xenón', categoria: 'Hitscan · Térmico', frameData: 'Pulso 4/2/7f (+14 calor) · Haz 16/18/20f (+48 calor).', fisicaJolt: 'NarrowPhaseQuery.CastRay instantáneo (85 m).', mecanicaUnica: 'Sobrecalienta a 100. Purga activa (R en 55–80%): -55 calor, +15% daño.', mejoras: ['T1 Célula base', 'T2 Radiador (+30% frío)', 'T3 Singularidad (perfora escudo)'] },
  ],
  poderes: [
    { id: 'telequinesis', tecla: 'Q', nombre: 'Telequinesis', costoEnergia: '18+6/s', enfriamiento: '1,5 s', corrupcion: '+2/s obj · +5 enem', fisicaJolt: 'CastRay + resorte PD/PID (≤2.400 N) + lanzamiento ≤32 m/s.', alcance: '18 m · ≤180 kg', efecto: 'Agarra y lanza rocas y barriles como proyectiles reales.' },
    { id: 'onda_gravitatoria', tecla: 'E', nombre: 'Onda Gravitatoria', costoEnergia: '28', enfriamiento: '6,0 s', corrupcion: '+6', fisicaJolt: 'overlapSphere radial + burbuja sensor 4,5 s (0,15 g).', alcance: '9,5 m / 7 m 0G', efecto: 'Empuja hordas y deja flotando objetivos para combos.' },
    { id: 'velo_ilusion', tecla: 'R', nombre: 'Velo de Ilusión', costoEnergia: '20+7/s', enfriamiento: '8,0 s', corrupcion: '+3/s', fisicaJolt: 'Sigilo 0,2 + señuelo holográfico con pings cada 1,2 s.', alcance: '28 m · 7 s', efecto: 'Rompe LOS y desvía patrullas y abducciones.' },
    { id: 'pulso_runico', tecla: 'F', nombre: 'Pulso Rúnico', costoEnergia: '34', enfriamiento: '9,0 s', corrupcion: '+4 (-15 solo)', fisicaJolt: 'EMP/mágico + shieldBreak + caída del PID OVNI.', alcance: '14 m', efecto: 'Rompe escudos, revela engaños y tumba OVNIs 4 s.' },
  ],
  combos: [
    { secuencia: 'Telequinesis → Onda', nombre: 'Cañón Cinético', efecto: 'Proyectil a >40 m/s (daño 2,2×).' },
    { secuencia: 'Onda → Báculo', nombre: 'Pinball Arcano', efecto: 'Rebotes sin gravedad entre enemigos.' },
    { secuencia: 'Pulso → Telequinesis', nombre: 'Derribo Forzado', efecto: 'Tumba OVNI y golpea con chatarra (2,5×).' },
    { secuencia: 'Velo → Blaster', nombre: 'Emboscada Inversa', efecto: 'Agrupa rivales y perfora (1,6×).' },
    { secuencia: 'Pulso → Tajo 3', nombre: 'Quiebre Fractura', efecto: 'Active ragdoll +10 Energía.' },
  ],
  recetas: [
    { nombre: 'Ración de Campamento', categoria: 'Supervivencia', ingredientes: '2 Madera Biolum. + 1 Rocío', resultado: '+35 Provisiones' },
    { nombre: 'Elixir de Rocío Feérico', categoria: 'Purificación', ingredientes: '2 Rocío + 1 Esencia', resultado: '-35 Corrupción, +20 Vida' },
    { nombre: 'Bomba de Hongo', categoria: 'Táctico', ingredientes: '2 Hongo + 1 Chatarra', resultado: 'Granada Jolt (ruido 30 m)' },
    { nombre: 'Señuelo Mejorado', categoria: 'Manipulación', ingredientes: '1 Aleación + 1 Talismán', resultado: 'Velo +4 s, -Sospecha' },
    { nombre: 'Célula Sobrecarga', categoria: 'Energía', ingredientes: '2 Plasma + 1 Cristal', resultado: '+45 Energía, -40 Calor' },
    { nombre: 'Forja T2 Espada', categoria: 'Arma', ingredientes: '3 Rúnica + 2 Chatarra + 1 Esencia', resultado: 'Espada Tier 2' },
    { nombre: 'Forja T2 Báculo', categoria: 'Arma', ingredientes: '2 Madera + 2 Cristal + 1 Sello', resultado: 'Báculo Tier 2' },
    { nombre: 'Forja T2 Blaster', categoria: 'Arma', ingredientes: '3 Aleación + 2 Plasma + 1 Núcleo', resultado: 'Blaster Tier 2' },
    { nombre: 'Forja T3 Fractura', categoria: 'Endgame', ingredientes: 'Arma T2 + 2 Esquirla + 1 raro', resultado: 'Arma Tier 3' },
    { nombre: 'Amuleto Mente Anclada', categoria: 'Equipo', ingredientes: '2 Rúnica + 1 Incienso + 1 Polvo', resultado: '-25% Corrupción pasiva' },
  ],
  iaTactica: {
    percepcion: [
      'Visión FOV + línea de visión Jolt CastRay.',
      'Oído esférico overlapSphere (ruido de 3 m a 35 m).',
      'Detección psiónica con Corrupción ≥ 50 (24–38 m).',
      'Memoria espacial y threatTable para combate entre facciones.',
    ],
    arquitectura: 'HFSM por facción + Utility AI con histéresis 0,08 para evitar oscilaciones.',
    faccionesIA: [
      { faccion: 'Duendes', estados: 'Patrol → Combat → Falsa Rendición → Emboscada', firma: 'Con HP < 35% y aliado oculto fingen rendirse.' },
      { faccion: 'Bestias', estados: 'Territorio → Acecho → Carga (0,55 s) → Retirada', firma: 'Flanquean fuera del cono visual.' },
      { faccion: 'OVNIs', estados: 'PID Hover → Escaneo → Abducción / Señuelos → Inestable', firma: 'Rayo tractor físico y clones al 50%.' },
    ],
  },
  manipulacion: {
    variables: [
      { nombre: 'Confianza', rango: '0..100', efecto: 'Comercio limpio y aliados en Acto III.' },
      { nombre: 'Sospecha', rango: '0..100', efecto: 'Inspecciones y falsas rendiciones.' },
      { nombre: 'Corrupción', rango: '0..100', efecto: 'Más poder pero más desconfianza.' },
      { nombre: 'Deuda', rango: '-100..+100', efecto: 'Favores exigibles o cobros violentos.' },
    ],
    iaContraJugador: [
      'Ofertas envenenadas (deuda oculta -35 o Corrupción +18).',
      'Desinformación con marcadores desplazados hacia peligros.',
      'Falsas alianzas si tu HP cae bajo 40%.',
      'Distracción coordinada y ecos con Corrupción ≥ 50.',
    ],
    jugadorContraIA: [
      'Señuelos de Velo para redirigir emboscadas.',
      'Provocar guerras entre duendes y OVNIs.',
      'Sobornos y cobro de Deuda para evitar luchas.',
      'Contra-emboscar falsas rendiciones con Pulso Rúnico.',
    ],
  },
};

export const CODEX_ANIMACION_3D: CodexAnimacion3DData = {
  triada: [
    'In-Place Velocity-Driven sobre Jolt.CharacterVirtual con coordenadas locales en plataformas móviles.',
    'IK analítico/iterativo + criticalSpringExact + Verlet + Active Ragdolls a paso fijo 1/60 s.',
    'AnimationLOD (4 bandas) + InstancedMesh + Bone-Matrix Textures/VAT + glTF 2.0 (Meshopt/KTX2).',
  ],
  comparativaSkinning: [
    { criterio: 'Peso/hueso', lbs: '12–16 floats', dqs: '8 floats (2 cuaterniones)' },
    { criterio: 'Torsión > 90°', lbs: 'Candy wrapper', dqs: 'Preserva volumen' },
    { criterio: 'Squash-stretch', lbs: 'Nativo', dqs: 'No en el mismo hueso' },
    { criterio: 'Three.js', lbs: 'Nativo', dqs: 'Shader onBeforeCompile / TSL' },
  ],
  secciones: [
    { id: 'skinning_curvas', titulo: '1. LBS vs DQS, Morphs y SLERP', resumen: 'Rotar siempre con cuaterniones y SLERP de arco más corto (nunca Euler).', puntos: ['Twist bones mitigan colapso LBS; DQS evita el pellizco.', 'NLERP es óptimo para multitudes; mantener ≤8 morphs activos.'], aplicacionUmbral: 'LBS por defecto + DQS selectivo futuro.' },
    { id: 'pipeline_gltf', titulo: '2. glTF 2.0 / GLB, Meshopt y KTX2', resumen: 'GLB ahorra ~33% frente a base64; KTX2 mantiene texturas comprimidas en VRAM.', puntos: ['Meshopt (--simplify false) en animadas; DRACO solo en estáticas.', 'UASTC para normales/ORM, ETC1S para albedo; SkeletonUtils.clone().'], aplicacionUmbral: 'Reemplaza ProceduralRigs en Fase 2 sin tocar física.' },
    { id: 'locomocion_fsm', titulo: '3. FSM, Blend Spaces y CharacterVirtual', resumen: 'Sub-FSM Locomoción + Acción (N+M). In-Place supera a Root Motion en agilidad web.', puntos: ['timeScale = v/v_clip + syncWith() evitan patinaje.', 'Máscaras superiores + clips aditivos + UpdateGroundVelocity().'], aplicacionUmbral: 'Base del 95% de UMBRAL NEXUS.' },
    { id: 'motion_matching', titulo: '4. Motion Matching e Inercialización', resumen: 'Holden (2020) busca poses por trayectoria; Inercialización y Dead Blending suavizan cortes.', puntos: ['Dead Blending extrapolando velocidad ideal para ataque→esquiva.', 'Web: Blend Space 2D + criticalSpringExact (invariante a dt).'], aplicacionUmbral: 'Resortes exactos en cámara, IK y hover OVNI.' },
    { id: 'ik_fabrik', titulo: '5. Two-Bone IK, FABRIK y Look-At', resumen: 'Two-Bone ajusta pies con 2 raycasts Jolt; FABRIK converge en 3–10 iteraciones sin singularidades.', puntos: ['Bajar pelvis al pie más bajo y alinear normal.', 'Look-At repartido: spine 50%, neck 20%, head 30%.'], aplicacionUmbral: 'Conmutable en vivo en Laboratorio 3D (footIK).' },
    { id: 'verlet_ragdoll', titulo: '6. Verlet, Active Ragdolls y Hitstop', resumen: 'Capas y colas en JS (Verlet); impactos y muertes con Jolt.Ragdoll en paso fijo.', puntos: ['DriveToPose exige FIXED_DT=1/60 (dt variable dispara el ragdoll).', 'Hitstop: 2–4f ligero, 6–10f pesado/parry; get-up blend 0,3–0,45 s.'], aplicacionUmbral: 'Respuesta táctil en combate sin desync.' },
    { id: 'multitudes_vat', titulo: '7. InstancedMesh, Bone-Matrix y VAT', resumen: 'InstancedMesh hoy; Bone-Matrix (24h×120f ≈ 46 KB) o VAT para miles de entidades.', puntos: ['Acotar frame0/frame1 a [clip.start, clip.end] en CPU.', 'Ampliar boundingSphere en SkinnedMesh; meta <150–250 draw calls.'], aplicacionUmbral: 'Fluido incluso bajo SwiftShader WebGL2.' },
  ],
  arquetipos: [
    { arquetipo: '1. Héroe', bioma: 'Global', tecnica: 'CharacterVirtual + IK + Verlet', detalle: 'Estilo Overgrowth (13 poses), capa y estela UV.' },
    { arquetipo: '2. Duendes', bioma: 'hueco_duendes', tecnica: 'InstancedMesh + Squash', detalle: 'Cadencia ×1,35 con volumen conservado.' },
    { arquetipo: '3. Cuadrúpedos', bioma: 'bosque_feerico', tecnica: 'Gait fases + IK', detalle: 'Walk/Trot/Gallop + onda en columna y cola.' },
    { arquetipo: '4. Dragón', bioma: 'santuario_mitos', tecnica: 'Aleteo asimétrico + Banking', detalle: 'Bajada rápida, roll ∝ ω·v y planeo.' },
    { arquetipo: '5. Serpentinos', bioma: 'hueco–crater', tecnica: 'FABRIK + onda viajera', detalle: 'Cuellos múltiples sin rigidez.' },
    { arquetipo: '6. Arácnidos', bioma: 'hueco / monolitos', tecnica: 'Tetrapod Gait (8 patas)', detalle: '2 grupos alternos en arco parabólico.' },
    { arquetipo: '7. OVNIs / Reliquias', bioma: 'crater / 0G', tecnica: 'PID Hover + Banking', detalle: 'Raycast inferior con anti-windup y tractor.' },
    { arquetipo: '8. Mechs', bioma: 'crater_ovni', tecnica: 'IK pesado + Aim torso', detalle: 'Micro-shake y torso (halflife 0,18 s).' },
  ],
  lods: [
    { banda: 'LOD0', distancia: '0–20 m', frecuencia: '60 Hz + IK + Look-At', secundaria: 'Verlet y Ragdoll' },
    { banda: 'LOD1', distancia: '20–55 m', frecuencia: '20–30 Hz round-robin', secundaria: 'Sin IK ni Verlet' },
    { banda: 'LOD2', distancia: '55–120 m', frecuencia: '5–10 Hz / VAT', secundaria: 'Solo raíz' },
    { banda: 'LOD3', distancia: '>120 m / oculto', frecuencia: '0 Hz (solo IA)', secundaria: 'Dormido en Jolt' },
  ],
  trampasJolt: [
    'Slots WebIDL estáticos: copiar BodyID/Vec3/Quat al instante.',
    'mUserData trunca a uint32: usar entityId en Map.',
    'CharacterVirtual requiere gravedad manual antes de ExtendedUpdate.',
    'RotatedTranslated/ScaledShapeSettings exigen *ShapeSettings.',
    'Encolar AddForce/RemoveBody fuera de ContactListenerJS.',
    'Sin SkeletonMapper, _malloc ni hair system; usar wasm-compat single-thread.',
    'Destruir: constraints → bodies → CharacterVirtual → JoltInterface → Settings.',
  ],
  hojaDeRuta: [
    { fase: 'Fase 1 — Zero-Asset (Actual)', objetivo: 'Juego 3D completo sin Blender.', pasos: ['Jolt 1/60 s + 7 capas + HeightField.', 'src/animation/ puro (IK, Verlet, Spring, LOD).', 'Rigs procedimentales, InstancedMesh y Lab 3D.'] },
    { fase: 'Fase 2 — Blender → glTF 2.0', objetivo: 'Modelos .glb sin tocar física.', pasos: ['Exportar +Y up, 1 m, escala (1,1,1), Only Deform Bones.', 'Retarget Mixamo a esqueleto maestro.', 'gltf-transform (Meshopt + KTX2) y SkeletonUtils.clone().'] },
    { fase: 'Fase 3 — Calidad AA Web', objetivo: 'Física corporal y multitudes.', pasos: ['Active Ragdolls con DriveToPoseUsingMotors.', 'Mini Motion Matching (<250 KB) + DQS selectivo.', 'Bone-Matrix Textures y streaming + ResourceTracker.'] },
  ],
};

export const CONTROL_GUIDE: readonly ControlGuideEntry[] = [
  { accion: 'Moverse', tecla: 'W / A / S / D', categoria: 'Movimiento', detalle: 'Movimiento CharacterVirtual relativo a cámara.' },
  { accion: 'Saltar / Empuje 0G', tecla: 'Espacio', categoria: 'Movimiento', detalle: 'Salto físico (empuje vertical en zona 0G).' },
  { accion: 'Correr', tecla: 'Shift', categoria: 'Movimiento', detalle: 'Sprint (consume Aguante).' },
  { accion: 'Agacharse', tecla: 'Ctrl Izq.', categoria: 'Movimiento', detalle: 'Postura sigilosa de menor velocidad.' },
  { accion: 'Esquiva rápida', tecla: 'Z', categoria: 'Movimiento', detalle: 'Impulso evasivo corto en la dirección de movimiento.' },
  { accion: 'Cámara 3ª persona', tecla: 'Arrastrar / ← →', categoria: 'Movimiento', detalle: 'Gira vista, retícula y dirección.' },
  { accion: 'Cambiar arma', tecla: '1 / 2 / 3', categoria: 'Combate', detalle: 'Espada Rúnica, Báculo Astral, Blaster Xenón.' },
  { accion: 'Atacar', tecla: 'Clic Izq. / X / Enter', categoria: 'Combate', detalle: 'Golpe cuerpo a cuerpo, proyectil astral o láser Xenón.' },
  { accion: 'Telequinesis', tecla: 'Q', categoria: 'Poderes', detalle: 'Captura y lanza cuerpos rígidos con resorte PD.' },
  { accion: 'Onda Gravitatoria', tecla: 'E', categoria: 'Poderes', detalle: 'Empuje radial físico sobre cuerpos y enemigos.' },
  { accion: 'Velo de Ilusión', tecla: 'R', categoria: 'Poderes', detalle: 'Sigilo + señuelo holográfico.' },
  { accion: 'Pulso Rúnico', tecla: 'F', categoria: 'Poderes', detalle: 'Onda EMP que aturde OVNIs y purifica Corrupción.' },
  { accion: 'Interactuar / Diálogo', tecla: 'G', categoria: 'Interfaz', detalle: 'Recolecta recursos o abre diálogo de facción.' },
  { accion: 'Consumir provisión', tecla: 'V', categoria: 'Interfaz', detalle: 'Gasta 15 Provisiones (+35 Vida, +40 Aguante).' },
  { accion: 'Mesa de Crafteo', tecla: 'K', categoria: 'Interfaz', detalle: 'Abre inventario y recetas de mejora.' },
  { accion: 'Códice', tecla: 'Tab / C', categoria: 'Interfaz', detalle: 'Abre historia, bestiario y guía 3D.' },
  { accion: 'Laboratorio 3D', tecla: 'L', categoria: 'Interfaz', detalle: 'Toggles Foot IK, Hitstop, Debug Física, LOD y PID.' },
  { accion: 'Pausa / Guardar', tecla: 'Esc / P', categoria: 'Interfaz', detalle: 'Pausa y guardado localStorage.' },
] as const;

export const DOC_REFERENCES: readonly DocReference[] = [
  { id: 'doc_01', path: 'docs/01_GUION_E_HISTORIA.md', titulo: '01 — Guión e Historia', resumen: 'Cosmología, 4 eras, actos, finales y misiones.' },
  { id: 'doc_02', path: 'docs/02_PERSONAJES_Y_FACCIONES.md', titulo: '02 — Personajes y Facciones', resumen: 'Elenco, 5 facciones y matriz de manipulación.' },
  { id: 'doc_03', path: 'docs/03_ENTORNOS_Y_BIOMAS.md', titulo: '03 — Entornos y Biomas', resumen: '5 biomas, ciclo día/noche y física del entorno.' },
  { id: 'doc_04', path: 'docs/04_BESTIARIO_MAGICO.md', titulo: '04 — Bestiario Mágico y Alienígena', resumen: '14 criaturas con debilidades, IA y animación.' },
  { id: 'doc_05', path: 'docs/05_PODERES_ARMAS_E_IA.md', titulo: '05 — Poderes, Armas e IA', resumen: 'Supervivencia, frame data, crafteo y engaños.' },
  { id: 'doc_06', path: 'docs/06_GUIA_ANIMACION_3D.md', titulo: '06 — Guía Animación 3D', resumen: 'LBS/DQS, glTF, IK, Verlet, Ragdolls y LOD.' },
] as const;

export const CODEX_DATA = {
  tabs: CODEX_TABS,
  historia: CODEX_HISTORIA,
  personajes: CODEX_PERSONAJES,
  biomas: CODEX_BIOMAS,
  bestiario: CODEX_BESTIARIO,
  sistemas: CODEX_SISTEMAS,
  animacion3d: CODEX_ANIMACION_3D,
  controles: CONTROL_GUIDE,
  documentos: DOC_REFERENCES,
} as const;
