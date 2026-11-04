/**
 * Minimal reader for Compound File Binary (OLE2) containers, the format that wraps legacy
 * .xls workbooks. Read-only, no dependencies, defensive against malformed input: every
 * sector chain is bounded, so a corrupt or hostile file cannot loop forever.
 *
 * Spec: [MS-CFB] Compound File Binary File Format.
 */

export class CfbError extends Error {}

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE_SECT = 0xffffffff;
const MAX_REGULAR_SECT = 0xfffffffa;

export function isCfb(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false;
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) return false;
  return true;
}

export interface CfbEntry {
  name: string;
  /** 1 = storage, 2 = stream, 5 = root. */
  type: number;
  start: number;
  size: number;
}

export interface CfbFile {
  entries: CfbEntry[];
  /** Read a stream by name (case-insensitive), or null if absent. */
  read(name: string): Uint8Array | null;
}

export function readCfb(bytes: Uint8Array): CfbFile {
  if (!isCfb(bytes)) throw new CfbError("Not a compound file.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);

  const sectorShift = u16(0x1e);
  const miniShift = u16(0x20);
  if (sectorShift !== 9 && sectorShift !== 12) throw new CfbError("Unsupported sector size.");
  const sectorSize = 1 << sectorShift;
  const miniSize = 1 << miniShift;
  const numFat = u32(0x2c);
  const firstDir = u32(0x30);
  const miniCutoff = u32(0x38) || 4096;
  const firstMiniFat = u32(0x3c);
  const numMiniFat = u32(0x40);
  const firstDifat = u32(0x44);
  const numDifat = u32(0x48);
  const sectorCount = Math.max(0, Math.floor((bytes.length - sectorSize) / sectorSize) + 1);

  const sectorOffset = (s: number) => (s + 1) * sectorSize;
  const sectorValid = (s: number) => s <= MAX_REGULAR_SECT && sectorOffset(s) + sectorSize <= bytes.length + sectorSize;

  // FAT sector numbers: 109 in the header, the rest in a DIFAT chain.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109 && fatSectors.length < numFat; i++) {
    const s = u32(0x4c + i * 4);
    if (s === FREE_SECT || s === END_OF_CHAIN) continue;
    fatSectors.push(s);
  }
  let difat = firstDifat;
  for (let n = 0; n < numDifat && difat !== END_OF_CHAIN && difat !== FREE_SECT && sectorValid(difat); n++) {
    const base = sectorOffset(difat);
    const per = sectorSize / 4 - 1;
    for (let i = 0; i < per && fatSectors.length < numFat; i++) {
      if (base + i * 4 + 4 > bytes.length) break;
      const s = u32(base + i * 4);
      if (s !== FREE_SECT && s !== END_OF_CHAIN) fatSectors.push(s);
    }
    if (base + per * 4 + 4 > bytes.length) break;
    difat = u32(base + per * 4);
  }

  const perSector = sectorSize / 4;
  const fat = new Uint32Array(fatSectors.length * perSector).fill(FREE_SECT);
  fatSectors.forEach((s, k) => {
    const base = sectorOffset(s);
    for (let i = 0; i < perSector; i++) {
      const o = base + i * 4;
      if (o + 4 > bytes.length) break;
      fat[k * perSector + i] = u32(o);
    }
  });

  const chain = (start: number, table: Uint32Array, limit: number): number[] => {
    const out: number[] = [];
    let s = start;
    while (s !== END_OF_CHAIN && s !== FREE_SECT && s < table.length) {
      if (out.length > limit) throw new CfbError("The file is damaged (a sector chain loops).");
      out.push(s);
      s = table[s];
    }
    return out;
  };

  const readChain = (start: number, size: number): Uint8Array => {
    const sectors = chain(start, fat, sectorCount + 1);
    const out = new Uint8Array(size >= 0 ? size : sectors.length * sectorSize);
    let pos = 0;
    for (const s of sectors) {
      if (pos >= out.length) break;
      const off = sectorOffset(s);
      const n = Math.min(sectorSize, out.length - pos, Math.max(0, bytes.length - off));
      out.set(bytes.subarray(off, off + n), pos);
      pos += n;
    }
    return pos < out.length ? out.subarray(0, pos) : out;
  };

  // Directory.
  const dirBytes = readChain(firstDir, -1);
  const entries: CfbEntry[] = [];
  const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  for (let o = 0; o + 128 <= dirBytes.length; o += 128) {
    // Name: UTF-16LE, length in bytes including the terminating null, at most 32 characters.
    const chars = Math.max(0, Math.min(32, dv.getUint16(o + 0x40, true) / 2 - 1));
    let name = "";
    for (let i = 0; i < chars; i++) {
      const c = dv.getUint16(o + i * 2, true);
      if (c === 0) break;
      name += String.fromCharCode(c);
    }
    entries.push({ name, type: dirBytes[o + 0x42], start: dv.getUint32(o + 0x74, true), size: dv.getUint32(o + 0x78, true) });
  }
  const root = entries.find((e) => e.type === 5);

  // Mini stream and mini FAT, for streams smaller than the cutoff.
  let miniStream: Uint8Array | null = null;
  let miniFat: Uint32Array | null = null;
  const loadMini = () => {
    if (miniStream) return;
    miniStream = root ? readChain(root.start, root.size) : new Uint8Array(0);
    const mf = numMiniFat > 0 ? readChain(firstMiniFat, numMiniFat * sectorSize) : new Uint8Array(0);
    const mv = new DataView(mf.buffer, mf.byteOffset, mf.byteLength);
    miniFat = new Uint32Array(Math.floor(mf.length / 4));
    for (let i = 0; i < miniFat.length; i++) miniFat[i] = mv.getUint32(i * 4, true);
  };
  const readMini = (start: number, size: number): Uint8Array => {
    loadMini();
    const ms = miniStream!, mfat = miniFat!;
    const sectors = chain(start, mfat, mfat.length + 1);
    const out = new Uint8Array(size);
    let pos = 0;
    for (const s of sectors) {
      if (pos >= size) break;
      const off = s * miniSize;
      const n = Math.min(miniSize, size - pos, Math.max(0, ms.length - off));
      out.set(ms.subarray(off, off + n), pos);
      pos += n;
    }
    return pos < size ? out.subarray(0, pos) : out;
  };

  return {
    entries,
    read(name: string) {
      const e = entries.find((x) => x.type === 2 && x.name.toLowerCase() === name.toLowerCase());
      if (!e) return null;
      if (e.size === 0) return new Uint8Array(0);
      return e.size < miniCutoff ? readMini(e.start, e.size) : readChain(e.start, e.size);
    },
  };
}
