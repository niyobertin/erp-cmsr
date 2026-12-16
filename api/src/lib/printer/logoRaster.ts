/**
 * Turns the RRA logo PNG (assets/invoice) into the 1-bit raster a thermal printer draws (RRA #32), so
 * replacing that file changes the logo on paper as well as on the PDFs.
 *
 * Reads only what such a logo needs: 8-bit grey or RGB, with or without alpha, not interlaced.
 */
import { inflateSync } from 'node:zlib';
import type { EscPosRaster } from '@cmsr/receipt-renderer';

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

export function decodePng(png: Buffer): { width: number; height: number; channels: number; pixels: Uint8Array } {
  if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47) throw new Error('The logo is not a PNG file');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const [depth, colorType, interlace] = [png[24], png[25]!, png[28]];
  const channels = CHANNELS[colorType];
  if (depth !== 8 || !channels || interlace !== 0) {
    throw new Error('The logo must be an 8-bit grey or RGB PNG without interlacing');
  }
  const data: Buffer[] = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? pixels[y * stride + x - channels]! : 0;
      const above = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
      const corner = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels]! : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = above;
      else if (filter === 3) predicted = (left + above) >> 1;
      else if (filter === 4) {
        // Paeth: whichever neighbour is closest to left + above - corner.
        const p = left + above - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - above), Math.abs(p - corner)];
        predicted = a <= b && a <= c ? left : b <= c ? above : corner;
      }
      pixels[y * stride + x] = (raw[y * (stride + 1) + 1 + x]! + predicted) & 0xff;
    }
  }
  return { width, height, channels, pixels };
}

/** The logo scaled to `widthDots` (a multiple of 8): a dot is black where its area is mostly dark. */
export function logoRaster(png: Buffer, widthDots = 160): EscPosRaster {
  const image = decodePng(png);
  const heightDots = Math.max(1, Math.round((image.height * widthDots) / image.width));
  const bytesPerRow = widthDots / 8;
  const data = new Uint8Array(bytesPerRow * heightDots);
  const luminance = (x: number, y: number) => {
    const at = (y * image.width + x) * image.channels;
    const p = image.pixels;
    const colour = image.channels >= 3;
    const grey = colour ? 0.299 * p[at]! + 0.587 * p[at + 1]! + 0.114 * p[at + 2]! : p[at]!;
    // Transparent areas are paper.
    const alpha = image.channels === 2 || image.channels === 4 ? p[at + image.channels - 1]! / 255 : 1;
    return grey * alpha + 255 * (1 - alpha);
  };
  for (let row = 0; row < heightDots; row += 1) {
    const top = Math.floor((row * image.height) / heightDots);
    const bottom = Math.max(top + 1, Math.floor(((row + 1) * image.height) / heightDots));
    for (let col = 0; col < widthDots; col += 1) {
      const from = Math.floor((col * image.width) / widthDots);
      const to = Math.max(from + 1, Math.floor(((col + 1) * image.width) / widthDots));
      let sum = 0;
      for (let y = top; y < bottom; y += 1) for (let x = from; x < to; x += 1) sum += luminance(x, y);
      if (sum / ((bottom - top) * (to - from)) < 160) data[row * bytesPerRow + (col >> 3)]! |= 0x80 >> (col & 7);
    }
  }
  return { widthDots, heightDots, data };
}
