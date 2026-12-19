import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { htmlToLines } from '../../../packages/import-html/src/lines.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/html/${name}`, import.meta.url), 'utf8');

const uploads = 'https://example.test/wp-content/uploads';

describe('htmlToLines on a classic-editor post', () => {
  const lines = htmlToLines(fixture('classic.html'));

  it('ends a line on each newline and <br>, decoding entities and non-breaking spaces', () => {
    expect(lines.map((l) => l.text)).toEqual([
      'Ingredients :',
      '200 g flour',
      '2 eggs',
      'a pinch of salt',
      'Method',
      'Mix the flour and the eggs.',
      'Rest for 10 minutes.',
      'Bake at 180°C.',
      '',
      'See also the lemon',
      'tart and enjoy.',
    ]);
  });

  it('numbers paragraphs separated by a blank line', () => {
    expect(lines.map((l) => l.paragraph)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2]);
  });

  it('keeps only the marks that cover every non-blank character of a line', () => {
    expect(lines.map((l) => l.marks)).toEqual([
      ['strong'],
      [],
      [],
      [],
      ['underline'],
      [],
      ['em'],
      [],
      [],
      [],
      [],
    ]);
  });

  it('collects a linked image with its full-size target and alt text', () => {
    expect(lines[8]).toMatchObject({
      text: '',
      images: [
        {
          src: `${uploads}/2020/01/plain-cake-300x200.jpg`,
          alt: 'A plain cake',
          href: `${uploads}/2020/01/plain-cake.jpg`,
        },
      ],
      links: [],
    });
  });

  it('splits a link broken by a newline into one link per line', () => {
    expect(lines[9]?.links).toEqual([{ href: 'https://example.test/lemon-tart/', text: 'the lemon' }]);
    expect(lines[10]?.links).toEqual([{ href: 'https://example.test/lemon-tart/', text: 'tart' }]);
  });
});

describe('htmlToLines on a block-editor post', () => {
  const lines = htmlToLines(fixture('block.html'));

  it('ignores block comments and scripts and ends a line on each block element', () => {
    expect(lines.map((l) => l.text)).toEqual([
      'Ingredients',
      '3 apples',
      '50 g butter',
      'Method',
      'Peel the apples.',
      'Bake for 30 minutes.',
      'First line of a paragraph.',
      'Second line of the same paragraph.',
      '',
      'Serve warm with vanilla custard.',
    ]);
  });

  it('gives each block its own paragraph and keeps <br> lines in the same one', () => {
    expect(lines.map((l) => l.paragraph)).toEqual([0, 1, 2, 3, 4, 5, 6, 6, 7, 8]);
  });

  it('records marks on headings and list items only when they cover the whole line', () => {
    expect(lines[0]?.marks).toEqual([]);
    expect(lines[2]?.marks).toEqual([]);
    expect(lines[3]?.marks).toEqual(['em']);
    expect(lines[9]?.marks).toEqual([]);
  });

  it('collects an unlinked image block with a null target', () => {
    expect(lines[8]?.images).toEqual([
      { src: `${uploads}/2021/03/baked-apples-1024x768.jpg`, alt: 'Baked apples', href: null },
    ]);
  });

  it('collects inline links with their text', () => {
    expect(lines[9]?.links).toEqual([{ href: 'https://example.test/vanilla-custard/', text: 'vanilla custard' }]);
  });

  it('marks the lines of <ul> and <ol> items as list items, and only those', () => {
    expect(lines.map((l) => l.listItem)).toEqual([false, true, true, false, true, true, false, false, false, false]);
  });
});

describe('htmlToLines list items', () => {
  it('marks each <li> line as a list item and keeps its text unchanged', () => {
    const lines = htmlToLines('<ul><li>200 g de farine</li><li>1 œuf</li></ul>');
    expect(lines.map((l) => [l.text, l.listItem])).toEqual([
      ['200 g de farine', true],
      ['1 œuf', true],
    ]);
  });

  it('does not mark a paragraph or a typed bullet as a list item', () => {
    const lines = htmlToLines('<p>200 g de farine</p>\n- 1 œuf');
    expect(lines.map((l) => [l.text, l.listItem])).toEqual([
      ['200 g de farine', false],
      ['- 1 œuf', false],
    ]);
  });

  it('marks every line of a multi-line item, a nested list and nothing after the list', () => {
    const lines = htmlToLines('<ul><li>3 coings<br>pelés<ul><li>1 yuzu</li></ul>et râpés</li></ul><p>Fin.</p>');
    expect(lines.map((l) => [l.text, l.listItem])).toEqual([
      ['3 coings', true],
      ['pelés', true],
      ['1 yuzu', true],
      ['et râpés', true],
      ['Fin.', false],
    ]);
  });

  it('gives each list item the kind of its list, and no kind to other lines', () => {
    const lines = htmlToLines('<p>Avant</p><ul><li>3 coings</li></ul><ol><li>Pelez les coings.</li></ol>\n- 1 yuzu');
    expect(lines.map((l) => [l.text, l.list])).toEqual([
      ['Avant', undefined],
      ['3 coings', 'unordered'],
      ['Pelez les coings.', 'ordered'],
      ['- 1 yuzu', undefined],
    ]);
    expect(lines.filter((l) => !l.listItem).every((l) => !('list' in l))).toBe(true);
  });

  it('gives a nested item the kind of its nearest list, and the outer item text the outer kind', () => {
    const lines = htmlToLines('<ul><li>Pour la crème :<ol><li>2 jaunes</li></ol>et le reste</li></ul>');
    expect(lines.map((l) => [l.text, l.list])).toEqual([
      ['Pour la crème :', 'unordered'],
      ['2 jaunes', 'ordered'],
      ['et le reste', 'unordered'],
    ]);
  });

  it('gives no kind to an item outside any list', () => {
    const [item] = htmlToLines('<li>3 coings</li>');
    expect(item?.listItem).toBe(true);
    expect(item && 'list' in item).toBe(false);
  });
});

describe('htmlToLines marks', () => {
  it('maps <b>/<strong> to strong, <i>/<em> to em, <u> and underline spans to underline, sorted', () => {
    const [a, b, c] = htmlToLines(
      '<u><b>one</b></u>\n<span style="text-decoration:underline"><i><strong>two</strong></i></span>\nthree',
    );
    expect(a?.marks).toEqual(['strong', 'underline']);
    expect(b?.marks).toEqual(['em', 'strong', 'underline']);
    expect(c?.marks).toEqual([]);
  });

  it('ignores whitespace outside the marked text when checking coverage', () => {
    const [line] = htmlToLines('  <em>only this</em>  ');
    expect(line).toMatchObject({ text: 'only this', marks: ['em'] });
  });

  it('returns no line for empty or whitespace-only input', () => {
    expect(htmlToLines('')).toEqual([]);
    expect(htmlToLines('\n\n<p> </p>\n')).toEqual([]);
  });
});
