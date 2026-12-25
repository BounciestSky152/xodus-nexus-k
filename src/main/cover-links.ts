import { createHash } from 'node:crypto';
import type { Game } from '../shared/types.js';

type CoverGame = Pick<Game, 'id' | 'coverDataUrl'>;

/**
 * A cover read from a game's folder is stored as base64 image data, which made every snapshot sent to the launcher,
 * overlay and toast windows several megabytes long. Snapshots carry a short nexus-media://cover link in its place;
 * the link changes with the image, and the protocol handler serves the image from the store.
 */
export class CoverLinks {
  private readonly links = new Map<string, { source: string; link: string }>();

  /** The link a snapshot carries for this game's stored cover; anything but image data passes through. */
  link(game: CoverGame): string | undefined {
    const source = game.coverDataUrl;
    if (!source?.startsWith('data:image/')) return source;
    const known = this.links.get(game.id);
    // Keep the newest string, so the next comparison is by reference.
    if (known?.source === source) { known.source = source; return known.link; }
    const version = createHash('sha256').update(source).digest('hex').slice(0, 16);
    const link = `nexus-media://cover/${encodeURIComponent(game.id)}?v=${version}`;
    this.links.set(game.id, { source, link });
    return link;
  }

  /** The games as snapshots carry them; removed games are forgotten. */
  games<T extends CoverGame>(games: readonly T[]): T[] {
    const shown = games.map(game => {
      const coverDataUrl = this.link(game);
      return coverDataUrl === game.coverDataUrl ? game : { ...game, coverDataUrl };
    });
    if (this.links.size > games.length) {
      const ids = new Set(games.map(game => game.id));
      for (const id of this.links.keys()) if (!ids.has(id)) this.links.delete(id);
    }
    return shown;
  }
}

/** The image for a nexus-media://cover request: the stored base64 data, decoded. */
export function coverImage(source: string | undefined): { type: string; body: Buffer } | undefined {
  const comma = source?.indexOf(',') ?? -1;
  const type = comma > 0 ? source!.slice(0, comma).match(/^data:(image\/[a-z0-9.+-]+);base64$/i)?.[1] : undefined;
  return type ? { type: type.toLowerCase(), body: Buffer.from(source!.slice(comma + 1), 'base64') } : undefined;
}
