/**
 * Controlador PID de sustentación pura (sin DOM ni Three.js).
 * Utilizado por los OVNIs para mantener altura sobre terreno medido por Jolt `castRay`,
 * con protección anti-windup sobre la integral y perturbación temporal (EMP / Pulso Rúnico).
 */
import { clamp } from '../animation';

export interface PIDConfig {
  kp: number;
  ki: number;
  kd: number;
  /** Límite simétrico anti-windup sobre el término integral. */
  integralLimit?: number;
  /** Límite opcional de salida de aceleración/fuerza. */
  outputLimit?: number;
}

export class PIDController {
  public kp: number;
  public ki: number;
  public kd: number;
  public integralLimit: number;
  public outputLimit: number;

  private integral = 0;
  private prevError = 0;
  private hasPrev = false;

  constructor(config: PIDConfig) {
    this.kp = config.kp;
    this.ki = config.ki;
    this.kd = config.kd;
    this.integralLimit = Math.max(0.1, config.integralLimit ?? 10);
    this.outputLimit = Math.max(1, config.outputLimit ?? 60);
  }

  reset(): void {
    this.integral = 0;
    this.prevError = 0;
    this.hasPrev = false;
  }

  /**
   * Calcula la corrección PID para `error = setpoint - measured`.
   */
  step(setpoint: number, measured: number, dt: number): number {
    if (!Number.isFinite(setpoint) || !Number.isFinite(measured) || !Number.isFinite(dt) || dt <= 0) {
      return 0;
    }
    const error = setpoint - measured;

    this.integral = clamp(this.integral + error * dt, -this.integralLimit, this.integralLimit);
    const derivative = this.hasPrev ? (error - this.prevError) / dt : 0;
    this.prevError = error;
    this.hasPrev = true;

    const output = this.kp * error + this.ki * this.integral + this.kd * derivative;
    return clamp(output, -this.outputLimit, this.outputLimit);
  }

  getIntegral(): number {
    return this.integral;
  }
}
