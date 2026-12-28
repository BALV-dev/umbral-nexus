/**
 * Minimapa / Radar 2D en Canvas para UMBRAL NEXUS.
 * Muestra los 5 biomas, lago de plasma, zona 0G, reliquias pendientes,
 * entidades vivas (duendes, bestias, OVNIs, dragón, señuelo) y el rumbo del jugador.
 */
import {
  BIOME_CENTERS,
  PLASMA_LAKE_CENTER,
  PLASMA_LAKE_RADIUS,
  WORLD_HALF,
  ZERO_G_ZONE_CENTER,
  ZERO_G_ZONE_RADIUS,
  type BiomeId,
} from '../world';
import type { UISnapshot } from './types';

const BIOME_TINTS: Record<BiomeId, string> = {
  bosque_feerico: 'rgba(34, 197, 94, 0.24)',
  crater_ovni: 'rgba(56, 232, 255, 0.24)',
  hueco_duendes: 'rgba(132, 204, 22, 0.22)',
  santuario_mitos: 'rgba(244, 201, 93, 0.24)',
  anomalia_monolitos: 'rgba(192, 132, 252, 0.26)',
};

const CSS_SIZE = 144;

export class Minimap {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly dpr: number;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'um-minimap-canvas';
    this.canvas.setAttribute('aria-label', 'Minimapa de los cinco biomas');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(CSS_SIZE * this.dpr);
    this.canvas.height = Math.round(CSS_SIZE * this.dpr);
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('No se pudo crear el contexto 2D del minimapa.');
    }
    this.ctx = context;
  }

  private worldToMap(wx: number, wz: number): [number, number] {
    const scale = CSS_SIZE / (WORLD_HALF * 2);
    const mx = (wx + WORLD_HALF) * scale;
    const my = (wz + WORLD_HALF) * scale;
    return [mx, my];
  }

  render(snapshot: UISnapshot, timeSec: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Fondo obsidiana circular-redondeado
    ctx.fillStyle = '#07101f';
    ctx.fillRect(0, 0, CSS_SIZE, CSS_SIZE);

    // Regiones radiales de los 5 biomas
    for (const [biomeId, center] of Object.entries(BIOME_CENTERS) as Array<[BiomeId, { x: number; z: number }]>) {
      const [bx, by] = this.worldToMap(center.x, center.z);
      const grad = ctx.createRadialGradient(bx, by, 4, bx, by, 54);
      grad.addColorStop(0, BIOME_TINTS[biomeId]);
      grad.addColorStop(1, 'rgba(7, 16, 31, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, 54, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rejilla sutil de radar
    ctx.strokeStyle = 'rgba(126, 232, 250, 0.1)';
    ctx.lineWidth = 0.75;
    for (let i = 1; i < 4; i++) {
      const p = (CSS_SIZE / 4) * i;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, CSS_SIZE);
      ctx.moveTo(0, p);
      ctx.lineTo(CSS_SIZE, p);
      ctx.stroke();
    }

    const scale = CSS_SIZE / (WORLD_HALF * 2);

    // Lago de Plasma flotante
    const [lx, ly] = this.worldToMap(PLASMA_LAKE_CENTER.x, PLASMA_LAKE_CENTER.z);
    ctx.fillStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.beginPath();
    ctx.arc(lx, ly, Math.max(4, PLASMA_LAKE_RADIUS * scale), 0, Math.PI * 2);
    ctx.fill();

    // Burbuja de Gravedad Cero
    const [zx, zy] = this.worldToMap(ZERO_G_ZONE_CENTER.x, ZERO_G_ZONE_CENTER.z);
    ctx.strokeStyle = 'rgba(216, 180, 254, 0.72)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.arc(zx, zy, Math.max(6, ZERO_G_ZONE_RADIUS * scale), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Landmarks secundarios
    for (const lm of snapshot.landmarks) {
      const [mx, my] = this.worldToMap(lm.position.x, lm.position.z);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.beginPath();
      ctx.arc(mx, my, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Reliquias no recolectadas (rombos dorados pulsantes)
    const pulse = 1 + Math.sin(timeSec * 5) * 0.25;
    for (const q of snapshot.quests) {
      if (q.collected) continue;
      const [qx, qy] = this.worldToMap(q.position.x, q.position.z);
      ctx.save();
      ctx.translate(qx, qy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#f4c95d';
      ctx.shadowColor = '#f4c95d';
      ctx.shadowBlur = 6;
      const r = 3.1 * pulse;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }

    // Entidades del ecosistema
    for (const ent of snapshot.minimapEntities) {
      if (!ent.alive) continue;
      const [ex, ey] = this.worldToMap(ent.x, ent.z);
      if (ent.kind === 'goblin') {
        ctx.fillStyle = '#a3e635';
        ctx.beginPath();
        ctx.arc(ex, ey, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (ent.kind === 'beast') {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(ex, ey, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (ent.kind === 'ufo') {
        ctx.strokeStyle = '#38e8ff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ex, ey, 3.4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ent.kind === 'dragon') {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (ent.kind === 'decoy') {
        ctx.strokeStyle = 'rgba(56, 232, 255, 0.9)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(ex, ey, 3.8 * pulse, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Jugador + cono de visión
    const [px, py] = this.worldToMap(snapshot.playerPos.x, snapshot.playerPos.z);
    // Convención yaw: 0 = -Z (norte arriba en minimapa), +PI/2 = -X (oeste izquierda)
    const dirX = -Math.sin(snapshot.playerYaw);
    const dirY = -Math.cos(snapshot.playerYaw);
    const angle = Math.atan2(dirY, dirX);

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);

    // Cono de visión
    ctx.fillStyle = 'rgba(56, 232, 255, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 18, -0.52, 0.52);
    ctx.closePath();
    ctx.fill();

    // Flecha jugador
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#38e8ff';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(5.5, 0);
    ctx.lineTo(-3.5, -3.5);
    ctx.lineTo(-1.8, 0);
    ctx.lineTo(-3.5, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Puntos cardinales
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', CSS_SIZE / 2, 10);
    ctx.fillText('S', CSS_SIZE / 2, CSS_SIZE - 4);
    ctx.fillText('O', 8, CSS_SIZE / 2 + 3);
    ctx.fillText('E', CSS_SIZE - 8, CSS_SIZE / 2 + 3);

    // Marco interior
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0.75, 0.75, CSS_SIZE - 1.5, CSS_SIZE - 1.5);

    ctx.restore();
  }
}
