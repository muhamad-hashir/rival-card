// src/__tests__/typography.test.ts - Keeps every screen on the central typography tokens
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(process.cwd(), 'src');
const files = (fs.readdirSync(SRC, { recursive: true }) as string[])
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => ({ name: f, source: fs.readFileSync(path.join(SRC, f), 'utf8') }));

describe('Central typography tokens', () => {
  test('App.tsx loads the shared font assets', () => {
    const app = fs.readFileSync(path.resolve(process.cwd(), 'App.tsx'), 'utf8');
    assert.ok(app.includes('...FONT_ASSETS'));
  });

  test('no component hard-codes a game font or adds fontWeight next to a token', () => {
    for (const { name, source } of files) {
      assert.ok(!/Fredoka|LilitaOne_|Nunito_/.test(source), `${name} must use styles/typography tokens`);
      for (const [, style, body] of source.matchAll(/\n {2}(\w+): \{\n([\s\S]*?)\n {2}\},/g)) {
        if (/\.\.\.FONT_/.test(body)) {
          assert.ok(!/fontWeight|fontStyle/.test(body), `${name} ${style}: synthetic bold smears the font`);
        }
      }
    }
  });
});
