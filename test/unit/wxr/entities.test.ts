import { describe, expect, it } from 'vitest';

import { decodeHtmlEntities } from '../../../src/wxr/entities.js';

describe('decodeHtmlEntities', () => {
  it('decodes the predefined XML entities', () => {
    expect(decodeHtmlEntities('&lt;b&gt; &amp; &quot;x&quot; &apos;y&apos;')).toBe(`<b> & "x" 'y'`);
  });

  it('decodes decimal and hexadecimal character references', () => {
    expect(decodeHtmlEntities('&#233;t&#xE9; &#X2013;')).toBe('été –');
  });

  it('keeps out-of-range character references verbatim', () => {
    expect(decodeHtmlEntities('&#0; &#x110000;')).toBe('&#0; &#x110000;');
  });

  it('decodes entity names that contain digits', () => {
    expect(decodeHtmlEntities('&frac12; cup, 2 m&sup2;, &frac14; &frac34; &sup1; &sup3;')).toBe(
      '½ cup, 2 m², ¼ ¾ ¹ ³',
    );
  });

  it('covers the whole HTML 4 Latin-1 range', () => {
    expect(decodeHtmlEntities('&nbsp;')).toBe(' ');
    expect(decodeHtmlEntities('&iexcl;&cent;&pound;&copy;&reg;&deg;&plusmn;&micro;&middot;')).toBe(
      '¡¢£©®°±µ·',
    );
    expect(decodeHtmlEntities('&laquo;&raquo;&iquest;&times;&divide;&szlig;')).toBe('«»¿×÷ß');
    expect(decodeHtmlEntities('&Agrave;&AElig;&Ccedil;&ETH;&Oslash;&THORN;&Yacute;')).toBe('ÀÆÇÐØÞÝ');
    expect(decodeHtmlEntities('&agrave;&aelig;&ccedil;&eth;&oslash;&thorn;&yacute;&yuml;')).toBe(
      'àæçðøþýÿ',
    );
  });

  it('distinguishes upper- and lowercase names by looking up the exact name first', () => {
    expect(decodeHtmlEntities('&Eacute;cole, &eacute;t&eacute;')).toBe('École, été');
    expect(decodeHtmlEntities('&OElig;uf &oelig;uf &Scaron; &scaron; &Dagger; &dagger;')).toBe(
      'Œuf œuf Š š ‡ †',
    );
  });

  it('falls back to the lowercase name when the exact one is unknown', () => {
    expect(decodeHtmlEntities('&AMP; &NBSP;')).toBe('&  ');
  });

  it('decodes common typographic entities', () => {
    expect(
      decodeHtmlEntities(
        '&euro;&trade;&bull;&sbquo;&bdquo;&lsaquo;&rsaquo;&permil;&minus;&thinsp;&ensp;&emsp;&hellip;&ndash;&mdash;&lsquo;&rsquo;&ldquo;&rdquo;',
      ),
    ).toBe('€™•‚„‹›‰−   …–—‘’“”');
  });

  it('keeps unknown named entities verbatim', () => {
    expect(decodeHtmlEntities('&unknown; &foo2; & alone')).toBe('&unknown; &foo2; & alone');
  });
});
