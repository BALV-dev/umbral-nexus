/**
 * Códice Interactivo de UMBRAL NEXUS — 6 pestañas en español pobladas desde `CODEX_DATA`.
 * Incluye matriz interactiva 5×5 de facciones y filtros de linaje en el Bestiario.
 */
import {
  CODEX_DATA,
  DOC_REFERENCES,
  type CodexTabId,
  type FaccionId,
  type LinajeBestiario,
} from '../content';

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function quote(str: string): string {
  const cleaned = str.trim().replace(/^«+/, '').replace(/»+$/, '').trim();
  return `«${esc(cleaned)}»`;
}

const TAB_LABELS: Record<CodexTabId, string> = {
  historia: 'Historia',
  personajes: 'Personajes',
  biomas: 'Biomas',
  bestiario: 'Bestiario',
  sistemas: 'Sistemas',
  animacion3d: 'Animación 3D',
};

const FACTION_SHORT: Record<FaccionId, string> = {
  circulo_telares: 'Telares',
  cohorte_xenon: 'Xenón',
  colmillo_cobre: 'Colmillo',
  centinelas_santuario: 'Centinelas',
  coro_eco: 'Coro Eco',
};

export class CodexModal {
  public readonly element: HTMLElement;
  private readonly tabsBar: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabButtons = new Map<CodexTabId, HTMLButtonElement>();
  private activeTab: CodexTabId = 'historia';
  private beastFilter: LinajeBestiario | 'todos' = 'todos';
  private selectedMatrixNote = 'Pulsa o pasa el cursor sobre una celda de la matriz para ver la relación y manipulación exacta.';
  private isOpen = false;

  constructor(private readonly onClose: () => void) {
    this.element = document.createElement('div');
    this.element.className = 'um-codex-backdrop um-hidden';
    this.element.setAttribute('data-testid', 'codex-modal');
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-modal', 'true');
    this.element.setAttribute('aria-label', 'Códice de UMBRAL NEXUS');

    const win = document.createElement('div');
    win.className = 'um-codex-window';

    const header = document.createElement('div');
    header.className = 'um-codex-header';
    header.innerHTML = `
      <div>
        <h2>Códice de la Fractura</h2>
        <p>Guión, facciones, 5 biomas, 14 criaturas, IA/manipulación y tratado de animación 3D</p>
      </div>
    `;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'um-btn';
    closeBtn.setAttribute('data-testid', 'btn-close-codex');
    closeBtn.textContent = 'Cerrar';
    closeBtn.addEventListener('click', () => this.onClose());
    header.appendChild(closeBtn);

    this.tabsBar = document.createElement('div');
    this.tabsBar.className = 'um-codex-tabs';
    this.tabsBar.setAttribute('role', 'tablist');

    for (const tab of CODEX_DATA.tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'um-codex-tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-tab', tab.id);
      btn.setAttribute('data-testid', `codex-tab-${tab.id}`);
      btn.style.setProperty('--tab-accent', tab.acento);
      btn.textContent = TAB_LABELS[tab.id] ?? tab.titulo;
      btn.title = tab.subtitulo;
      btn.addEventListener('click', () => this.selectTab(tab.id));
      this.tabButtons.set(tab.id, btn);
      this.tabsBar.appendChild(btn);
    }

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'um-codex-body';

    win.append(header, this.tabsBar, this.bodyEl);
    this.element.appendChild(win);

    this.element.addEventListener('click', (e) => {
      if (e.target === this.element) this.onClose();
    });

    this.renderTab();
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.element.classList.toggle('um-hidden', !open);
    if (open) {
      this.renderTab();
    }
  }

  selectTab(tabId: CodexTabId): void {
    this.activeTab = tabId;
    this.renderTab();
  }

  private renderTab(): void {
    for (const [id, btn] of this.tabButtons.entries()) {
      const active = id === this.activeTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    }

    switch (this.activeTab) {
      case 'historia':
        this.bodyEl.innerHTML = this.renderHistoria();
        break;
      case 'personajes':
        this.bodyEl.innerHTML = this.renderPersonajes();
        this.bindMatrixInteractions();
        break;
      case 'biomas':
        this.bodyEl.innerHTML = this.renderBiomas();
        break;
      case 'bestiario':
        this.bodyEl.innerHTML = this.renderBestiario();
        this.bindBestiarioFilters();
        break;
      case 'sistemas':
        this.bodyEl.innerHTML = this.renderSistemas();
        break;
      case 'animacion3d':
        this.bodyEl.innerHTML = this.renderAnimacion3D();
        break;
    }
    this.bodyEl.scrollTop = 0;
  }

  private renderHistoria(): string {
    const h = CODEX_DATA.historia;
    return `
      <div class="um-codex-section">
        <h3>Cosmología y Premisa</h3>
        <div class="um-codex-card">
          <p>${esc(h.premisa)}</p>
          <div class="um-quote">${esc(h.preguntaTematica)}</div>
          <div style="margin-top:8px">${h.tono.map((t) => `<span class="um-codex-tag gold">${esc(t)}</span>`).join('')}</div>
        </div>
      </div>

      <div class="um-codex-section">
        <h3>Equivalencias Mítico ↔ Xenón</h3>
        <table class="um-codex-table">
          <thead><tr><th>Concepto Mítico</th><th>Equivalente Xenón</th><th>Manifestación Física</th></tr></thead>
          <tbody>
            ${h.equivalencias
              .map(
                (eq) => `<tr>
                  <td><strong>${esc(eq.conceptoMitico)}</strong></td>
                  <td>${esc(eq.equivalenteXenon)}</td>
                  <td>${esc(eq.manifestacion)}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="um-codex-section">
        <h3>Las 4 Eras de la Fractura</h3>
        <div class="um-codex-grid">
          ${h.eras
            .map(
              (era) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">${esc(era.periodo)}</span>
                <h4>${esc(era.titulo)}</h4>
                <ul>${era.hitos.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
              </div>`,
            )
            .join('')}
        </div>
      </div>

      <div class="um-codex-section">
        <h3>Prólogo y Actos I–III</h3>
        <div class="um-codex-grid">
          ${h.actos
            .map(
              (a) => `<div class="um-codex-card">
                <h4>${esc(a.titulo)}</h4>
                <p><strong>Objetivo:</strong> ${esc(a.objetivo)}</p>
                <p>${esc(a.resumen)}</p>
                <ul>${a.escenasClave.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
                <div class="um-quote">${quote(a.cita.texto)} — ${esc(a.cita.autor)}</div>
              </div>`,
            )
            .join('')}
        </div>
      </div>

      <div class="um-codex-section">
        <h3>Finales Ramificados</h3>
        <div class="um-codex-grid">
          ${h.finales
            .map(
              (f) => `<div class="um-codex-card" style="border-color:${esc(f.color)}55">
                <h4 style="color:${esc(f.color)}">${esc(f.nombre)}</h4>
                <p><strong>Enfoque:</strong> ${esc(f.enfoque)}</p>
                <p><strong>Requisitos:</strong> ${esc(f.requisitos)}</p>
                <p>${esc(f.resolucion)}</p>
                <div class="um-quote">${esc(f.epilogo)}</div>
              </div>`,
            )
            .join('')}
        </div>
        <div class="um-codex-card" style="margin-top:10px;border-color:#f8717155">
          <h4 style="color:#f87171">Derrota — Eco Silenciado</h4>
          <p>${esc(h.derrota)}</p>
        </div>
      </div>

      <div class="um-codex-section">
        <h3>5 Misiones Principales y 6 Secundarias</h3>
        <div class="um-codex-grid">
          ${h.misionesPrincipales
            .map(
              (m) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">Principal · ${esc(m.bioma)}</span>
                <h4>${esc(m.nombre)}</h4>
                <p><strong>Reliquia:</strong> ${esc(m.reliquia)}</p>
                <p>${esc(m.dilema)}</p>
              </div>`,
            )
            .join('')}
          ${h.misionesSecundarias
            .map(
              (m) => `<div class="um-codex-card">
                <span class="um-codex-tag">Secundaria · ${esc(m.biomas)}</span>
                <h4>${esc(m.nombre)}</h4>
                <p>${esc(m.resumen)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>
    `;
  }

  private renderPersonajes(): string {
    const p = CODEX_DATA.personajes;
    const fIds = p.facciones.map((f) => f.id);
    return `
      <div class="um-codex-section">
        <h3>Elenco Principal (9 Personajes)</h3>
        <p style="font-size:0.8rem;color:#9eb2cc;margin:0 0 10px">${esc(p.filosofia)}</p>
        <div class="um-codex-grid">
          ${p.personajes
            .map(
              (ch) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">${esc(FACTION_SHORT[ch.faccion])}</span>
                <span class="um-codex-tag">${esc(ch.biomaBase)}</span>
                <h4>${esc(ch.nombre)}</h4>
                <p><em>${esc(ch.epitetos)}</em> · ${esc(ch.rol)}</p>
                <p><strong>Psicología:</strong> ${esc(ch.psicologia)}</p>
                <p><strong>Estado IA:</strong> ${esc(ch.estadoIA)}</p>
                <p><strong>Trigger:</strong> ${esc(ch.triggerCambio)}</p>
                ${ch.cita ? `<div class="um-quote">${quote(ch.cita)}</div>` : ''}
              </div>`,
            )
            .join('')}
        </div>
      </div>

      <div class="um-codex-section">
        <h3>Las 5 Facciones</h3>
        <div class="um-codex-grid">
          ${p.facciones
            .map(
              (f) => `<div class="um-codex-card" style="border-color:${esc(f.color)}55">
                <h4 style="color:${esc(f.color)}">${esc(f.nombre)}</h4>
                <p><strong>Territorio:</strong> ${esc(f.territorio)}</p>
                <p><strong>Ideología:</strong> ${esc(f.ideologia)}</p>
                <p><strong>Recurso clave:</strong> ${esc(f.recursoClave)}</p>
                <p><strong>Estilo IA:</strong> ${esc(f.estiloIA)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>

      <div class="um-codex-section">
        <h3>Matriz Interactiva 5×5 de Relaciones y Manipulación</h3>
        <div style="margin-bottom:8px">
          ${Object.entries(p.leyendaMatriz)
            .map(([k, v]) => `<span class="um-codex-tag um-rel-${esc(k)}">${esc(k)}: ${esc(v)}</span>`)
            .join('')}
        </div>
        <table class="um-codex-table">
          <thead>
            <tr>
              <th>Origen \\ Destino</th>
              ${fIds.map((fid) => `<th>${esc(FACTION_SHORT[fid])}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${p.matrizRelaciones
              .map(
                (row) => `<tr>
                  <td><strong>${esc(FACTION_SHORT[row.origen])}</strong></td>
                  ${fIds
                    .map((dst) => {
                      const cell = row.relaciones[dst];
                      const note = `${FACTION_SHORT[row.origen]} → ${FACTION_SHORT[dst]} (${cell.codigo}): ${cell.nota}`;
                      return `<td class="um-matrix-cell um-rel-${esc(cell.codigo === '—' ? 'N' : cell.codigo)}" data-matrix-note="${esc(note)}">${esc(cell.codigo)}</td>`;
                    })
                    .join('')}
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>
        <div id="um-matrix-detail" class="um-matrix-detail">${esc(this.selectedMatrixNote)}</div>
      </div>
    `;
  }

  private bindMatrixInteractions(): void {
    const detail = this.bodyEl.querySelector('#um-matrix-detail');
    const cells = this.bodyEl.querySelectorAll<HTMLElement>('[data-matrix-note]');
    cells.forEach((cell) => {
      const show = () => {
        const note = cell.dataset.matrixNote ?? '';
        this.selectedMatrixNote = note;
        if (detail) detail.textContent = note;
      };
      cell.addEventListener('click', show);
      cell.addEventListener('mouseenter', show);
    });
  }

  private renderBiomas(): string {
    const b = CODEX_DATA.biomas;
    return `
      <div class="um-codex-section">
        <h3>Topología de la Cuenca del Umbral</h3>
        <div class="um-codex-card"><p>${esc(b.topologia)}</p></div>
      </div>
      <div class="um-codex-section">
        <h3>Los 5 Biomas Interconectados</h3>
        <div class="um-codex-grid">
          ${b.biomas
            .map(
              (bio) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">${esc(bio.cuadrante)}</span>
                <span class="um-codex-tag">${esc(bio.coordenadasRef)}</span>
                <h4>${esc(bio.nombre)}</h4>
                <p>${esc(bio.lore)}</p>
                <p><strong>Clima:</strong> ${esc(bio.clima)}</p>
                <p><strong>Recursos:</strong> ${esc(bio.recursos.join(', '))}</p>
                <p><strong>Física Jolt:</strong> ${esc(bio.fisicaJolt.join(' · '))}</p>
                <p><strong>Landmarks:</strong> ${esc(bio.landmarks.join(', '))}</p>
                <div class="um-quote">Secreto: ${esc(bio.secreto)}</div>
              </div>`,
            )
            .join('')}
        </div>
      </div>
      <div class="um-codex-section">
        <h3>Ciclo Día/Noche</h3>
        <table class="um-codex-table">
          <thead><tr><th>Fase</th><th>Iluminación</th><th>Efecto en Mundo e IA</th></tr></thead>
          <tbody>
            ${b.cicloDiaNoche
              .map(
                (f) => `<tr><td><strong>${esc(f.fase)}</strong></td><td>${esc(f.iluminacion)}</td><td>${esc(f.efecto)}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div class="um-codex-section">
        <h3>Conexiones Ecológicas y Físicas</h3>
        <div class="um-codex-grid">
          ${b.conexiones
            .map(
              (c) => `<div class="um-codex-card">
                <h4>${esc(c.flujo)}</h4>
                <span class="um-codex-tag">${esc(c.origen)} → ${esc(c.destino)}</span>
                <p>${esc(c.mecanismo)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>
    `;
  }

  private renderBestiario(): string {
    const filters: Array<{ id: LinajeBestiario | 'todos'; label: string }> = [
      { id: 'todos', label: 'Todos (14)' },
      { id: 'duendes', label: 'Duendes' },
      { id: 'bestias', label: 'Bestias' },
      { id: 'mitos', label: 'Mitos' },
      { id: 'xenon', label: 'Xenón' },
      { id: 'hibridos', label: 'Híbridos' },
    ];
    const items =
      this.beastFilter === 'todos'
        ? CODEX_DATA.bestiario
        : CODEX_DATA.bestiario.filter((c) => c.linaje === this.beastFilter);

    return `
      <div class="um-codex-section">
        <h3>Bestiario Mágico y Alienígena</h3>
        <div class="um-filter-row">
          ${filters
            .map(
              (f) => `<button type="button" class="um-btn um-btn-compact ${this.beastFilter === f.id ? 'um-btn-gold' : ''}" data-beast-filter="${esc(f.id)}">${esc(f.label)}</button>`,
            )
            .join('')}
        </div>
        <div class="um-codex-grid">
          ${items
            .map(
              (c) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">${esc(c.linajeEtiqueta)}</span>
                <span class="um-codex-tag">${esc(c.bioma)}</span>
                <h4>${esc(c.nombre)}</h4>
                <p>${esc(c.descripcion)}</p>
                <p><strong>Rol IA:</strong> ${esc(c.rolIA)}</p>
                <p><strong>Física Jolt:</strong> ${esc(c.fisicaJolt)}</p>
                <p><strong>Animación 3D:</strong> ${esc(c.animacion3D)}</p>
                <p><strong>Debilidad:</strong> ${esc(c.debilidad)} · <strong>Botín:</strong> ${esc(c.botin)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>
    `;
  }

  private bindBestiarioFilters(): void {
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-beast-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.beastFilter = (btn.dataset.beastFilter as LinajeBestiario | 'todos') ?? 'todos';
        this.bodyEl.innerHTML = this.renderBestiario();
        this.bindBestiarioFilters();
      });
    });
  }

  private renderSistemas(): string {
    const s = CODEX_DATA.sistemas;
    return `
      <div class="um-codex-section">
        <h3>Recursos de Supervivencia</h3>
        <table class="um-codex-table">
          <thead><tr><th>Recurso</th><th>Rango</th><th>Regeneración</th><th>Consumo</th><th>Crítico</th></tr></thead>
          <tbody>
            ${s.recursos
              .map(
                (r) => `<tr><td><strong>${esc(r.nombre)}</strong></td><td>${esc(r.rango)}</td><td>${esc(r.regeneracion)}</td><td>${esc(r.consumo)}</td><td>${esc(r.critico)}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div class="um-codex-section">
        <h3>Bandas de Corrupción Mental</h3>
        <div class="um-codex-grid">
          ${s.bandasCorrupcion
            .map(
              (b) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">${esc(b.rango)}</span>
                <h4>${esc(b.nombre)}</h4>
                <p><strong>Ventaja:</strong> ${esc(b.beneficio)}</p>
                <p><strong>Riesgo:</strong> ${esc(b.riesgo)}</p>
                <p><strong>IA:</strong> ${esc(b.reaccionIA)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>
      <div class="um-codex-section">
        <h3>Arsenal (3 Armas) y 4 Poderes Físicos</h3>
        <div class="um-codex-grid">
          ${s.armas
            .map(
              (a) => `<div class="um-codex-card">
                <span class="um-codex-tag">${esc(a.categoria)}</span>
                <h4>${esc(a.nombre)}</h4>
                <p><strong>Frames:</strong> ${esc(a.frameData)}</p>
                <p><strong>Jolt:</strong> ${esc(a.fisicaJolt)}</p>
                <p>${esc(a.mecanicaUnica)}</p>
              </div>`,
            )
            .join('')}
          ${s.poderes
            .map(
              (po) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">[${esc(po.tecla)}] ${esc(po.costoEnergia)}</span>
                <h4>${esc(po.nombre)}</h4>
                <p><strong>Jolt:</strong> ${esc(po.fisicaJolt)} · CD: ${esc(po.enfriamiento)}</p>
                <p>${esc(po.efecto)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>
      <div class="um-codex-section">
        <h3>Combos y Recetas</h3>
        <div class="um-codex-grid">
          ${s.combos
            .map(
              (c) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">${esc(c.secuencia)}</span>
                <h4>${esc(c.nombre)}</h4>
                <p>${esc(c.efecto)}</p>
              </div>`,
            )
            .join('')}
          ${s.recetas
            .map(
              (r) => `<div class="um-codex-card">
                <span class="um-codex-tag">${esc(r.categoria)}</span>
                <h4>${esc(r.nombre)}</h4>
                <p><strong>Ingredientes:</strong> ${esc(r.ingredientes)}</p>
                <p>${esc(r.resultado)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>
      <div class="um-codex-section">
        <h3>IA Táctica y Manipulación Bidireccional</h3>
        <div class="um-codex-grid">
          <div class="um-codex-card">
            <h4>Percepción y HFSM</h4>
            <p>${esc(s.iaTactica.arquitectura)}</p>
            <ul>${s.iaTactica.percepcion.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
          </div>
          <div class="um-codex-card">
            <h4>Ejes de Manipulación</h4>
            <ul>${s.manipulacion.variables.map((v) => `<li><strong>${esc(v.nombre)}</strong> (${esc(v.rango)}): ${esc(v.efecto)}</li>`).join('')}</ul>
          </div>
          <div class="um-codex-card">
            <h4>IA contra Jugador</h4>
            <ul>${s.manipulacion.iaContraJugador.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
          </div>
          <div class="um-codex-card">
            <h4>Jugador contra IA</h4>
            <ul>${s.manipulacion.jugadorContraIA.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
          </div>
        </div>
      </div>
    `;
  }

  private renderAnimacion3D(): string {
    const a = CODEX_DATA.animacion3d;
    return `
      <div class="um-codex-section">
        <h3>Tríada de Oro de Animación 3D en Tiempo Real</h3>
        <div class="um-codex-card">
          <ul>${a.triada.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        </div>
      </div>
      <div class="um-codex-section">
        <h3>Tratado Práctico (7 Pilares)</h3>
        <div class="um-codex-grid">
          ${a.secciones
            .map(
              (sec) => `<div class="um-codex-card">
                <h4>${esc(sec.titulo)}</h4>
                <p>${esc(sec.resumen)}</p>
                <ul>${sec.puntos.map((pt) => `<li>${esc(pt)}</li>`).join('')}</ul>
                <div class="um-quote">En UMBRAL NEXUS: ${esc(sec.aplicacionUmbral)}</div>
              </div>`,
            )
            .join('')}
        </div>
      </div>
      <div class="um-codex-section">
        <h3>Comparativa Skinning: LBS vs DQS</h3>
        <table class="um-codex-table">
          <thead><tr><th>Criterio</th><th>LBS</th><th>DQS</th></tr></thead>
          <tbody>
            ${a.comparativaSkinning
              .map(
                (r) => `<tr><td><strong>${esc(r.criterio)}</strong></td><td>${esc(r.lbs)}</td><td>${esc(r.dqs)}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div class="um-codex-section">
        <h3>4 Bandas Animation LOD</h3>
        <table class="um-codex-table">
          <thead><tr><th>Banda</th><th>Distancia</th><th>Frecuencia</th><th>Secundaria</th></tr></thead>
          <tbody>
            ${a.lods
              .map(
                (l) => `<tr><td><strong>${esc(l.banda)}</strong></td><td>${esc(l.distancia)}</td><td>${esc(l.frecuencia)}</td><td>${esc(l.secundaria)}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div class="um-codex-section">
        <h3>Trampas Verificadas de jolt-physics@1.1.2</h3>
        <div class="um-codex-card">
          <ul>${a.trampasJolt.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        </div>
      </div>
      <div class="um-codex-section">
        <h3>Hoja de Ruta Blender → Web</h3>
        <div class="um-codex-grid">
          ${a.hojaDeRuta
            .map(
              (f) => `<div class="um-codex-card">
                <span class="um-codex-tag gold">${esc(f.fase)}</span>
                <h4>${esc(f.objetivo)}</h4>
                <ul>${f.pasos.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
              </div>`,
            )
            .join('')}
        </div>
      </div>
      <div class="um-codex-section">
        <h3>Referencias Documentales del Repositorio</h3>
        <div class="um-codex-grid">
          ${DOC_REFERENCES.map(
            (ref) => `<div class="um-codex-card">
              <span class="um-codex-tag">${esc(ref.path)}</span>
              <h4>${esc(ref.titulo)}</h4>
              <p>${esc(ref.resumen)}</p>
            </div>`,
          ).join('')}
        </div>
      </div>
    `;
  }
}
