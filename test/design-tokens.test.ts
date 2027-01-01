import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import tokens from '../design/tokens.json';
import { fluid, themeCss } from '../scripts/theme.js';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Evaluates clamp(MINrem, Arem + Bvw, MAXrem) at a viewport width, in px. */
function resolveAt(value: string, width: number): number {
  const fixed = /^([\d.]+)rem$/.exec(value);
  if (fixed) return Number(fixed[1]) * 16;
  const match = /^clamp\(([\d.]+)rem, (-?[\d.]+)rem \+ ([\d.]+)vw, ([\d.]+)rem\)$/.exec(value);
  if (!match) throw new Error(`unexpected value ${value}`);
  const [min, intercept, slope, max] = match.slice(1).map(Number) as [number, number, number, number];
  return Math.min(max * 16, Math.max(min * 16, intercept * 16 + (slope * width) / 100));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe('fluid type', () => {
  it('lands exactly on the phone and desktop sizes', () => {
    for (const [name, step] of Object.entries(tokens.text)) {
      const value = fluid(step.phone, step.desktop, tokens.viewport);
      expect(resolveAt(value, tokens.viewport.phone), name).toBeCloseTo(step.phone, 1);
      expect(resolveAt(value, tokens.viewport.desktop), name).toBeCloseTo(step.desktop, 1);
    }
  });

  it('writes every colour token into the theme', () => {
    const css = themeCss(tokens);
    for (const [name, value] of Object.entries(tokens.color)) expect(css).toContain(`--color-${name}: ${value};`);
  });
});

describe('colour contrast (WCAG 2.2 AA)', () => {
  const c = tokens.color;
  it.each([
    ['fg on ground', c.fg, c.ground, 4.5],
    ['fg-muted on ground', c['fg-muted'], c.ground, 4.5],
    ['fg-subtle on ground', c['fg-subtle'], c.ground, 4.5],
    ['fg-muted on surface', c['fg-muted'], c.surface, 4.5],
    ['fg-subtle on surface', c['fg-subtle'], c.surface, 4.5],
    ['fg-subtle on raised', c['fg-subtle'], c.raised, 4.5],
    ['ground on fg (primary button)', c.ground, c.fg, 4.5],
    ['ground on fg-hover (primary button hover)', c.ground, c['fg-hover'], 4.5],
    ['signal on ground', c.signal, c.ground, 4.5],
    ['signal on surface (email label)', c.signal, c.surface, 4.5],
    ['success on success-ground', c.success, c['success-ground'], 4.5],
    ['danger on danger-ground', c.danger, c['danger-ground'], 4.5],
    ['danger on ground (field errors)', c.danger, c.ground, 4.5],
    ['control border on ground', c.control, c.ground, 3],
  ])('%s', (_name, text, background, minimum) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(minimum);
  });
});

describe('built assets', () => {
  const outdir = mkdtempSync(join(tmpdir(), 'site-build-'));
  afterAll(() => {
    rmSync(outdir, { recursive: true, force: true });
  });

  it('match a fresh build, so public/assets is never stale', () => {
    execFileSync(process.execPath, [join(root, 'scripts/build-site.js'), '--outdir', outdir], { cwd: root, stdio: 'pipe' });
    for (const file of ['site.css', 'index.js', 'launches.js']) {
      expect(readFileSync(join(outdir, file), 'utf8'), `public/assets/${file} is stale: run npm run build`).toBe(
        readFileSync(join(root, 'public/assets', file), 'utf8'),
      );
    }
  }, 60_000);
});
