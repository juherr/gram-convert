import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { main } from '../../../packages/wordpress/src/cli/main.js';
import { REDACTED_EMAIL } from '../../../packages/wordpress/src/wxr/privacy.js';
import { countEmailLike, countPresent, decodeHtml } from '../../support/leaks.js';

const wxrPath = fileURLToPath(new URL('../../fixtures/wxr/corpus.xml', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

let root: string;
let out: string;
let stdout: string;
let stderr: string;

const io = {
  stdout: (s: string) => {
    stdout += s;
  },
  stderr: (s: string) => {
    stderr += s;
  },
};

const run = (...argv: string[]) => main(argv, io);

/** Every file below `dir`, relative path → SHA-256; empty when `dir` is absent. */
async function snapshot(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = createHash('sha256').update(await readFile(path)).digest('hex');
  }
  return files;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'wp2gram-main-'));
  out = join(root, 'corpus');
  stdout = '';
  stderr = '';
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const reset = () => {
  stdout = '';
  stderr = '';
};

describe('main: inventory', () => {
  it('prints the inventory of the export as indented JSON on stdout', async () => {
    expect(await run('inventory', wxrPath)).toBe(0);

    expect(stderr).toBe('');
    expect(stdout.endsWith('}\n')).toBe(true);
    expect(stdout).toContain('\n  "site": {');
    const inventory = JSON.parse(stdout);
    expect(inventory.itemsByTypeAndStatus['post/publish']).toBe(6);
    expect(inventory.itemsByTypeAndStatus['page/publish']).toBe(1);
    expect(inventory.publishedPosts.count).toBe(6);
  });

  it('reads the conventions from a config file', async () => {
    const config = join(root, 'site-fenugrec.json');
    await writeFile(config, JSON.stringify({ language: 'fr', excludedSlugs: ['brouillon-vitrine-fenugrec'] }));

    expect(await run('inventory', wxrPath, '--config', config)).toBe(0);
    expect(JSON.parse(stdout).publishedPosts.count).toBe(6);
  });

  it('prints category names without their e-mail addresses, plain or entity-encoded', async () => {
    const fixture = fileURLToPath(new URL('../../fixtures/wxr/inventory-categories.xml', import.meta.url));
    const addresses = ['plain', 'decimal', 'hex', 'named'].map((label) => `basil.${label}@example.test`);

    expect(await run('inventory', fixture)).toBe(0);

    expect(stderr).toBe('');
    expect(countPresent(stdout, addresses), 'category addresses').toBe(0);
    expect(countEmailLike(stdout), 'e-mail-like strings').toBe(0);
    const names = JSON.parse(stdout).categories.map((c: { name: string }) => c.name);
    expect(names).toEqual([
      `Write to ${REDACTED_EMAIL} today`,
      `Ask ${REDACTED_EMAIL}`,
      `Ask ${REDACTED_EMAIL}`,
      `Ask ${REDACTED_EMAIL}`,
      'Soups &amp; stews &#64; home',
      'Soups & stews',
    ]);
  });

  it('refuses a migrate-only option with exit code 2 and a usage line', async () => {
    expect(await run('inventory', wxrPath, '--out', out)).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toContain('Usage: wp2gram');
  });
});

describe('main: migrate', () => {
  it('prints one status and one path per item, then the totals, in a dry run, and writes nothing', async () => {
    expect(await run('migrate', wxrPath, '--out', out, '--dry-run')).toBe(0);

    expect(stderr).toBe('');
    expect(stdout).toBe(
      [
        'new\trecipes/tuiles-sumac.gram',
        'new\tarticles/marche-panais-givre.md',
        'new\tpages/atelier-yuzu.md',
        'new\tarticles/brouillon-vitrine-fenugrec.md',
        'new\trecipes/chutney-yuzu-fenugrec.gram',
        'new\trecipes/chutney-yuzu-fenugrec-518.gram',
        '',
        'items: 6',
        'kind:recipe: 3',
        'kind:article: 2',
        'kind:page: 1',
        'status:new: 6',
        'status:updated: 0',
        'status:unchanged: 0',
        'status:kept (manual): 0',
        'status:kept (unrecorded): 0',
        'toolchain:failed: 0',
        'faithfulness:failed: 0',
        'errors: 0',
        'orphaned: 0',
        'emails:redacted: 0',
        '',
        'Dry run: nothing written.',
        '',
      ].join('\n'),
    );
    expect(stdout).not.toContain('Tuiles pourpres');
    await expect(stat(out)).rejects.toThrow();
  });

  it('writes the corpus and prints the totals and the reports location', async () => {
    expect(await run('migrate', wxrPath, '--out', out)).toBe(0);

    expect(stderr).toBe('');
    expect(stdout).toContain('status:new: 6\n');
    expect(stdout).toContain(`Reports: ${join(out, 'reports', 'migration.json')}, ${join(out, 'reports', 'migration.md')}\n`);
    expect(stdout).not.toContain('\trecipes/');
    await stat(join(out, 'recipes', 'tuiles-sumac.gram'));
    await stat(join(out, 'reports', 'migration.json'));
  });

  it('writes no double-encoded address of a title or a term name to the corpus or the reports', async () => {
    const xml = (await readFile(wxrPath, 'utf8'))
      .replace('Tuiles pourpres au sumac du mardi', 'Tuiles someone&amp;#64;example.invalid')
      .replace('"tuiles-biscuits"><![CDATA[Tuiles et biscuits]]>', '"tuiles-biscuits"><![CDATA[Ask someone&amp;#x40;example.invalid]]>')
      .replace('"sumac"><![CDATA[sumac]]>', '"sumac"><![CDATA[someone&amp;commat;example.invalid]]>');
    const encoded = join(root, 'encoded.xml');
    await writeFile(encoded, xml);

    expect(await run('migrate', encoded, '--out', out)).toBe(0);

    const written: string[] = [];
    for (const entry of await readdir(out, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) written.push(await readFile(join(entry.parentPath, entry.name), 'utf8'));
    }
    expect(written.some((text) => text.includes(REDACTED_EMAIL)), 'a redacted address').toBe(true);
    for (const text of written) {
      expect(countPresent(text, ['someone']), 'address local part').toBe(0);
      expect(countEmailLike(decodeHtml(decodeHtml(text))), 'e-mail-like strings').toBe(0);
    }
    expect(stdout).toContain('emails:redacted: 3\n');
  });

  it('writes no address whose dot is entity-encoded to the corpus, the reports or the inventory', async () => {
    const xml = (await readFile(wxrPath, 'utf8'))
      .replace('Tuiles pourpres au sumac du mardi', 'Tuiles someone&amp;#64;example&amp;period;invalid')
      .replace('"tuiles-biscuits"><![CDATA[Tuiles et biscuits]]>', '"tuiles-biscuits"><![CDATA[Ask someone@example&period;invalid]]>')
      .replace('"sumac"><![CDATA[sumac]]>', '"sumac"><![CDATA[first&amp;#46;last&amp;commat;example&amp;#x2e;invalid]]>')
      .replace('<wp:cat_name><![CDATA[Chutneys aigres]]>', '<wp:cat_name><![CDATA[Ask someone&#64;example&#x2E;invalid]]>');
    const encoded = join(root, 'encoded.xml');
    await writeFile(encoded, xml);

    expect(await run('migrate', encoded, '--out', out)).toBe(0);
    const migrated = stdout;
    reset();
    expect(await run('inventory', encoded)).toBe(0);

    const written: string[] = [stdout];
    for (const entry of await readdir(out, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) written.push(await readFile(join(entry.parentPath, entry.name), 'utf8'));
    }
    expect(written.some((text) => text.includes(REDACTED_EMAIL)), 'a redacted address').toBe(true);
    expect(stdout, 'inventory category redacted').toContain(`Ask ${REDACTED_EMAIL}`);
    for (const text of written) {
      expect(countPresent(text, ['someone', 'first', 'last&']), 'address parts').toBe(0);
      expect(countEmailLike(decodeHtml(decodeHtml(decodeHtml(text)))), 'e-mail-like strings').toBe(0);
    }
    expect(migrated).toContain('emails:redacted: 3\n');
  });

  it('applies every repeated --regenerate', async () => {
    await run('migrate', wxrPath, '--out', out);
    const gram = join(out, 'recipes', 'tuiles-sumac.gram');
    await writeFile(gram, 'retouché au fenugrec\n');
    await writeFile(join(out, 'pages', 'atelier-yuzu.md'), 'retouché au yuzu confit\n');
    reset();

    expect(await run('migrate', wxrPath, '--out', out, '--dry-run', '--regenerate', '510', '--regenerate', 'atelier-yuzu')).toBe(
      0,
    );
    expect(stdout).toContain('updated\trecipes/tuiles-sumac.gram\n');
    expect(stdout).toContain('updated\tpages/atelier-yuzu.md\n');
  });

  it('completes with exit code 0 when an item has faithfulness errors', async () => {
    await run('migrate', wxrPath, '--out', out);
    const gram = join(out, 'recipes', 'tuiles-sumac.gram');
    // A hand edit that contradicts the source quantity of an ingredient.
    await writeFile(gram, (await readFile(gram, 'utf8')).replace('{37 g}', '{73 g}'));
    reset();

    expect(await run('migrate', wxrPath, '--out', out)).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toContain('faithfulness:failed: 1\n');
  });

  it('excludes items whose slug is unsafe as a file name, writes the others and nothing outside the output, with exit code 0', async () => {
    const slugs: [string, string][] = [
      ['tuiles-sumac', '../../evasion-sumac'],
      ['marche-panais-givre', '/tmp/evasion-panais'],
      ['atelier-yuzu', '..'],
    ];
    let xml = await readFile(wxrPath, 'utf8');
    for (const [safe, unsafe] of slugs) {
      const from = `<wp:post_name><![CDATA[${safe}]]></wp:post_name>`;
      expect(xml).toContain(from);
      xml = xml.replace(from, `<wp:post_name><![CDATA[${unsafe}]]></wp:post_name>`);
    }
    const unsafeWxr = join(root, 'evasion-sumac.xml');
    await writeFile(unsafeWxr, xml);
    const nestedOut = join(root, 'atelier', 'yuzu', 'corpus');

    // An excluded item named by --regenerate is ignored like an unknown one.
    expect(await run('migrate', unsafeWxr, '--out', nestedOut, '--regenerate', '510')).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toContain('diagnostic:unsafe-slug: 3\n');

    const outside = Object.keys(await snapshot(root)).filter((p) => p !== 'evasion-sumac.xml' && !p.startsWith('atelier/yuzu/corpus/'));
    expect(outside).toEqual([]);
    const written = Object.keys(await snapshot(nestedOut));
    expect(written).toContain('recipes/chutney-yuzu-fenugrec.gram');
    expect(written).toContain('recipes/chutney-yuzu-fenugrec-518.gram');
    expect(written.filter((p) => /evasion|tuiles-sumac\.|marche-panais|atelier-yuzu/.test(p))).toEqual([]);

    const report = JSON.parse(await readFile(join(nestedOut, 'reports', 'migration.json'), 'utf8'));
    expect(report.excluded.unsafeSlugs).toBe(3);
    expect(report.diagnostics).toEqual([
      { wpId: 510, code: 'unsafe-slug' },
      { wpId: 511, code: 'unsafe-slug' },
      { wpId: 512, code: 'unsafe-slug' },
    ]);
    expect(report.items.map((i: { wpId: number }) => i.wpId)).toEqual([516, 517, 518]);
    const manifest = await readFile(join(nestedOut, 'manifest.json'), 'utf8');
    const urlMap = await readFile(join(nestedOut, 'url-map.json'), 'utf8');
    for (const text of [manifest, urlMap, await readFile(join(nestedOut, 'reports', 'migration.md'), 'utf8')]) {
      expect(text).not.toContain('evasion');
    }
    expect(await readFile(join(nestedOut, 'reports', 'migration.md'), 'utf8')).toContain('| unsafe-slug | 3 |');
  });
});

describe('main: usage errors exit with code 2', () => {
  const cases: [string, string[]][] = [
    ['no command', []],
    ['an unknown command', ['transmute', wxrPath]],
    ['an unknown option', ['migrate', wxrPath, '--out', 'x', '--sumac']],
    ['a missing --out', ['migrate', wxrPath]],
    ['a missing positional', ['migrate', '--out', 'x']],
    ['a second positional', ['inventory', wxrPath, wxrPath]],
    ['an option without its value', ['migrate', wxrPath, '--out']],
  ];
  for (const [name, argv] of cases) {
    it(`on ${name}`, async () => {
      expect(await run(...argv)).toBe(2);
      expect(stdout).toBe('');
      expect(stderr).toContain('Usage: wp2gram');
    });
  }
});

describe('main: input errors exit with code 1', () => {
  const expectFailure = async (code: number, fragment: string) => {
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain(fragment);
    expect(stderr).not.toMatch(/\n\s+at /);
    expect(stderr).not.toContain('Usage: wp2gram');
  };

  it('on an unreadable WXR', async () => {
    const missing = join(root, 'absent-panais.xml');
    await expectFailure(await run('migrate', missing, '--out', out), missing);
    reset();
    await expectFailure(await run('inventory', missing), missing);
  });

  it('on an export that is not a WXR', async () => {
    const notWxr = join(root, 'panais-sans-canal.xml');
    await writeFile(notWxr, '<rss><channel></channel></rss>');
    await expectFailure(await run('migrate', notWxr, '--out', out), 'not a WXR export');
    await expect(stat(out)).rejects.toThrow();
  });

  it('on an export that declares a DOCTYPE', async () => {
    const dtd = join(root, 'sumac-dtd.xml');
    await writeFile(dtd, '<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY yuzu "zeste">]><rss><channel></channel></rss>');
    await expectFailure(await run('migrate', dtd, '--out', out), 'DOCTYPE');
    await expect(stat(out)).rejects.toThrow();
  });

  it('on a config file that does not parse as JSON', async () => {
    const config = join(root, 'tronque-yuzu.json');
    await writeFile(config, '{ "language": "fr",');
    await expectFailure(await run('migrate', wxrPath, '--out', out, '--config', config), 'config: ');
    reset();
    await expectFailure(await run('inventory', wxrPath, '--config', config), 'config: ');
  });

  it('on a config file with an invalid shape', async () => {
    const config = join(root, 'cle-fenugrec.json');
    await writeFile(config, JSON.stringify({ language: 'fr', saveurDuJour: 'tahini' }));
    await expectFailure(await run('migrate', wxrPath, '--out', out, '--config', config), 'config: unknown key "saveurDuJour"');
  });

  it('on an absent config file', async () => {
    const config = join(root, 'absent-sumac.json');
    await expectFailure(await run('inventory', wxrPath, '--config', config), config);
  });

  it('on a corrupted manifest, modifying nothing', async () => {
    await run('migrate', wxrPath, '--out', out);
    await writeFile(join(out, 'manifest.json'), '{ "version": 1, "items": [');
    await writeFile(join(out, 'recipes', 'tuiles-sumac.gram'), 'retouché au panais\n');
    const before = await snapshot(out);
    reset();

    await expectFailure(await run('migrate', wxrPath, '--out', out), 'manifest');
    expect(await snapshot(out)).toEqual(before);
  });
});

describe('main: direct execution', () => {
  it('runs as a script under tsx, on the sources, and exits with the code of main', () => {
    const tsx = join(repoRoot, 'node_modules', '.bin', 'tsx');
    const script = join(repoRoot, 'packages', 'wordpress', 'src', 'cli', 'main.ts');

    const ok = spawnSync(tsx, ['--conditions=source', script, 'inventory', wxrPath], { encoding: 'utf8' });
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout).publishedPosts.count).toBe(6);

    const usage = spawnSync(tsx, ['--conditions=source', script, 'transmute'], { encoding: 'utf8' });
    expect(usage.status).toBe(2);
    expect(usage.stderr).toContain('Usage: wp2gram');
  }, 30_000);
});
