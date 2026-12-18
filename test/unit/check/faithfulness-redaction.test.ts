import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkFaithfulness } from '../../../src/import/text/faithfulness.js';
import type { ImageResolver } from '../../../src/import/text/generate.js';
import { postMetaOf } from '../../../src/wordpress/post-meta.js';
import { runToolchain } from '../../../src/core/toolchain.js';
import { fr } from '../../../src/import/core/language/fr/index.js';
import { siteConventions } from '../../../src/wordpress/site/conventions.js';
import { parseWxr } from '../../../src/wordpress/wxr/parse.js';
import { REDACTED_EMAIL, toPublishable } from '../../../src/wordpress/wxr/privacy.js';
import type { WxrDocument } from '../../../src/wordpress/wxr/types.js';
import { countEmailLike } from '../../support/leaks.js';
import { htmlToLines } from '../../../src/import/html/lines.js';
import { wordpressDraft } from '../../../src/wordpress/post-meta.js';

const minimal = readFileSync(new URL('../../fixtures/wxr/minimal.xml', import.meta.url), 'utf8');
const recipeHtml = readFileSync(new URL('../../fixtures/html/recipe-simple.html', import.meta.url), 'utf8');

const resolveImage: ImageResolver = () => null;
const conventions = siteConventions(fr);

/** recipe-simple with an address in its introduction and in a step, one of them a mailto link. */
const withAddresses = recipeHtml
  .replace(
    'Un velouté de panais au yuzu',
    'Questions : <a href="mailto:chef@example.test">chef@example.test</a>.\nUn velouté de panais au yuzu',
  )
  .replace('Couvrez d’eau', 'Écrivez à chef@example.test si besoin. Couvrez d’eau');

describe('checkFaithfulness on a recipe whose source holds an e-mail address', () => {
  const doc = parseWxr(minimal);
  const [first] = doc.items;
  if (!first) throw new Error('fixture has no item');
  const raw: WxrDocument = { ...doc, items: [{ ...first, contentHtml: withAddresses }] };
  const view = toPublishable(raw);
  const item = view.items[0]!;
  const draft = wordpressDraft(htmlToLines(item.contentHtml), postMetaOf(item, view), { conventions, resolveImage });

  it('redacts the addresses before the draft is generated', () => {
    expect(withAddresses).not.toBe(recipeHtml);
    expect(item.redactedEmails).toBe(3);
    expect(countEmailLike(draft.gram + draft.article + JSON.stringify(draft.review))).toBe(0);
    expect(draft.gram + draft.article).toContain(REDACTED_EMAIL);
  });

  it('reports no faithfulness error: both sides derive from the publishable view', () => {
    expect(runToolchain(draft.gram).parseError).toBeNull();
    const report = checkFaithfulness(
      { lines: htmlToLines(item.contentHtml), gramSource: draft.gram, articleMarkdown: draft.article, review: draft.review },
      { pack: fr, resolveImage },
    );
    expect(report.errors).toEqual([]);
  });
});
