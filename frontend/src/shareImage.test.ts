import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const SITE = 'https://soroban-empires.vercel.app';
const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');

/** Reads one `<meta property="…">` or `<meta name="…">` value from index.html. */
function meta(key: string): string | undefined {
  return new RegExp(`<meta\\s+(?:property|name)="${key}"\\s+content="([^"]*)"`).exec(html)?.[1];
}

describe('link preview image', () => {
  it.each(['og:image', 'twitter:image'])('%s is a full address, which other sites need', (key) => {
    expect(meta(key)).toBe(`${SITE}/preview.png`);
  });

  it('exists, at the size the page declares', () => {
    const png = readFileSync(resolve(__dirname, '../public/preview.png'));

    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(String(png.readUInt32BE(16))).toBe(meta('og:image:width'));
    expect(String(png.readUInt32BE(20))).toBe(meta('og:image:height'));
  });
});
