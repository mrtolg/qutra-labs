/* A ZIP archive whose entries are stored, not compressed (method 0): the
   local headers, the central directory and its end record, with each
   entry's CRC-32. It is all a Word document needs, and small enough to read
   in one sitting. No ZIP64, so the archive stays under 4 GiB and 65,535
   entries; a report is a few hundred kilobytes. */

export interface ZipEntry {
  /** The path inside the archive, with forward slashes. */
  name: string;
  data: Uint8Array;
}

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const VERSION = 20;
const UTF8_NAMES = 0x0800;
const MAX_U32 = 0xffffffff;
const MAX_ENTRIES = 0xffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 as ZIP uses it (the reflected 0xEDB88320 polynomial). */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** The archive's MS-DOS time and date fields, in local time, two-second steps. */
function dosDateTime(at: Date): { time: number; date: number } {
  const year = Math.min(Math.max(at.getFullYear(), 1980), 2107);
  return {
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | Math.floor(at.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  };
}

const isAscii = (text: string) => [...text].every((c) => c.charCodeAt(0) < 0x80);

export function zipStore(entries: readonly ZipEntry[], modified: Date = new Date()): Uint8Array {
  if (entries.length > MAX_ENTRIES) throw new RangeError("too many entries");
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.name || seen.has(entry.name)) throw new RangeError(`bad or repeated entry name: ${entry.name}`);
    if (entry.data.length > MAX_U32) throw new RangeError(`${entry.name} is too large`);
    seen.add(entry.name);
  }

  const { time, date } = dosDateTime(modified);
  const encoder = new TextEncoder();
  const prepared = entries.map((entry) => ({
    name: encoder.encode(entry.name),
    flags: isAscii(entry.name) ? 0 : UTF8_NAMES,
    data: entry.data,
    crc: crc32(entry.data),
    offset: 0,
  }));

  const localSize = prepared.reduce((sum, entry) => sum + 30 + entry.name.length + entry.data.length, 0);
  const centralSize = prepared.reduce((sum, entry) => sum + 46 + entry.name.length, 0);
  if (localSize + centralSize + 22 > MAX_U32) throw new RangeError("archive is too large");

  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  let at = 0;
  const u16 = (value: number) => {
    view.setUint16(at, value, true);
    at += 2;
  };
  const u32 = (value: number) => {
    view.setUint32(at, value, true);
    at += 4;
  };
  const put = (data: Uint8Array) => {
    out.set(data, at);
    at += data.length;
  };
  // The fields a local header and a directory header share, in that order.
  const common = (entry: (typeof prepared)[number]) => {
    u16(VERSION);
    u16(entry.flags);
    u16(0);
    u16(time);
    u16(date);
    u32(entry.crc);
    u32(entry.data.length);
    u32(entry.data.length);
    u16(entry.name.length);
    u16(0);
  };

  for (const entry of prepared) {
    entry.offset = at;
    u32(LOCAL_SIGNATURE);
    common(entry);
    put(entry.name);
    put(entry.data);
  }

  const centralOffset = at;
  for (const entry of prepared) {
    u32(CENTRAL_SIGNATURE);
    u16(VERSION);
    common(entry);
    u16(0); // comment length
    u16(0); // disk number
    u16(0); // internal attributes
    u32(0); // external attributes
    u32(entry.offset);
    put(entry.name);
  }

  const centralLength = at - centralOffset;
  u32(END_SIGNATURE);
  u16(0);
  u16(0);
  u16(prepared.length);
  u16(prepared.length);
  u32(centralLength);
  u32(centralOffset);
  u16(0);
  return out;
}
