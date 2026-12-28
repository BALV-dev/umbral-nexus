/**
 * Misiones de las 5 Reliquias Principales (una por bioma canónico), recolección de recursos,
 * crafteo de objetos/mejoras y clasificación de finales ramificados según `trust` y `corruption`.
 */
import type { Vec3Like } from '../physics';
import { getTerrainHeight } from '../world/terrainMath';
import { SurvivalSystem } from './SurvivalSystem';
import { WeaponsSystem } from './Weapons';
import type {
  EndingId,
  EndingInfo,
  QuestItem,
  Recipe,
  ResourceId,
} from './types';

export const ALL_RESOURCES: readonly ResourceId[] = [
  'esencia_feérica',
  'plasma_xenón',
  'hongo_vespero',
  'fragmento_rúnico',
  'núcleo_gravitatorio',
] as const;

export const CRAFTING_RECIPES: readonly Recipe[] = [
  {
    id: 'tonico_curativo',
    name: 'Tónico Curativo Feérico',
    description: 'Restaura +45 HP y +25 de Aguante.',
    ingredients: {
      esencia_feérica: 1,
      hongo_vespero: 1,
    },
    effect: { type: 'heal', amount: 45 },
  },
  {
    id: 'celula_energia',
    name: 'Célula de Energía Xenón',
    description: 'Restaura +55 Energía del Umbral al instante.',
    ingredients: {
      plasma_xenón: 2,
    },
    effect: { type: 'energy', amount: 55 },
  },
  {
    id: 'runa_purificacion',
    name: 'Runa de Purificación',
    description: 'Purifica -35 Corrupción Mental.',
    ingredients: {
      esencia_feérica: 1,
      fragmento_rúnico: 1,
    },
    effect: { type: 'purify', amount: 35 },
  },
  {
    id: 'mejora_espada',
    name: 'Mejora de Espada Rúnica',
    description: 'Eleva la Espada Rúnica del Umbral al siguiente nivel.',
    ingredients: {
      fragmento_rúnico: 2,
      núcleo_gravitatorio: 1,
    },
    effect: { type: 'upgrade_weapon', weaponId: 'espada_runica' },
  },
  {
    id: 'mejora_baculo',
    name: 'Mejora de Báculo Astral',
    description: 'Eleva el Báculo Astral y añade un rebote rúnico.',
    ingredients: {
      esencia_feérica: 2,
      núcleo_gravitatorio: 1,
    },
    effect: { type: 'upgrade_weapon', weaponId: 'baculo_astral' },
  },
  {
    id: 'mejora_blaster',
    name: 'Mejora de Blaster Xenón',
    description: 'Eleva el Blaster Xenón y mejora su disipación térmica.',
    ingredients: {
      plasma_xenón: 2,
      núcleo_gravitatorio: 1,
    },
    effect: { type: 'upgrade_weapon', weaponId: 'blaster_xenon' },
  },
];

export function createInitialRelicQuests(): QuestItem[] {
  return [
    {
      id: 'reliquia_bosque_feerico',
      name: 'El Latido bajo el Musgo',
      relicName: 'Semilla de Sintonía',
      description: 'Recupera la Semilla de Sintonía en el claro antiguo del Bosque Feérico.',
      biome: 'bosque_feerico',
      position: { x: 18, y: getTerrainHeight(18, -14) + 1.1, z: -14 },
      collectRadius: 4.5,
      collected: false,
      scoreReward: 250,
    },
    {
      id: 'reliquia_crater_ovni',
      name: 'Lo que Flota en el Plasma',
      relicName: 'Núcleo Criogénico V-IV',
      description: 'Recupera el Núcleo Criogénico junto a los restos de la nave Xenón.',
      biome: 'crater_ovni',
      position: { x: 132, y: getTerrainHeight(132, -96) + 1.2, z: -96 },
      collectRadius: 5.0,
      collected: false,
      scoreReward: 300,
    },
    {
      id: 'reliquia_hueco_duendes',
      name: 'Juramento de Cobre Roto',
      relicName: 'Amuleto de Cobre Vivo',
      description: 'Obtén el Amuleto de Cobre Vivo en el campamento de Hueco de los Duendes.',
      biome: 'hueco_duendes',
      position: { x: -110, y: getTerrainHeight(-110, 100) + 1.2, z: 100 },
      collectRadius: 5.0,
      collected: false,
      scoreReward: 300,
    },
    {
      id: 'reliquia_santuario_mitos',
      name: 'Tras la Bisagra del Tiempo',
      relicName: 'Corazón de Éter Antiguo',
      description: 'Alcanza el altar interior del Santuario de los Mitos.',
      biome: 'santuario_mitos',
      position: { x: -105, y: getTerrainHeight(-105, -105) + 1.4, z: -105 },
      collectRadius: 5.5,
      collected: false,
      scoreReward: 350,
    },
    {
      id: 'reliquia_anomalia_monolitos',
      name: 'Cima sin Gravedad',
      relicName: 'Octaedro de Gravedad Cero',
      description: 'Recoge el Octaedro suspendido en la Anomalía de los Monolitos.',
      biome: 'anomalia_monolitos',
      position: { x: 110, y: getTerrainHeight(110, 110) + 2.2, z: 110 },
      collectRadius: 5.5,
      collected: false,
      scoreReward: 400,
    },
  ];
}

export function classifyEnding(trust: number, corruption: number): EndingInfo {
  if (corruption >= 65) {
    return {
      id: 'ascension_corrupta',
      title: 'Ascensión Corrupta',
      summary:
        'Consumido por la resonancia de la Esquirla, el Portador fusiona la cuenca con el archivo eterno del Tejedor de Ecos.',
    };
  }
  if (trust >= 55 && corruption < 40) {
    return {
      id: 'armonia_del_umbral',
      title: 'Armonía del Umbral',
      summary:
        'Las facciones alcanzan una tregua frágil y la Fractura se estabiliza como una aurora luminosa sobre los cinco biomas.',
    };
  }
  return {
    id: 'dominio_xenon',
    title: 'Dominio Xenón',
    summary:
      'El protocolo racional prevalece: los núcleos quedan contenidos bajo la fría supervisión de la tecnología Xenón.',
  };
}

export class CraftingAndQuests {
  private readonly quests: QuestItem[];
  private readonly inventory: Record<ResourceId, number>;
  private score = 0;

  constructor() {
    this.quests = createInitialRelicQuests();
    this.inventory = {
      esencia_feérica: 1,
      plasma_xenón: 1,
      hongo_vespero: 1,
      fragmento_rúnico: 0,
      núcleo_gravitatorio: 0,
    };
  }

  getQuests(): QuestItem[] {
    return this.quests.map((q) => ({ ...q, position: { ...q.position } }));
  }

  getCollectedRelicIds(): string[] {
    return this.quests.filter((q) => q.collected).map((q) => q.id);
  }

  getRelicsFound(): number {
    let count = 0;
    for (const q of this.quests) {
      if (q.collected) count++;
    }
    return count;
  }

  getTotalRelics(): number {
    return this.quests.length;
  }

  getScore(): number {
    return this.score;
  }

  addScore(amount: number): void {
    if (Number.isFinite(amount) && amount > 0) {
      this.score += Math.round(amount);
    }
  }

  isVictory(): boolean {
    return this.getRelicsFound() >= this.quests.length;
  }

  getEnding(trust: number, corruption: number): EndingInfo & { id: EndingId } {
    return classifyEnding(trust, corruption);
  }

  /**
   * Comprueba si el jugador está dentro del radio de recolección de alguna reliquia no recogida.
   */
  checkRelicCollection(playerPos: Vec3Like): QuestItem[] {
    const collectedNow: QuestItem[] = [];
    for (const q of this.quests) {
      if (q.collected) continue;
      const d = Math.hypot(
        playerPos.x - q.position.x,
        playerPos.y - q.position.y,
        playerPos.z - q.position.z,
      );
      if (d <= q.collectRadius) {
        q.collected = true;
        this.score += q.scoreReward;
        collectedNow.push({ ...q, position: { ...q.position } });
      }
    }
    return collectedNow;
  }

  /**
   * Fuerza la recolección de una reliquia por ID (útil tras cinemática/jefe o en pruebas).
   */
  collectRelicById(questId: string): QuestItem | null {
    const q = this.quests.find((item) => item.id === questId);
    if (!q || q.collected) return null;
    q.collected = true;
    this.score += q.scoreReward;
    return { ...q, position: { ...q.position } };
  }

  getInventory(): Record<ResourceId, number> {
    return { ...this.inventory };
  }

  getResourceCount(id: ResourceId): number {
    return this.inventory[id] ?? 0;
  }

  gatherResource(id: ResourceId, quantity = 1): number {
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return this.inventory[id] ?? 0;
    }
    const qty = Math.floor(quantity);
    if (qty <= 0) return this.inventory[id] ?? 0;
    this.inventory[id] = (this.inventory[id] ?? 0) + qty;
    this.score += qty * 10;
    return this.inventory[id];
  }

  getRecipes(): Recipe[] {
    return CRAFTING_RECIPES.map((r) => ({ ...r, ingredients: { ...r.ingredients } }));
  }

  canCraft(recipeId: string, weapons?: WeaponsSystem): boolean {
    const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return false;
    if (recipe.effect.type === 'upgrade_weapon' && weapons) {
      if (weapons.getWeaponTier(recipe.effect.weaponId) >= 3) {
        return false;
      }
    }
    for (const [res, needed] of Object.entries(recipe.ingredients) as Array<[ResourceId, number]>) {
      if ((this.inventory[res] ?? 0) < needed) return false;
    }
    return true;
  }

  craft(
    recipeId: string,
    survival: SurvivalSystem,
    weapons?: WeaponsSystem,
  ): { success: boolean; recipeName?: string; message: string } {
    const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) {
      return { success: false, message: `Receta desconocida: ${recipeId}` };
    }
    if (recipe.effect.type === 'upgrade_weapon' && weapons && weapons.getWeaponTier(recipe.effect.weaponId) >= 3) {
      return {
        success: false,
        recipeName: recipe.name,
        message: 'El arma ya está en el nivel máximo (Nv.3).',
      };
    }
    if (!this.canCraft(recipeId, weapons)) {
      return {
        success: false,
        recipeName: recipe.name,
        message: `Recursos insuficientes para fabricar ${recipe.name}.`,
      };
    }

    // Descontar ingredientes
    for (const [res, needed] of Object.entries(recipe.ingredients) as Array<[ResourceId, number]>) {
      this.inventory[res] = Math.max(0, (this.inventory[res] ?? 0) - needed);
    }

    // Aplicar efecto real
    if (recipe.effect.type === 'heal') {
      survival.heal(recipe.effect.amount);
      survival.restoreStamina(25);
    } else if (recipe.effect.type === 'energy') {
      survival.restoreEnergy(recipe.effect.amount);
    } else if (recipe.effect.type === 'purify') {
      survival.purifyCorruption(recipe.effect.amount);
    } else if (recipe.effect.type === 'upgrade_weapon' && weapons) {
      weapons.upgradeWeapon(recipe.effect.weaponId);
    }

    this.score += 50;
    return {
      success: true,
      recipeName: recipe.name,
      message: `${recipe.name} fabricado con éxito.`,
    };
  }

  loadSaveState(data: {
    collectedRelicIds: string[];
    inventory: Record<ResourceId, number>;
    score: number;
  }): void {
    const collectedSet = new Set(data.collectedRelicIds);
    for (const q of this.quests) {
      q.collected = collectedSet.has(q.id);
    }
    for (const res of ALL_RESOURCES) {
      this.inventory[res] = Math.max(0, Math.floor(data.inventory?.[res] ?? 0));
    }
    this.score = Math.max(0, Math.floor(data.score ?? 0));
  }
}
