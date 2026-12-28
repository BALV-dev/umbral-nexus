/**
 * Cargador unificado de jolt-physics@1.1.2 (single-threaded).
 * - Navegador/producción: `jolt-physics/wasm-compat` (base64 embebido, sin COOP/COEP).
 * - Node.js con binario separado: `jolt-physics/wasm`.
 * - Tests/Debug: `jolt-physics/debug-wasm-compat` (aserciones C++ + DebugRendererJS).
 */
import type JoltTypes from 'jolt-physics';

export type JoltModule = typeof JoltTypes;

export interface LoadJoltOptions {
  debug?: boolean;
  wasmBinary?: Uint8Array;
}

const moduleCache = new Map<string, Promise<JoltModule>>();

export async function loadJolt(options?: LoadJoltOptions): Promise<JoltModule> {
  if (options?.debug) {
    let cached = moduleCache.get('debug-wasm-compat');
    if (!cached) {
      cached = import('jolt-physics/debug-wasm-compat').then((mod) => {
        const initFn = (mod.default ?? mod) as unknown as () => Promise<JoltModule>;
        return initFn();
      });
      moduleCache.set('debug-wasm-compat', cached);
    }
    return cached;
  }

  if (options?.wasmBinary) {
    // No cachear por binario distinto para permitir pruebas aisladas.
    const mod = await import('jolt-physics/wasm');
    const initFn = (mod.default ?? mod) as unknown as (opts?: {
      wasmBinary?: Uint8Array;
    }) => Promise<JoltModule>;
    return initFn({ wasmBinary: options.wasmBinary });
  }

  let cached = moduleCache.get('wasm-compat');
  if (!cached) {
    cached = import('jolt-physics/wasm-compat').then((mod) => {
      const initFn = (mod.default ?? mod) as unknown as () => Promise<JoltModule>;
      return initFn();
    });
    moduleCache.set('wasm-compat', cached);
  }
  return cached;
}
