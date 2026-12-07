/**
 * `inventory`: the content-free statistics of a WXR export. It reads the raw document, since its
 * output is counts, public slugs and public permalinks only, plus category names whose e-mail
 * addresses `buildInventory` redacts.
 */
import { readFile } from 'node:fs/promises';

import { buildInventory } from '../extract/inventory.js';
import type { Inventory } from '../extract/inventory.js';
import type { SiteConventions } from '../site/conventions.js';
import { parseWxr } from '../wxr/parse.js';

export async function inventory(wxrPath: string, conventions: SiteConventions): Promise<Inventory> {
  return buildInventory(parseWxr(await readFile(wxrPath, 'utf8')), conventions);
}
