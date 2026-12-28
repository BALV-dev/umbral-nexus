/**
 * Modales interactivos de Diálogo de Manipulación (`DIALOGUE_OFFERS`) y Crafteo (`CRAFTING_RECIPES`).
 */
import { ALL_RESOURCES, CRAFTING_RECIPES, type ResourceId } from '../gameplay';
import type { UISnapshot } from './types';

const RESOURCE_LABELS: Record<ResourceId, string> = {
  esencia_feérica: 'Esencia Feérica',
  plasma_xenón: 'Plasma Xenón',
  hongo_vespero: 'Hongo Véspero',
  fragmento_rúnico: 'Fragmento Rúnico',
  núcleo_gravitatorio: 'Núcleo Gravitatorio',
};

const FACTION_LABELS: Record<string, string> = {
  duendes: 'Colmillo de Cobre',
  bestias: 'Fauna del Umbral',
  xenon_alien: 'Cohorte Xenón',
  miticos: 'Círculo de los Telares',
  jugador: 'Portador',
};

const DIPLOMACY_LABELS: Record<string, string> = {
  hostile: 'Hostil',
  wary: 'Cauteloso',
  truce: 'Tregua',
  allied: 'Aliado',
};

export interface DialogueCallbacks {
  onChoice: (offerId: string, choiceId: string) => void;
  onClose: () => void;
}

export class DialogueModal {
  public readonly element: HTMLElement;
  private readonly card: HTMLElement;
  private lastSignature = '';

  constructor(private readonly callbacks: DialogueCallbacks) {
    this.element = document.createElement('div');
    this.element.className = 'um-overlay um-menu-backdrop um-hidden';
    this.element.setAttribute('data-testid', 'dialogue-modal');
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-modal', 'true');
    this.element.setAttribute('aria-label', 'Diálogo de manipulación');

    this.card = document.createElement('div');
    this.card.className = 'um-modal-card';
    this.element.appendChild(this.card);
  }

  sync(snapshot: UISnapshot): void {
    const offer = snapshot.activeDialogueOffer;
    if (!offer) {
      this.element.classList.add('um-hidden');
      this.lastSignature = '';
      return;
    }

    this.element.classList.remove('um-hidden');
    const sig = `${offer.id}|${snapshot.dialogueChoiceDone}|${snapshot.dialogueResultText ?? ''}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    this.card.innerHTML = '';

    const npcEl = document.createElement('h3');
    npcEl.className = 'um-dialogue-npc';
    npcEl.textContent = offer.npcName;

    const titleEl = document.createElement('div');
    titleEl.className = 'um-dialogue-title';
    titleEl.textContent = `${offer.npcTitle} · Facción: ${FACTION_LABELS[offer.faction] ?? offer.faction}`;

    const textEl = document.createElement('div');
    textEl.className = 'um-dialogue-text';
    textEl.textContent = snapshot.dialogueResultText ?? offer.prompt;

    this.card.append(npcEl, titleEl, textEl);

    if (!snapshot.dialogueChoiceDone) {
      const hint = document.createElement('div');
      hint.className = 'um-bluff-hint';
      hint.textContent = `Percepción táctica: ${offer.bluffHint}`;
      this.card.appendChild(hint);

      const list = document.createElement('div');
      list.className = 'um-choice-list';
      for (const ch of offer.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'um-choice-btn';
        btn.setAttribute('data-choice-id', ch.id);
        const label = document.createElement('strong');
        label.textContent = ch.label;
        const effects = document.createElement('span');
        effects.className = 'um-choice-effects';
        const parts: string[] = [];
        if (ch.trustDelta !== 0) parts.push(`Confianza ${ch.trustDelta > 0 ? '+' : ''}${ch.trustDelta}`);
        if (ch.corruptionDelta !== 0) parts.push(`Corrupción ${ch.corruptionDelta > 0 ? '+' : ''}${ch.corruptionDelta}`);
        if (ch.debtDelta !== 0) parts.push(`Deuda ${ch.debtDelta > 0 ? '+' : ''}${ch.debtDelta}`);
        if (ch.setsDiplomacy) parts.push(`Diplomacia: ${DIPLOMACY_LABELS[ch.setsDiplomacy] ?? ch.setsDiplomacy}`);
        if (ch.deceptionReveal) parts.push('Revela engaño');
        effects.textContent = parts.join(' · ') || 'Sin cambios inmediatos';
        btn.append(label, effects);
        btn.addEventListener('click', () => this.callbacks.onChoice(offer.id, ch.id));
        list.appendChild(btn);
      }
      this.card.appendChild(list);
    } else if (snapshot.dialogueResultAlert) {
      const outcomeAlert = document.createElement('div');
      outcomeAlert.className = 'um-bluff-hint';
      outcomeAlert.textContent = snapshot.dialogueResultAlert;
      this.card.appendChild(outcomeAlert);
    }

    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.justifyContent = 'flex-end';
    footer.style.marginTop = '14px';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'um-btn';
    closeBtn.textContent = snapshot.dialogueChoiceDone ? 'Continuar' : 'Retirarse';
    closeBtn.addEventListener('click', () => this.callbacks.onClose());
    footer.appendChild(closeBtn);
    this.card.appendChild(footer);
  }
}

export interface CraftCallbacks {
  onCraft: (recipeId: string) => void;
  onClose: () => void;
}

export class CraftingDrawer {
  public readonly element: HTMLElement;
  private isOpen = false;
  private readonly invContainer: HTMLElement;
  private readonly recipeContainer: HTMLElement;
  private lastSig = '';

  constructor(private readonly callbacks: CraftCallbacks) {
    this.element = document.createElement('section');
    this.element.className = 'um-panel um-craft-drawer um-hidden';
    this.element.setAttribute('data-testid', 'crafting-drawer');
    this.element.setAttribute('aria-label', 'Mesa de Crafteo y Recursos');

    const head = document.createElement('div');
    head.className = 'um-panel-head';
    head.innerHTML = `<span class="um-panel-title">Crafteo del Umbral [K]</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'um-btn um-btn-compact';
    closeBtn.textContent = 'Cerrar';
    closeBtn.addEventListener('click', () => callbacks.onClose());
    head.appendChild(closeBtn);

    this.invContainer = document.createElement('div');
    this.invContainer.className = 'um-inv-grid';

    this.recipeContainer = document.createElement('div');
    this.recipeContainer.className = 'um-recipe-list';

    this.element.append(head, this.invContainer, this.recipeContainer);
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.element.classList.toggle('um-hidden', !open);
    if (!open) this.lastSig = '';
  }

  toggle(): boolean {
    this.setOpen(!this.isOpen);
    return this.isOpen;
  }

  sync(snapshot: UISnapshot): void {
    if (!this.isOpen) return;
    const sig = JSON.stringify(snapshot.inventory) + '|' + JSON.stringify(snapshot.craftableIds);
    if (sig === this.lastSig) return;
    this.lastSig = sig;

    this.invContainer.innerHTML = '';
    for (const resId of ALL_RESOURCES) {
      const chip = document.createElement('div');
      chip.className = 'um-inv-chip';
      chip.innerHTML = `${RESOURCE_LABELS[resId]}: <strong>${snapshot.inventory[resId] ?? 0}</strong>`;
      this.invContainer.appendChild(chip);
    }

    this.recipeContainer.innerHTML = '';
    for (const recipe of CRAFTING_RECIPES) {
      const can = Boolean(snapshot.craftableIds[recipe.id]);
      const row = document.createElement('div');
      row.className = 'um-recipe-row';

      const info = document.createElement('div');
      info.className = 'um-recipe-info';
      const costText = (Object.entries(recipe.ingredients) as Array<[ResourceId, number]>)
        .map(([k, v]) => `${RESOURCE_LABELS[k]} ×${v}`)
        .join(' + ');
      info.innerHTML = `<strong>${recipe.name}</strong><span>${recipe.description}</span><span class="um-recipe-cost">${costText}</span>`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = can ? 'um-btn um-btn-gold um-btn-compact' : 'um-btn um-btn-compact';
      btn.disabled = !can;
      btn.textContent = 'Fabricar';
      btn.addEventListener('click', () => this.callbacks.onCraft(recipe.id));

      row.append(info, btn);
      this.recipeContainer.appendChild(row);
    }
  }
}
