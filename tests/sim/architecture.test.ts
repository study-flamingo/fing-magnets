import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Architecture guard (AGENTS.md hard rule 2): the simulation core is pure TypeScript.
 * No three.js, no React, no DOM/window APIs, no imports from viewer/ui/model/workers, no `any`.
 */
const SIM_DIR = join(process.cwd(), 'src', 'sim');

function collect(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...collect(p));
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

const files = collect(SIM_DIR);

describe('src/sim purity', () => {
  it('contains source files', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  it('imports only from inside src/sim', () => {
    const forbidden = /from\s+['"](three|react|react-dom|zustand|\.\.\/|@)/;
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/^\s*import[^;]*?from\s+['"]([^'"]+)['"]/gm)) {
        const spec = m[1];
        const ok = spec.startsWith('./');
        expect(ok, `${relative(process.cwd(), f)} imports "${spec}"`).toBe(true);
      }
      expect(forbidden.test(text), `${relative(process.cwd(), f)} has a forbidden import`).toBe(false);
    }
  });

  it('never touches the DOM or window globals', () => {
    const domApi = /\b(document|window|navigator|localStorage|HTMLElement|CanvasRenderingContext2D)\b/;
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(domApi.test(text), `${relative(process.cwd(), f)} touches a DOM API`).toBe(false);
    }
  });

  it('has no explicit any', () => {
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(/(:\s*any\b|\bas\s+any\b|<any>)/.test(text), `${relative(process.cwd(), f)} uses any`).toBe(false);
    }
  });

  it('keeps three.js out of the model and worker-independent physics', () => {
    const modelDir = join(process.cwd(), 'src', 'model');
    let names: string[] = [];
    try {
      names = readdirSync(modelDir).filter((n) => n.endsWith('.ts'));
    } catch {
      names = [];
    }
    for (const n of names) {
      const text = readFileSync(join(modelDir, n), 'utf8');
      expect(/from\s+['"]three/.test(text), `src/model/${n} imports three`).toBe(false);
    }
  });
});
