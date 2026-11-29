import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { downloadImages, downloadVariant } from '../src/download.js';
import type { MediaItem, MediaVariant } from '../src/types.js';

const fileBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const gifBytes = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const animBytes = Buffer.from(
  'AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQAAAAhmcmVlAAAAZG1kYXQAAAGzABAHAAABthBgUYUG2CyB4AAAAbZQ8CN/AAABtlFgI38AAAG2UfAjfwAAAbZSYCN/AAABtlLwI38AAAG2U2AjfwAAAbZT8CN/AAABtlRgI38AAAG2VPAjfwAAA2ltb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAABkAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAACk3RyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAABkAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAEAAAABAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAAZAAAAAAAAEAAAAAAgttZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAADIAAAAUAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAG2bWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAABdnN0YmwAAADWc3RzZAAAAAAAAAABAAAAxm1wNHYAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAEAAQAEgAAABIAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAY//8AAABgZXNkcwAAAAADgICATwABAASAgIBBIBEAAAAAAw1AAAAHMAWAgIAvAAABsAEAAAG1iRMAAAEAAAABIADEjYgAzQCEAhRjAAABskxhdmM1OC40Mi4xMDIGgICAAQIAAAAQcGFzcAAAAAEAAAABAAAAGHN0dHMAAAAAAAAAAQAAAAoAAAIAAAAAFHN0c3MAAAAAAAAAAQAAAAEAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAoAAAABAAAAPHN0c3oAAAAAAAAAAAAAAAoAAAAUAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAAFHN0Y28AAAAAAAAAAQAAACwAAABidWR0YQAAAFptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAC1pbHN0AAAAJal0b28AAAAdZGF0YQAAAAEAAAAATGF2ZjU4LjI0LjEwMQ==',
  'base64',
);

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    const body = request.url?.includes('anim.mp4')
      ? animBytes
      : request.url?.includes('anim')
        ? gifBytes
        : fileBytes;
    response.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': body.length,
    });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('server did not start');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

const baseItem: MediaItem = {
  platform: 'douyin',
  platformName: '抖音',
  platformItemId: '1',
  title: 'test',
  pageUrl: 'https://example.com',
  kind: 'images',
  variants: [],
};

describe('download engine', () => {
  it('downloads every image into a folder', async () => {
    const outputDir = await mkdtemp(join(tmpdir(), 'media-saver-test-'));
    try {
      const paths = await downloadImages(
        {
          ...baseItem,
          images: [
            { id: 'image-1', url: `${baseUrl}/a.png`, ext: 'png', watermark: 'none' },
            { id: 'image-2', url: `${baseUrl}/b.png`, ext: 'png', watermark: 'none' },
          ],
        },
        { outputDir },
      );
      expect(paths).toHaveLength(2);
      const [first, second] = paths;
      if (!first || !second) throw new Error('missing downloaded files');
      expect((await readFile(first)).equals(fileBytes)).toBe(true);
      expect((await readFile(second)).equals(fileBytes)).toBe(true);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it('converts images to JPG when requested', async () => {
    const outputDir = await mkdtemp(join(tmpdir(), 'media-saver-test-'));
    try {
      const paths = await downloadImages(
        {
          ...baseItem,
          images: [{ id: 'image-1', url: `${baseUrl}/a.png`, ext: 'png', watermark: 'none' }],
        },
        { outputDir, imageFormat: 'jpg' },
      );
      const [path] = paths;
      if (!path) throw new Error('missing downloaded file');
      expect(path.endsWith('.jpg')).toBe(true);
      const bytes = await readFile(path);
      expect(bytes[0]).toBe(0xff);
      expect(bytes[1]).toBe(0xd8);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it('preserves GIF animation even when JPG output is requested', async () => {
    const outputDir = await mkdtemp(join(tmpdir(), 'media-saver-test-'));
    try {
      const paths = await downloadImages(
        {
          ...baseItem,
          images: [{ id: 'image-1', url: `${baseUrl}/anim.gif`, ext: 'jpeg', watermark: 'none' }],
        },
        { outputDir, imageFormat: 'jpg' },
      );
      const [path] = paths;
      if (!path) throw new Error('missing downloaded file');
      expect(path.endsWith('.gif')).toBe(true);
      expect((await readFile(path)).equals(gifBytes)).toBe(true);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it('converts a Douyin live photo animation to GIF', async () => {
    const outputDir = await mkdtemp(join(tmpdir(), 'media-saver-test-'));
    try {
      const paths = await downloadImages(
        {
          ...baseItem,
          images: [
            {
              id: 'image-1',
              url: `${baseUrl}/static.webp`,
              ext: 'webp',
              watermark: 'none',
              animation: { url: `${baseUrl}/anim.mp4`, ext: 'mp4' },
            },
          ],
        },
        { outputDir, imageFormat: 'jpg' },
      );
      const [path] = paths;
      if (!path) throw new Error('missing downloaded file');
      expect(path.endsWith('.gif')).toBe(true);
      const signature = (await readFile(path)).toString('ascii', 0, 6);
      expect(signature === 'GIF87a' || signature === 'GIF89a').toBe(true);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it('downloads a single-file variant', async () => {
    const outputDir = await mkdtemp(join(tmpdir(), 'media-saver-test-'));
    try {
      const variant: MediaVariant = {
        id: 'v1',
        label: '720P',
        kind: 'video',
        quality: '720p',
        watermark: 'none',
        ext: 'mp4',
        url: `${baseUrl}/v.mp4`,
      };
      const path = await downloadVariant(
        { ...baseItem, kind: 'video', variants: [variant] },
        variant,
        { outputDir, filename: 'clip' },
      );
      expect(path.endsWith('clip.mp4')).toBe(true);
      expect((await readFile(path)).equals(fileBytes)).toBe(true);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });
});
