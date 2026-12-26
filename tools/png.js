'use strict';
// Just enough PNG decoding for the tests: 8-bit RGB or RGBA, not interlaced.
const zlib = require('zlib');
const fs = require('fs');

module.exports = function readPng(file) {
  const b = fs.readFileSync(file);
  let at = 8, width, height, channels;
  const idat = [];
  while (at < b.length) {
    const n = b.readUInt32BE(at), type = b.toString('latin1', at + 4, at + 8), d = b.subarray(at + 8, at + 8 + n);
    if (type === 'IHDR') {
      width = d.readUInt32BE(0); height = d.readUInt32BE(4);
      channels = { 2: 3, 6: 4 }[d[9]];
      if (d[8] !== 8 || !channels || d[12]) throw new Error(`${file}: unsupported PNG type`);
    } else if (type === 'IDAT') idat.push(d);
    at += n + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), line = width * channels;
  const px = Buffer.alloc(line * height), data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)];
    for (let i = 0; i < line; i++) {
      const a = i >= channels ? px[y * line + i - channels] : 0, up = y ? px[(y - 1) * line + i] : 0;
      const c = y && i >= channels ? px[(y - 1) * line + i - channels] : 0;
      let guess = 0;
      if (filter === 1) guess = a;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (a + up) >> 1;
      else if (filter === 4) {
        const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      px[y * line + i] = raw[y * (line + 1) + 1 + i] + guess;
    }
    for (let x = 0; x < width; x++) for (let k = 0; k < channels; k++) data[(y * width + x) * 4 + k] = px[y * line + x * channels + k];
  }
  return { width, height, data };
};
