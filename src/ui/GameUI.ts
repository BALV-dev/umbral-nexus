/**
 * Orquestador principal de la interfaz de usuario española para UMBRAL NEXUS:
 * - Pantalla de inicio (`start-screen`)
 * - HUD en vivo (`hud`) + Minimapa Canvas 2D + Alertas de Manipulación e IA + Hotbar Armas/Poderes
 * - Códice interactivo (`codex-modal`, 6 pestañas)
 * - Laboratorio de Animación 3D en vivo (`anim-lab-panel`)
 * - Modal de Diálogo de Manipulación (`dialogue-modal`) y Cajón de Crafteo (`crafting-drawer`)
 * - Menú de Pausa (`pause-screen`), Game Over (`gameover-screen`) y Victoria con final ramificado (`victory-screen`).
 */
import { CONTROL_GUIDE } from '../content';
import { AnimLabPanel } from './AnimLabPanel';
import { CodexModal } from './CodexModal';
import { CraftingDrawer, DialogueModal } from './DialogueAndCraft';
import { Minimap } from './Minimap';
import type { UICallbacks, UISnapshot } from './types';

function formatClock(hours: number): string {
  const norm = ((hours % 24) + 24) % 24;
  const hh = Math.floor(norm).toString().padStart(2, '0');
  const mm = Math.floor((norm % 1) * 60).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

export class GameUI {
  public readonly codexModal: CodexModal;
  public readonly animLabPanel: AnimLabPanel;
  public readonly dialogueModal: DialogueModal;
  public readonly craftingDrawer: CraftingDrawer;
  private readonly minimap: Minimap;

  private readonly startScreen: HTMLElement;
  private readonly btnContinue: HTMLButtonElement;
  private readonly hudEl: HTMLElement;
  private readonly pauseScreen: HTMLElement;
  private readonly btnLoadPause: HTMLButtonElement;
  private readonly gameOverScreen: HTMLElement;
  private readonly victoryScreen: HTMLElement;

  // Referencias HUD para actualización sin thrashing de DOM
  private readonly biomeEl: HTMLElement;
  private readonly clockEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly relicsEl: HTMLElement;
  private readonly barFills = new Map<string, HTMLElement>();
  private readonly barVals = new Map<string, HTMLElement>();
  private readonly corruptionRow: HTMLElement;
  private readonly manipPill: HTMLElement;
  private readonly trustVal: HTMLElement;
  private readonly deceptionVal: HTMLElement;
  private readonly illusionBadge: HTMLElement;
  private readonly alertFeed: HTMLElement;
  private readonly contextPromptEl: HTMLButtonElement;
  private readonly weaponSlots = new Map<string, HTMLButtonElement>();
  private readonly powerSlots = new Map<string, HTMLButtonElement>();

  // Victory / Game Over refs
  private readonly goStatsEl: HTMLElement;
  private readonly vicEndingTitle: HTMLElement;
  private readonly vicEndingSummary: HTMLElement;
  private readonly vicStatsEl: HTMLElement;

  private lastAlertSig = '';
  private lastPromptSig = '';
  private readonly root: HTMLElement;

  constructor(parent: HTMLElement, private readonly callbacks: UICallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'um-ui-root';
    parent.appendChild(this.root);

    this.minimap = new Minimap();

    // 1. Pantalla de Inicio
    this.startScreen = document.createElement('section');
    this.startScreen.className = 'um-overlay um-start-screen';
    this.startScreen.setAttribute('data-testid', 'start-screen');
    this.startScreen.innerHTML = `
      <div class="um-start-card">
        <div class="um-kicker">Mundo Abierto 3D · Jolt Physics WASM</div>
        <h1 class="um-hero-title">UMBRAL NEXUS</h1>
        <div class="um-hero-subtitle">Crónicas de la Fractura</div>
        <p class="um-hero-desc">
          Sobrevive en cinco biomas donde la fantasía ancestral, los clanes duendes, el dragón estelar Valdrik
          y los OVNIs Xenón comparten las mismas leyes de gravedad, telequinesis y engaño táctico.
        </p>
        <div class="um-start-actions">
          <button type="button" class="um-btn um-btn-primary" data-testid="btn-start">Jugar</button>
          <button type="button" class="um-btn um-btn-gold" data-testid="btn-continue" disabled>Continuar</button>
          <button type="button" class="um-btn" data-testid="btn-open-codex-start">Códice</button>
          <button type="button" class="um-btn" data-testid="btn-open-lab-start">Lab 3D</button>
        </div>
        <div class="um-start-meta">
          <span><i class="um-dot"></i>5 Biomas · 5 Reliquias</span>
          <span><i class="um-dot" style="background:#f4c95d"></i>IA con Manipulación y Engaño</span>
          <span><i class="um-dot" style="background:#34d399"></i>Foot IK · Verlet · PID OVNI · LOD</span>
        </div>
      </div>
    `;
    this.btnContinue = this.startScreen.querySelector('[data-testid="btn-continue"]')!;
    this.startScreen.querySelector('[data-testid="btn-start"]')!.addEventListener('click', () => {
      callbacks.onStartGame();
    });
    this.btnContinue.addEventListener('click', () => callbacks.onContinueGame());
    this.startScreen.querySelector('[data-testid="btn-open-codex-start"]')!.addEventListener('click', () => {
      this.openCodex();
    });
    this.startScreen.querySelector('[data-testid="btn-open-lab-start"]')!.addEventListener('click', () => {
      this.toggleLab();
    });

    // 2. HUD en Juego
    this.hudEl = document.createElement('div');
    this.hudEl.id = 'um-hud';
    this.hudEl.className = 'um-hidden';
    this.hudEl.setAttribute('data-testid', 'hud');

    // Crosshair discreto
    const crosshair = document.createElement('div');
    crosshair.className = 'um-crosshair';

    // Top-Left: Survival + Biome + Score/Relics
    const tl = document.createElement('div');
    tl.className = 'um-panel um-hud-tl';
    tl.innerHTML = `
      <div class="um-hud-biome-row">
        <span class="um-biome-badge" data-hud="biome">Bosque Feérico</span>
        <span class="um-clock-badge" data-hud="clock">10:30</span>
      </div>
      <div class="um-bar-group">
        ${makeBarHtml('hp', 'Vida', 'um-bar-hp')}
        ${makeBarHtml('stamina', 'Aguante', 'um-bar-stamina')}
        ${makeBarHtml('energy', 'Energía', 'um-bar-energy')}
        ${makeBarHtml('supplies', 'Provisiones', 'um-bar-supplies')}
        ${makeBarHtml('corruption', 'Corrupción', 'um-bar-corruption')}
      </div>
      <div class="um-hud-stats-row">
        <div class="um-stat-pill"><span>Puntuación</span><strong data-hud="score">0</strong></div>
        <div class="um-stat-pill" style="text-align:right"><span>Reliquias</span><strong data-hud="relics">0 / 5</strong></div>
      </div>
    `;
    this.biomeEl = tl.querySelector('[data-hud="biome"]')!;
    this.clockEl = tl.querySelector('[data-hud="clock"]')!;
    this.scoreEl = tl.querySelector('[data-hud="score"]')!;
    this.relicsEl = tl.querySelector('[data-hud="relics"]')!;
    this.corruptionRow = tl.querySelector('.um-bar-corruption')!;
    for (const k of ['hp', 'stamina', 'energy', 'supplies', 'corruption']) {
      this.barFills.set(k, tl.querySelector(`[data-fill="${k}"]`)!);
      this.barVals.set(k, tl.querySelector(`[data-val="${k}"]`)!);
    }

    // Top-Right: Minimap + Quick Action Buttons
    const tr = document.createElement('div');
    tr.className = 'um-hud-tr';
    const mapWrap = document.createElement('div');
    mapWrap.className = 'um-panel um-minimap-wrap';
    mapWrap.appendChild(this.minimap.canvas);
    const legend = document.createElement('div');
    legend.className = 'um-minimap-legend';
    legend.innerHTML = `<span style="color:#f4c95d">◆ Reliq.</span><span style="color:#a3e635">● Duen.</span><span style="color:#38e8ff">○ OVNI</span>`;
    mapWrap.appendChild(legend);

    const quickBtns = document.createElement('div');
    quickBtns.className = 'um-quick-btns';
    const makeQuick = (label: string, testId: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'um-btn um-btn-compact';
      b.setAttribute('data-testid', testId);
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    };
    quickBtns.append(
      makeQuick('Códice [C]', 'btn-hud-codex', () => this.openCodex()),
      makeQuick('Lab 3D [L]', 'btn-hud-lab', () => this.toggleLab()),
      makeQuick('Crafteo [K]', 'btn-hud-craft', () => this.toggleCraft()),
      makeQuick('Pausa [Esc]', 'btn-hud-pause', () => callbacks.onPauseGame()),
    );
    tr.append(mapWrap, quickBtns);

    // Left-mid: Manipulation status + Alert feed
    const midLeft = document.createElement('div');
    midLeft.className = 'um-hud-mid-left';
    this.manipPill = document.createElement('div');
    this.manipPill.className = 'um-panel um-manip-pill';
    this.manipPill.innerHTML = `
      <span>Confianza: <strong data-m="trust" style="color:#34d399">50</strong></span>
      <span>Engaños: <strong data-m="deceptions" style="color:#fb923c">0</strong></span>
      <span data-m="illusion" style="color:#38e8ff;display:none;font-weight:700">ILUSIÓN</span>
    `;
    this.trustVal = this.manipPill.querySelector('[data-m="trust"]')!;
    this.deceptionVal = this.manipPill.querySelector('[data-m="deceptions"]')!;
    this.illusionBadge = this.manipPill.querySelector('[data-m="illusion"]')!;

    this.alertFeed = document.createElement('div');
    this.alertFeed.className = 'um-alert-feed';
    this.alertFeed.setAttribute('aria-live', 'polite');
    midLeft.append(this.manipPill, this.alertFeed);

    // Contextual prompt
    this.contextPromptEl = document.createElement('button');
    this.contextPromptEl.type = 'button';
    this.contextPromptEl.className = 'um-context-prompt um-hidden';
    this.contextPromptEl.setAttribute('data-testid', 'context-prompt');
    this.contextPromptEl.addEventListener('click', () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG', bubbles: true }));
    });

    // Bottom-center: Hotbar Weapons (1-3) + Powers (Q/E/R/F)
    const bottom = document.createElement('div');
    bottom.className = 'um-hud-bottom';
    const hotbar = document.createElement('div');
    hotbar.className = 'um-panel um-hotbar-row';

    const weaponDefs = [
      { id: 'espada_runica', key: '1', name: 'Espada', ariaLabel: 'Espada Rúnica' },
      { id: 'baculo_astral', key: '2', name: 'Báculo', ariaLabel: 'Báculo Astral' },
      { id: 'blaster_xenon', key: '3', name: 'Blaster', ariaLabel: 'Blaster Xenón' },
    ] as const;

    for (const w of weaponDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'um-slot weapon';
      btn.setAttribute('data-testid', `slot-weapon-${w.id}`);
      btn.setAttribute('aria-label', w.ariaLabel);
      btn.innerHTML = `
        <span class="um-slot-key">${w.key}</span>
        <span class="um-slot-name">${w.name}</span>
        <span class="um-slot-sub" data-w-tier>Nv.1</span>
        ${w.id === 'blaster_xenon' ? '<div class="um-slot-meter"><div class="um-slot-meter-fill" data-w-heat style="width:0%"></div></div>' : ''}
      `;
      btn.addEventListener('click', () => callbacks.onSelectWeapon(w.id));
      this.weaponSlots.set(w.id, btn);
      hotbar.appendChild(btn);
    }

    const divider = document.createElement('div');
    divider.className = 'um-hotbar-divider';
    hotbar.appendChild(divider);

    const powerDefs = [
      { id: 'telequinesis', key: 'Q', name: 'Telequinesis', ariaLabel: 'Telequinesis Gravitatoria' },
      { id: 'onda_gravitatoria', key: 'E', name: 'Onda Grav.', ariaLabel: 'Onda Gravitatoria' },
      { id: 'velo_ilusion', key: 'R', name: 'Ilusión', ariaLabel: 'Velo de Ilusión' },
      { id: 'pulso_runico', key: 'F', name: 'Pulso Rúnico', ariaLabel: 'Pulso Rúnico' },
    ] as const;

    for (const p of powerDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'um-slot power';
      btn.setAttribute('data-testid', `slot-power-${p.id}`);
      btn.setAttribute('aria-label', p.ariaLabel);
      btn.innerHTML = `
        <span class="um-slot-key">${p.key}</span>
        <span class="um-slot-name">${p.name}</span>
        <span class="um-slot-sub" data-p-cost></span>
        <div class="um-slot-cooldown um-hidden" data-p-cd></div>
      `;
      btn.addEventListener('click', () => callbacks.onTriggerPower(p.id));
      this.powerSlots.set(p.id, btn);
      hotbar.appendChild(btn);
    }

    const hintLine = document.createElement('div');
    hintLine.className = 'um-hud-hint-line';
    hintLine.textContent = 'WASD mover · Espacio saltar · Shift correr · Arrastrar/←→ cámara · Clic/X atacar · G interactuar · V curar';

    bottom.append(hotbar, hintLine);
    this.hudEl.append(crosshair, tl, tr, midLeft, this.contextPromptEl, bottom);

    // 3. Modales / Drawers
    this.codexModal = new CodexModal(() => this.closeCodex());
    this.animLabPanel = new AnimLabPanel({
      onSetLabFlag: callbacks.onSetLabFlag,
      onSetTimeOfDay: callbacks.onSetTimeOfDay,
      onClose: () => this.animLabPanel.setOpen(false),
    });
    this.dialogueModal = new DialogueModal({
      onChoice: callbacks.onDialogueChoice,
      onClose: callbacks.onCloseDialogue,
    });
    this.craftingDrawer = new CraftingDrawer({
      onCraft: callbacks.onCraftRecipe,
      onClose: () => this.closeCraft(),
    });

    // 4. Pantalla de Pausa
    this.pauseScreen = document.createElement('section');
    this.pauseScreen.className = 'um-overlay um-menu-backdrop um-hidden';
    this.pauseScreen.setAttribute('data-testid', 'pause-screen');
    this.pauseScreen.innerHTML = `
      <div class="um-menu-card">
        <h2>Pausa</h2>
        <p style="font-size:0.82rem;color:#9eb2cc;margin:0">La simulación física Jolt está suspendida.</p>
        <div class="um-menu-buttons">
          <button type="button" class="um-btn um-btn-primary span-2" data-testid="btn-resume">Reanudar</button>
          <button type="button" class="um-btn um-btn-gold" data-testid="btn-save">Guardar Partida</button>
          <button type="button" class="um-btn" data-testid="btn-load" disabled>Cargar Partida</button>
          <button type="button" class="um-btn" data-testid="btn-pause-codex">Códice</button>
          <button type="button" class="um-btn" data-testid="btn-pause-lab">Lab 3D</button>
          <button type="button" class="um-btn um-btn-danger span-2" data-testid="btn-restart">Reiniciar Aventura</button>
        </div>
        <div class="um-controls-legend">
          ${CONTROL_GUIDE.map((c) => `<div class="um-ctrl-row"><span>${c.accion}</span><code>${c.tecla}</code></div>`).join('')}
        </div>
      </div>
    `;
    this.btnLoadPause = this.pauseScreen.querySelector('[data-testid="btn-load"]')!;
    this.pauseScreen.querySelector('[data-testid="btn-resume"]')!.addEventListener('click', () => callbacks.onResumeGame());
    this.pauseScreen.querySelector('[data-testid="btn-save"]')!.addEventListener('click', () => callbacks.onSaveGame());
    this.btnLoadPause.addEventListener('click', () => callbacks.onLoadGame());
    this.pauseScreen.querySelector('[data-testid="btn-pause-codex"]')!.addEventListener('click', () => this.openCodex());
    this.pauseScreen.querySelector('[data-testid="btn-pause-lab"]')!.addEventListener('click', () => this.toggleLab());
    this.pauseScreen.querySelector('[data-testid="btn-restart"]')!.addEventListener('click', () => callbacks.onRestartGame());

    // 5. Game Over
    this.gameOverScreen = document.createElement('section');
    this.gameOverScreen.className = 'um-overlay um-menu-backdrop um-hidden';
    this.gameOverScreen.setAttribute('data-testid', 'gameover-screen');
    this.gameOverScreen.innerHTML = `
      <div class="um-menu-card gameover">
        <h2>Eco Silenciado</h2>
        <p style="font-size:0.86rem;color:#fca5a5;margin:4px 0 8px">
          El Portador ha caído en la Cuenca del Umbral. La Fractura reclama tu memoria.
        </p>
        <div class="um-end-stats" data-go-stats></div>
        <div class="um-menu-buttons">
          <button type="button" class="um-btn um-btn-primary span-2" data-testid="btn-retry">Reintentar</button>
        </div>
      </div>
    `;
    this.goStatsEl = this.gameOverScreen.querySelector('[data-go-stats]')!;
    this.gameOverScreen.querySelector('[data-testid="btn-retry"]')!.addEventListener('click', () => callbacks.onRestartGame());

    // 6. Victoria (con Final Ramificado)
    this.victoryScreen = document.createElement('section');
    this.victoryScreen.className = 'um-overlay um-menu-backdrop um-hidden';
    this.victoryScreen.setAttribute('data-testid', 'victory-screen');
    this.victoryScreen.innerHTML = `
      <div class="um-menu-card victory">
        <div class="um-kicker">5 / 5 Reliquias Recuperadas</div>
        <h2 data-vic-title>Armonía del Umbral</h2>
        <p data-vic-summary style="font-size:0.88rem;color:#e2e8f0;line-height:1.5;margin:8px 0"></p>
        <div class="um-end-stats" data-vic-stats></div>
        <div class="um-menu-buttons">
          <button type="button" class="um-btn um-btn-primary span-2" data-testid="btn-play-again">Jugar de Nuevo</button>
        </div>
      </div>
    `;
    this.vicEndingTitle = this.victoryScreen.querySelector('[data-vic-title]')!;
    this.vicEndingSummary = this.victoryScreen.querySelector('[data-vic-summary]')!;
    this.vicStatsEl = this.victoryScreen.querySelector('[data-vic-stats]')!;
    this.victoryScreen.querySelector('[data-testid="btn-play-again"]')!.addEventListener('click', () => callbacks.onRestartGame());

    this.root.append(
      this.startScreen,
      this.hudEl,
      this.animLabPanel.element,
      this.craftingDrawer.element,
      this.dialogueModal.element,
      this.codexModal.element,
      this.pauseScreen,
      this.gameOverScreen,
      this.victoryScreen,
    );
  }

  private notifyModalPause(): void {
    const anyBlockingModal = this.codexModal.getIsOpen() || this.craftingDrawer.getIsOpen();
    this.callbacks.onModalStateChange(anyBlockingModal);
  }

  openCodex(): void {
    this.codexModal.setOpen(true);
    this.notifyModalPause();
  }

  closeCodex(): void {
    this.codexModal.setOpen(false);
    this.notifyModalPause();
  }

  toggleCodex(): boolean {
    if (this.codexModal.getIsOpen()) {
      this.closeCodex();
      return false;
    }
    this.openCodex();
    return true;
  }

  toggleLab(): boolean {
    return this.animLabPanel.toggle();
  }

  toggleCraft(): boolean {
    const open = this.craftingDrawer.toggle();
    this.notifyModalPause();
    return open;
  }

  closeCraft(): void {
    this.craftingDrawer.setOpen(false);
    this.notifyModalPause();
  }

  sync(snapshot: UISnapshot, timeSec: number): void {
    const { scene } = snapshot;

    this.startScreen.classList.toggle('um-hidden', scene !== 'start');
    this.hudEl.classList.toggle('um-hidden', scene !== 'playing' && scene !== 'paused');
    const hudBlocked = scene !== 'playing';
    this.hudEl.inert = hudBlocked;
    this.hudEl.setAttribute('aria-hidden', String(hudBlocked));
    this.pauseScreen.classList.toggle('um-hidden', scene !== 'paused');
    this.gameOverScreen.classList.toggle('um-hidden', scene !== 'gameover');
    this.victoryScreen.classList.toggle('um-hidden', scene !== 'victory');

    this.btnContinue.disabled = !snapshot.hasSave;
    this.btnLoadPause.disabled = !snapshot.hasSave;

    // HUD top-left
    this.biomeEl.textContent = snapshot.zeroGActive
      ? `${snapshot.biomeName} · 0G`
      : snapshot.biomeName;
    this.clockEl.textContent = formatClock(snapshot.timeOfDay);
    this.scoreEl.textContent = snapshot.score.toLocaleString('es-ES');
    this.relicsEl.textContent = `${snapshot.relicsFound} / ${snapshot.totalRelics}`;

    this.updateBar('hp', snapshot.survival.hp, snapshot.survival.maxHp);
    this.updateBar('stamina', snapshot.survival.stamina, 100);
    this.updateBar('energy', snapshot.survival.energy, 100);
    this.updateBar('supplies', snapshot.survival.supplies, 100);
    this.updateBar('corruption', snapshot.survival.corruption, 100);
    this.corruptionRow.classList.toggle('critical', snapshot.survival.corruption >= 65);

    // Manipulación
    this.trustVal.textContent = String(Math.round(snapshot.trust));
    this.deceptionVal.textContent = String(snapshot.deceptionAlerts);
    this.illusionBadge.style.display = snapshot.activeIllusion ? 'inline' : 'none';
    this.manipPill.classList.toggle('illusion-on', snapshot.activeIllusion);

    // Alert feed
    const alertSig = snapshot.alerts.map((a) => a.id).join(',');
    if (alertSig !== this.lastAlertSig) {
      this.lastAlertSig = alertSig;
      this.alertFeed.innerHTML = '';
      for (const al of snapshot.alerts.slice(-4)) {
        const div = document.createElement('div');
        div.className = `um-alert-toast ${al.tone}`;
        div.textContent = al.text;
        this.alertFeed.appendChild(div);
      }
    }

    // Contextual prompt
    const pSig = snapshot.contextPrompt
      ? `${snapshot.contextPrompt.key}|${snapshot.contextPrompt.label}`
      : '';
    if (pSig !== this.lastPromptSig) {
      this.lastPromptSig = pSig;
      if (snapshot.contextPrompt) {
        this.contextPromptEl.classList.remove('um-hidden');
        this.contextPromptEl.innerHTML = `<span class="um-keycap">${snapshot.contextPrompt.key}</span><span>${snapshot.contextPrompt.label}</span>`;
      } else {
        this.contextPromptEl.classList.add('um-hidden');
      }
    }

    // Hotbar Armas
    for (const w of snapshot.weapons) {
      const btn = this.weaponSlots.get(w.id);
      if (!btn) continue;
      btn.classList.toggle('active', snapshot.activeWeapon === w.id);
      btn.classList.toggle('overheated', w.overheated);
      const tierEl = btn.querySelector('[data-w-tier]');
      if (tierEl) tierEl.textContent = w.overheated ? 'CALOR!' : `Nv.${w.tier}`;
      const heatEl = btn.querySelector<HTMLElement>('[data-w-heat]');
      if (heatEl) heatEl.style.width = `${Math.round(w.heat)}%`;
    }

    // Hotbar Poderes
    for (const p of snapshot.powers) {
      const btn = this.powerSlots.get(p.id);
      if (!btn) continue;
      btn.classList.toggle('active', p.active || snapshot.activePower === p.id);
      const costEl = btn.querySelector('[data-p-cost]');
      if (costEl) costEl.textContent = `${p.energyCost} EN`;
      const cdEl = btn.querySelector<HTMLElement>('[data-p-cd]');
      if (cdEl) {
        if (p.cooldown > 0.05) {
          cdEl.classList.remove('um-hidden');
          cdEl.textContent = `${p.cooldown.toFixed(1)}s`;
        } else {
          cdEl.classList.add('um-hidden');
        }
      }
    }

    // Minimapa
    if (scene === 'playing' || scene === 'paused') {
      this.minimap.render(snapshot, timeSec);
    }

    // Lab, Dialogue, Crafting
    this.animLabPanel.sync(snapshot);
    this.dialogueModal.sync(snapshot);
    this.craftingDrawer.sync(snapshot);

    // End screens
    if (scene === 'gameover') {
      this.goStatsEl.innerHTML = `
        <div class="um-end-stat"><span>Puntuación</span><strong>${snapshot.score}</strong></div>
        <div class="um-end-stat"><span>Reliquias</span><strong>${snapshot.relicsFound} / ${snapshot.totalRelics}</strong></div>
        <div class="um-end-stat"><span>Confianza</span><strong>${Math.round(snapshot.trust)}</strong></div>
        <div class="um-end-stat"><span>Corrupción</span><strong>${Math.round(snapshot.survival.corruption)}%</strong></div>
      `;
    } else if (scene === 'victory') {
      const ending = snapshot.activeEnding;
      this.vicEndingTitle.textContent = ending?.title ?? 'Armonía del Umbral';
      this.vicEndingSummary.textContent =
        ending?.summary ?? 'Has recuperado las cinco reliquias y estabilizado la Fractura.';
      this.vicStatsEl.innerHTML = `
        <div class="um-end-stat"><span>Puntuación</span><strong>${snapshot.score}</strong></div>
        <div class="um-end-stat"><span>Reliquias</span><strong>${snapshot.relicsFound} / ${snapshot.totalRelics}</strong></div>
        <div class="um-end-stat"><span>Confianza</span><strong>${Math.round(snapshot.trust)}</strong></div>
        <div class="um-end-stat"><span>Corrupción</span><strong>${Math.round(snapshot.survival.corruption)}%</strong></div>
      `;
    }
  }

  private updateBar(key: string, value: number, max: number): void {
    const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
    const fill = this.barFills.get(key);
    const valEl = this.barVals.get(key);
    if (fill) fill.style.width = `${pct.toFixed(1)}%`;
    if (valEl) valEl.textContent = `${Math.round(value)}`;
  }

  dispose(): void {
    this.root.remove();
  }
}

function makeBarHtml(key: string, label: string, cls: string): string {
  return `
    <div class="um-bar-row ${cls}">
      <div class="um-bar-label"><span>${label}</span><span data-val="${key}">100</span></div>
      <div class="um-bar-track"><div class="um-bar-fill" data-fill="${key}" style="width:100%"></div></div>
    </div>
  `;
}
