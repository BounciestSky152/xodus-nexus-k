import { describe, expect, it } from 'vitest';
import { CoverLinks, coverImage } from './cover-links.js';

const png = `data:image/png;base64,${Buffer.from('first image').toString('base64')}`;
const other = `data:image/png;base64,${Buffer.from('second image').toString('base64')}`;

describe('library cover links', () => {
  it('sends a short link in place of stored image data, changing only with the image', () => {
    const links = new CoverLinks();
    const [game] = links.games([{ id: 'a b', coverDataUrl: png, title: 'Kept' }]);
    expect(game).toMatchObject({ title: 'Kept' });
    expect(game!.coverDataUrl).toMatch(/^nexus-media:\/\/cover\/a%20b\?v=[0-9a-f]{16}$/);
    expect(links.link({ id: 'a b', coverDataUrl: `${png}` })).toBe(game!.coverDataUrl);
    expect(links.link({ id: 'a b', coverDataUrl: other })).not.toBe(game!.coverDataUrl);
  });

  it('passes other covers through unchanged', () => {
    const links = new CoverLinks();
    const games = [{ id: 'web', coverDataUrl: 'https://store-images.s-microsoft.com/image/x' }, { id: 'none' }];
    expect(links.games(games)).toEqual(games);
    expect(links.games(games)[0]).toBe(games[0]);
  });

  it('decodes the stored image for the protocol handler', () => {
    expect(coverImage(png)).toEqual({ type: 'image/png', body: Buffer.from('first image') });
    expect(coverImage('data:text/html;base64,PGI+')).toBeUndefined();
    expect(coverImage('nexus-media://cover/a')).toBeUndefined();
    expect(coverImage(undefined)).toBeUndefined();
  });
});
