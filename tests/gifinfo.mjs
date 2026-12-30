// GIF frame count + dimensions from raw bytes (no deps).
export function gifInfo(buf) {
  if (buf.subarray(0, 6).toString('ascii') !== 'GIF89a' && buf.subarray(0, 6).toString('ascii') !== 'GIF87a') {
    throw new Error('bukan GIF');
  }
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  let frames = 0;
  // hitung image descriptor 0x2C
  for (let i = 13 + (buf[10] & 0x80 ? 3 * 2 ** ((buf[10] & 7) + 1) : 0); i < buf.length - 1; i++) {
    if (buf[i] === 0x2c) {
      frames++;
      i += 9; // skip descriptor
      const flags = buf[i];
      i += 1;
      if (flags & 0x80) i += 3 * 2 ** ((flags & 7) + 1);
      i += 1; // LZW min code size
      while (i < buf.length && buf[i] !== 0) i += buf[i] + 1;
    } else if (buf[i] === 0x21) {
      i += 2;
      while (i < buf.length && buf[i] !== 0) i += buf[i] + 1;
    } else if (buf[i] === 0x3b) break;
  }
  return { width, height, frames };
}
