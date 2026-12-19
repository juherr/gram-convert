import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { buildInventory } from '../../packages/wordpress/src/inventory.js';
import { fr } from '../../packages/import-core/src/language/fr/index.js';
import { siteConventions } from '../../packages/wordpress/src/site/conventions.js';
import { parseWxr } from '../../packages/wordpress/src/wxr/parse.js';
import { normaliseCommenterName, toPublishable } from '../../packages/wordpress/src/wxr/privacy.js';
import { countEmailLike, countIpv4, countIpv6, countPresent } from '../support/leaks.js';

// Opt-in: a real export may hold private data. It is only read; assertions use counts so that a
// failure never prints its content.
const exportPath = process.env['WP2GRAM_WXR'];

describe.skipIf(!exportPath)('real WXR export', () => {
  it('produces a publishable view without private data', () => {
    const raw = parseWxr(readFileSync(exportPath ?? '', 'utf8'));
    const view = toPublishable(raw);

    const rawComments = raw.items.flatMap((i) => i.comments);
    const pubComments = view.items.flatMap((i) => i.comments);
    const counts = {
      items: view.items.length,
      authors: view.authors.length,
      comments: pubComments.length,
      pseudonyms: new Set(pubComments.map((c) => c.pseudonym)).size,
      droppedMetaKeys: new Set(view.items.flatMap((i) => i.droppedMetaKeys)).size,
    };
    console.log('real export counts', JSON.stringify(counts));
    expect(counts.items, 'items').toBeGreaterThan(0);
    expect(counts.authors, 'authors').toBeGreaterThan(0);
    expect(counts.comments, 'comments').toBeGreaterThan(0);
    expect(counts.pseudonyms, 'pseudonyms').toBeGreaterThan(0);

    const serialized = JSON.stringify({
      ...view,
      items: view.items.map(({ contentHtml: _content, excerptHtml: _excerpt, ...rest }) => rest),
    });
    expect(countEmailLike(serialized), 'e-mail-like strings').toBe(0);
    expect(countIpv4(serialized), 'IPv4 addresses').toBe(0);
    expect(countIpv6(serialized), 'IPv6 addresses').toBe(0);

    const rawEmails = [...raw.authors.map((a) => a.email), ...rawComments.map((c) => c.authorEmail)];
    const rawIps = rawComments.map((c) => c.authorIp);
    expect(countPresent(serialized, rawEmails), 'raw e-mails').toBe(0);
    expect(countPresent(serialized, rawIps), 'raw IP addresses').toBe(0);

    const pseudonymShape = /^commenter-(?:\d+|[0-9a-f]{8})$/;
    expect(pubComments.filter((c) => !pseudonymShape.test(c.pseudonym)).length, 'malformed pseudonyms').toBe(0);
    const rawNames = new Set(rawComments.map((c) => normaliseCommenterName(c.authorName)).filter((n) => n !== ''));
    expect(
      pubComments.filter((c) => rawNames.has(normaliseCommenterName(c.pseudonym))).length,
      'raw commenter names in pseudonyms',
    ).toBe(0);
  });

  it('builds an inventory of the export', () => {
    const inventory = buildInventory(parseWxr(readFileSync(exportPath ?? '', 'utf8')), siteConventions(fr));

    // Counts only: the inventory lists slugs and links, which are not printed.
    const counts = {
      publishedPosts: inventory.publishedPosts.count,
      ingredientLines: inventory.publishedPosts.ingredientLines,
      postsWithoutGroup: inventory.publishedPosts.postsWithoutGroup.length,
      permalinksMatching: inventory.permalinks.publishedMatchingRootSlug,
      permalinksOther: inventory.permalinks.publishedOther.length,
    };
    console.log('real export inventory counts', JSON.stringify(counts));
    expect(counts.publishedPosts, 'published posts').toBeGreaterThan(0);
    expect(counts.ingredientLines, 'ingredient lines').toBeGreaterThan(0);
    // The expected permalink is the site's convention (`/%postname%/` by default), so how many
    // match depends on the site: a site with another permalink structure matches none. What
    // holds on any site is that every published post is on one side of the comparison.
    expect(counts.permalinksMatching + counts.permalinksOther, 'published posts compared with their permalink').toBe(counts.publishedPosts);
  });
});
