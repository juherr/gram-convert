import { describe, expect, it } from 'vitest';

import { decodeHtmlEntities } from '../../../packages/wordpress/src/wxr/entities.js';
import { decodeHtml } from '../../support/leaks.js';

describe('decodeHtmlEntities', () => {
  it('decodes the predefined XML entities', () => {
    expect(decodeHtmlEntities('&lt;b&gt; &amp; &quot;x&quot; &apos;y&apos;')).toBe(`<b> & "x" 'y'`);
  });

  it('decodes decimal and hexadecimal character references', () => {
    expect(decodeHtmlEntities('&#233;t&#xE9; &#X2013;')).toBe('été –');
  });

  it('replaces null and out-of-range character references as HTML5 does', () => {
    expect(decodeHtmlEntities('&#0; &#x110000;')).toBe('� �');
  });

  it('decodes the HTML5 references of an e-mail address, named, decimal and hexadecimal', () => {
    expect(decodeHtmlEntities('cook&commat;example&period;test')).toBe('cook@example.test');
    expect(decodeHtmlEntities('cook&#64;example.test cook&#x40;example.test')).toBe(
      'cook@example.test cook@example.test',
    );
  });

  it('decodes once: a double-encoded reference stays a literal reference', () => {
    expect(decodeHtmlEntities('cook&amp;#64;example.test')).toBe('cook&#64;example.test');
    expect(decodeHtmlEntities('cook&amp;commat;example.test')).toBe('cook&commat;example.test');
  });

  it('decodes references only, keeping text that looks like markup', () => {
    expect(decodeHtmlEntities('Tarte <maison> & co')).toBe('Tarte <maison> & co');
    expect(decodeHtmlEntities('<b>Tarte</b> &lt;i&gt;')).toBe('<b>Tarte</b> <i>');
  });

  it('keeps unrelated references and non-ASCII text', () => {
    expect(decodeHtmlEntities('cr&egrave;me &eacute;t&eacute; l&rsquo;&oelig;uf œuf 🍋')).toBe(
      'crème été l’œuf œuf 🍋',
    );
  });

  it('reads legacy references without a semicolon as HTML text content does', () => {
    expect(decodeHtmlEntities('&copy 2024')).toBe('© 2024');
    expect(decodeHtmlEntities('AT&Tcopy')).toBe('AT&Tcopy');
    expect(decodeHtmlEntities('Fish &chips')).toBe('Fish &chips');
    expect(decodeHtmlEntities('Tips &notes')).toBe('Tips ¬es');
  });

  it('decodes as parse5 does for body text, so titles and bodies agree', () => {
    const samples = [
      'cook&commat;example&period;test',
      'cook&#64;example.test &#x40; &amp;#64; &amp;commat;',
      '&copy 2024, AT&Tcopy, Fish &chips, Tips &notes, &amp &lt',
      'Tarte <maison> & co &#0; &#x80; &#x110000; &unknown;',
      '&eacute;&rsquo;&NotEqualTilde; &frac12;',
    ];
    for (const sample of samples) expect(decodeHtmlEntities(sample)).toBe(decodeHtml(sample));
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

  it('distinguishes upper- and lowercase names', () => {
    expect(decodeHtmlEntities('&Eacute;cole, &eacute;t&eacute;')).toBe('École, été');
    expect(decodeHtmlEntities('&OElig;uf &oelig;uf &Scaron; &scaron; &Dagger; &dagger;')).toBe(
      'Œuf œuf Š š ‡ †',
    );
  });

  it('decodes only the names HTML5 defines, uppercase ones included', () => {
    expect(decodeHtmlEntities('&AMP; &NBSP;')).toBe('& &NBSP;');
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
