/**
 * Panel acoplable del Laboratorio de Animación 3D en vivo (`[L]`).
 * Permanece abierto mientras el jugador se mueve para comparar técnicas reales en tiempo real.
 */
import type { LabFlagsState, QualityTier, UISnapshot } from './types';

export interface AnimLabCallbacks {
  onSetLabFlag: (flag: keyof LabFlagsState, value: boolean | QualityTier) => void;
  onSetTimeOfDay: (hours: number) => void;
  onClose: () => void;
}

export class AnimLabPanel {
  public readonly element: HTMLElement;
  private isOpen = false;
  private readonly checkboxes = new Map<keyof Omit<LabFlagsState, 'quality'>, HTMLInputElement>();
  private readonly qualityButtons = new Map<QualityTier, HTMLButtonElement>();
  private readonly timeSlider: HTMLInputElement;
  private readonly timeValueEl: HTMLElement;
  private readonly telemFps: HTMLElement;
  private readonly telemCalls: HTMLElement;
  private readonly telemTris: HTMLElement;
  private readonly telemBodies: HTMLElement;
  private readonly telemMem: HTMLElement;
  private readonly telemGround: HTMLElement;

  constructor(callbacks: AnimLabCallbacks) {
    this.element = document.createElement('aside');
    this.element.className = 'um-panel um-lab-panel um-hidden';
    this.element.setAttribute('data-testid', 'anim-lab-panel');
    this.element.setAttribute('aria-label', 'Laboratorio de Animación 3D');

    const head = document.createElement('div');
    head.className = 'um-panel-head';
    head.innerHTML = `<span class="um-panel-title">Lab Animación 3D</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'um-btn um-btn-compact';
    closeBtn.type = 'button';
    closeBtn.textContent = 'Cerrar';
    closeBtn.addEventListener('click', () => callbacks.onClose());
    head.appendChild(closeBtn);
    this.element.appendChild(head);

    const toggleList = document.createElement('div');
    toggleList.className = 'um-toggle-list';

    const toggleDefs: Array<{ key: keyof Omit<LabFlagsState, 'quality'>; label: string }> = [
      { key: 'footIK', label: 'Foot IK (Two-Bone Raycast Jolt)' },
      { key: 'hitstop', label: 'Hitstop (Congelación impacto)' },
      { key: 'debugPhysics', label: 'Debug Física (Wireframes Jolt)' },
      { key: 'animLOD', label: 'Animation LOD (4 bandas)' },
      { key: 'ufoPID', label: 'PID Hover OVNI (vs bobbing)' },
    ];

    for (const def of toggleDefs) {
      const row = document.createElement('label');
      row.className = 'um-toggle-row';
      const span = document.createElement('span');
      span.textContent = def.label;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('data-testid', `lab-toggle-${def.key}`);
      input.addEventListener('change', () => {
        callbacks.onSetLabFlag(def.key, input.checked);
      });
      this.checkboxes.set(def.key, input);
      row.append(span, input);
      toggleList.appendChild(row);
    }
    this.element.appendChild(toggleList);

    // Selector de calidad gráfica
    const qualityWrap = document.createElement('div');
    qualityWrap.className = 'um-lab-control';
    qualityWrap.innerHTML = `<label><span>Calidad Gráfica</span></label>`;
    const qGroup = document.createElement('div');
    qGroup.className = 'um-quality-group';
    const tiers: Array<{ id: QualityTier; label: string }> = [
      { id: 'low', label: 'Baja' },
      { id: 'medium', label: 'Media' },
      { id: 'high', label: 'Alta' },
    ];
    for (const t of tiers) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'um-quality-btn';
      btn.textContent = t.label;
      btn.setAttribute('data-testid', `lab-quality-${t.id}`);
      btn.addEventListener('click', () => callbacks.onSetLabFlag('quality', t.id));
      this.qualityButtons.set(t.id, btn);
      qGroup.appendChild(btn);
    }
    qualityWrap.appendChild(qGroup);
    this.element.appendChild(qualityWrap);

    // Slider de hora del día (0–24 h)
    const timeWrap = document.createElement('div');
    timeWrap.className = 'um-lab-control';
    const timeLabel = document.createElement('label');
    timeLabel.innerHTML = `<span>Hora del Día</span>`;
    this.timeValueEl = document.createElement('strong');
    this.timeValueEl.style.color = '#f4c95d';
    this.timeValueEl.textContent = '10:30';
    timeLabel.appendChild(this.timeValueEl);

    this.timeSlider = document.createElement('input');
    this.timeSlider.type = 'range';
    this.timeSlider.className = 'um-lab-slider';
    this.timeSlider.min = '0';
    this.timeSlider.max = '24';
    this.timeSlider.step = '0.25';
    this.timeSlider.value = '10.5';
    this.timeSlider.setAttribute('data-testid', 'lab-time-slider');
    this.timeSlider.setAttribute('aria-label', 'Hora del día');
    this.timeSlider.addEventListener('input', () => {
      const v = parseFloat(this.timeSlider.value);
      callbacks.onSetTimeOfDay(v);
      this.timeValueEl.textContent = formatClock(v);
    });
    timeWrap.append(timeLabel, this.timeSlider);
    this.element.appendChild(timeWrap);

    // Telemetría en vivo
    const grid = document.createElement('div');
    grid.className = 'um-telemetry-grid';
    const makeCell = (label: string): { cell: HTMLElement; val: HTMLElement } => {
      const cell = document.createElement('div');
      cell.className = 'um-telem-cell';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('strong');
      val.textContent = '0';
      cell.append(lbl, val);
      return { cell, val };
    };

    const cFps = makeCell('FPS');
    const cCalls = makeCell('Draw Calls');
    const cTris = makeCell('Triángulos');
    const cBodies = makeCell('Cuerpos Jolt');
    const cMem = makeCell('Mem. Jolt Libre');
    const cGround = makeCell('Estado Suelo');

    this.telemFps = cFps.val;
    this.telemCalls = cCalls.val;
    this.telemTris = cTris.val;
    this.telemBodies = cBodies.val;
    this.telemMem = cMem.val;
    this.telemGround = cGround.val;

    grid.append(cFps.cell, cCalls.cell, cTris.cell, cBodies.cell, cMem.cell, cGround.cell);
    this.element.appendChild(grid);
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.element.classList.toggle('um-hidden', !open);
  }

  toggle(): boolean {
    this.setOpen(!this.isOpen);
    return this.isOpen;
  }

  sync(snapshot: UISnapshot): void {
    const flags = snapshot.labFlags;
    for (const [k, input] of this.checkboxes.entries()) {
      input.checked = Boolean(flags[k]);
    }
    for (const [tier, btn] of this.qualityButtons.entries()) {
      btn.classList.toggle('active', flags.quality === tier);
    }

    if (document.activeElement !== this.timeSlider) {
      this.timeSlider.value = String(snapshot.timeOfDay);
    }
    this.timeValueEl.textContent = formatClock(snapshot.timeOfDay);

    if (!this.isOpen) return;

    this.telemFps.textContent = String(Math.round(snapshot.fps));
    this.telemCalls.textContent = String(snapshot.drawCalls);
    this.telemTris.textContent = snapshot.triangles.toLocaleString('es-ES');
    this.telemBodies.textContent = String(snapshot.bodyCount);
    this.telemMem.textContent = `${(snapshot.joltFreeMem / (1024 * 1024)).toFixed(1)} MB`;
    this.telemGround.textContent = snapshot.groundStateLabel;
  }
}

function formatClock(hours: number): string {
  const norm = ((hours % 24) + 24) % 24;
  const hh = Math.floor(norm).toString().padStart(2, '0');
  const mm = Math.floor((norm % 1) * 60).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}
