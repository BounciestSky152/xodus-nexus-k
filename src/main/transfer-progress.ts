import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** How far a download has got: a whole percent once its size is known, otherwise the megabytes so far. */
export function downloadProgress(received: number, total?: number): string {
  if (total && total > 0) return `${Math.min(100, Math.floor(received / total * 100))}%`;
  const megabytes = received / 1024 ** 2;
  return `${megabytes < 10 ? megabytes.toFixed(1) : Math.floor(megabytes)} MB`;
}

/** The size a response announces, when it announces a usable one. */
export function contentLength(response: Pick<Response, 'headers'>): number | undefined {
  const value = Number(response.headers.get('content-length'));
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/** Calls report("<label> 42%") only when the shown text changes, so status updates stay cheap. */
export function progressReporter(label: string, total: number | undefined, report: (text: string) => void): (received: number) => void {
  let shown = '';
  return received => {
    const text = `${label} ${downloadProgress(received, total)}`;
    if (text !== shown) { shown = text; report(text); }
  };
}

/** Saves a response body to a file, reporting progress as "<label> 42%". */
export async function saveDownload(response: Response, target: string, label: string, report: (text: string) => void): Promise<void> {
  const progress = progressReporter(label, contentLength(response), report);
  let received = 0;
  progress(0);
  await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), new Transform({
    transform(chunk: Buffer, _encoding, done) { received += chunk.length; progress(received); done(null, chunk); },
  }), createWriteStream(target));
}
