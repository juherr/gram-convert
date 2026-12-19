import { describe, expect, it } from 'vitest';

import { planMedia, type MediaPlanOptions, type MediaSource } from '../../../packages/wordpress/src/media/plan.js';
import { imageResolverFor, localImageRefs, uploadRelativePath } from '../../../packages/wordpress/src/media/resolve.js';

const site: MediaPlanOptions = {
  siteHosts: ['example.test', 'www.example.test'],
  baseUrl: 'https://example.test/',
  imagePath: (source, fileName) => `${source.kind}/images/${fileName}`,
};

const uploads = 'https://example.test/wp-content/uploads';

const source = (overrides: Partial<MediaSource> = {}): MediaSource => ({
  slug: 'panais-confits-au-sumac',
  kind: 'recipes',
  html: '',
  featured: null,
  ...overrides,
});

describe('imageResolverFor', () => {
  it('resolves a resized copy to the file planned for its original', () => {
    const plan = planMedia([source({ html: `<img src="${uploads}/2021/03/panais-sumac-300x200.jpg">` })], site);
    const resolve = imageResolverFor(plan, new Set(['recipes/images/panais-sumac.jpg']), site, 'recipes');
    expect(resolve(`${uploads}/2021/03/panais-sumac-300x200.jpg`)).toBe('images/panais-sumac.jpg');
    expect(resolve(`${uploads}/2021/03/panais-sumac.jpg`)).toBe('images/panais-sumac.jpg');
    expect(resolve('https://www.example.test/wp-content/uploads/2021/03/panais-sumac-1024x683.jpg')).toBe(
      'images/panais-sumac.jpg',
    );
  });

  it('keeps the remote URL (null) for a planned file that is not available', () => {
    const plan = planMedia([source({ featured: `${uploads}/2022/11/tahini-yuzu.png` })], site);
    const resolve = imageResolverFor(plan, new Set(), site, 'recipes');
    expect(resolve(`${uploads}/2022/11/tahini-yuzu.png`)).toBeNull();
  });

  it('returns null for an image that is not planned or not an upload of the site', () => {
    const plan = planMedia([source({ html: `<img src="${uploads}/2021/03/panais-sumac.jpg">` })], site);
    const resolve = imageResolverFor(plan, new Set(['recipes/images/panais-sumac.jpg']), site, 'recipes');
    expect(resolve(`${uploads}/2021/03/fenugrec-grille.jpg`)).toBeNull();
    expect(resolve('https://cdn.elsewhere.test/wp-content/uploads/2021/03/panais-sumac.jpg')).toBeNull();
    expect(resolve('not a url at all')).toBeNull();
  });

  it('replays the collision suffix of planMedia', () => {
    const html = `<img src="${uploads}/2019/07/yuzu-fendu.jpg"><img src="${uploads}/2020/01/yuzu-fendu-640x480.jpg">`;
    const plan = planMedia([source({ html })], site);
    expect(plan.downloads.map((d) => d.path)).toEqual(['recipes/images/yuzu-fendu.jpg', 'recipes/images/yuzu-fendu-2.jpg']);
    const resolve = imageResolverFor(plan, new Set(plan.downloads.map((d) => d.path)), site, 'recipes');
    expect(resolve(`${uploads}/2019/07/yuzu-fendu-150x150.jpg`)).toBe('images/yuzu-fendu.jpg');
    expect(resolve(`${uploads}/2020/01/yuzu-fendu-640x480.jpg`)).toBe('images/yuzu-fendu-2.jpg');
  });

  it('resolves each upload to its single path in a plan of several sources', () => {
    const plan = planMedia(
      [
        source({ slug: 'sumac-b', html: `<img src="${uploads}/2016/06/fenugrec-doux-300x300.jpg">` }),
        source({ slug: 'sumac-a', html: `<img src="${uploads}/2016/02/fenugrec-doux.jpg"><img src="${uploads}/2016/06/fenugrec-doux.jpg">` }),
      ],
      site,
    );
    const resolve = imageResolverFor(plan, new Set(plan.downloads.map((d) => d.path)), site, 'recipes');
    expect(resolve(`${uploads}/2016/06/fenugrec-doux-1024x1024.jpg`)).toBe('images/fenugrec-doux.jpg');
    expect(resolve(`${uploads}/2016/02/fenugrec-doux.jpg`)).toBe('images/fenugrec-doux-2.jpg');
  });

  it('gives a path relative to the directory of the document', () => {
    const nested: MediaPlanOptions = { ...site, imagePath: (_s, name) => `content/pages/images/${name}` };
    const plan = planMedia([source({ kind: 'pages', featured: `${uploads}/2023/05/fenugrec.webp` })], nested);
    const available = new Set(['content/pages/images/fenugrec.webp']);
    expect(imageResolverFor(plan, available, nested, 'content/pages')(`${uploads}/2023/05/fenugrec.webp`)).toBe(
      'images/fenugrec.webp',
    );
    expect(imageResolverFor(plan, available, nested, '')(`${uploads}/2023/05/fenugrec.webp`)).toBe(
      'content/pages/images/fenugrec.webp',
    );
  });
});

describe('uploadRelativePath', () => {
  it('is the decoded path below wp-content/uploads/', () => {
    expect(uploadRelativePath(`${uploads}/2021/03/panais-sumac.jpg`, 'https://example.test/')).toBe(
      '2021/03/panais-sumac.jpg',
    );
    expect(
      uploadRelativePath('https://example.test/blog/wp-content/uploads/2021/03/fenugr%C3%A9c.jpg', 'https://example.test/blog'),
    ).toBe('2021/03/fenugréc.jpg');
  });

  it('throws on a URL outside the uploads', () => {
    expect(() => uploadRelativePath('https://example.test/elsewhere/x.jpg', 'https://example.test/')).toThrow(
      /uploads/,
    );
  });
});

describe('localImageRefs', () => {
  it('lists the featured image of a frontmatter and the images of an article, de-duplicated, in order', () => {
    const doc = [
      '---',
      "title: 'Panais confits, sumac et yuzu en trois temps'",
      "image: 'images/panais-sumac.jpg'",
      "image_alt: 'Assiette creuse, panais luisants'",
      '---',
      '',
      'Un premier paragraphe sans image.',
      '',
      '![Le sumac moulu à part](images/sumac-moulu.jpg)',
      '',
      '[![Encore les panais](images/panais-sumac.jpg)](images/panais-sumac-2.jpg)',
      '',
      '![Lointaine](https://example.test/wp-content/uploads/2021/03/distante.jpg)',
      '',
    ].join('\n');
    expect(localImageRefs(doc)).toEqual([
      'images/panais-sumac.jpg',
      'images/sumac-moulu.jpg',
      'images/panais-sumac-2.jpg',
    ]);
  });

  it('ignores a remote featured image and an image: line outside the frontmatter', () => {
    const doc = [
      '---',
      "image: 'https://example.test/wp-content/uploads/2022/11/tahini-yuzu.png'",
      '---',
      '',
      ">> image: 'images/pas-une-reference.jpg'",
      "image: 'images/toujours-pas.jpg'",
      '',
    ].join('\n');
    expect(localImageRefs(doc)).toEqual([]);
  });

  it('returns nothing for a document without images', () => {
    expect(localImageRefs('\n')).toEqual([]);
  });
});
