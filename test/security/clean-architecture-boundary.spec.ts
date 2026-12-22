import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.endsWith('.ts')) {
      results.push(full);
    }
  }
  return results;
}

describe('Clean Architecture — Frontières strictes', () => {
  const forbiddenImports = ['@nestjs/', '@supabase/'];

  for (const layer of ['domain', 'application']) {
    it(`src/${layer} ne contient aucun import NestJS ni Supabase`, () => {
      const files = collectTsFiles(join(process.cwd(), 'src', layer));
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const content = readFileSync(file, 'utf8');
        for (const forbidden of forbiddenImports) {
          expect(
            content,
            `Import interdit "${forbidden}" trouvé dans ${file}`,
          ).not.toContain(forbidden);
        }
      }
    });
  }
});
