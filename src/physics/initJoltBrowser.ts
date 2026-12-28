/**
 * Cargador ligero de producción para navegador sobre `jolt-physics/wasm-compat`
 * (single-threaded, WASM embebido en base64, sin COOP/COEP).
 *
 * `vite.config.ts` sustituye `initJolt.ts` por este módulo durante `vite build`
 * para excluir los chunks no usados `debug-wasm-compat` (~12.9 MB) y `jolt-physics/wasm`
 * del bundle de producción. Los tests Vitest en Node.js siguen usando `initJolt.ts`.
 */
import type JoltTypes from 'jolt-physics';

export type JoltModule = typeof JoltTypes;

export interface LoadJoltOptions {
  debug?: boolean;
  wasmBinary?: Uint8Array;
}

let cachedModule: Promise<JoltModule> | null = null;

export async function loadJolt(options?: LoadJoltOptions): Promise<JoltModule> {
  if (options?.debug) {
    console.warn(
      'Modo debug-wasm-compat excluido del build de producción; usando wasm-compat.',
    );
  }
  if (!cachedModule) {
    cachedModule = import('jolt-physics/wasm-compat').then((mod) => {
      const initFn = (mod.default ?? mod) as unknown as () => Promise<JoltModule>;
      return initFn();
    });
  }
  return cachedModule;
}
