import { crc32 } from "@/lib/zipStore";

/* A ZIP reader for tests, written from the format's description rather than
   from the writer, so the two cannot share a misreading. It reads the end
   record, walks the central directory, and checks each entry's local header
   and CRC-32 against what the directory says. Stored entries only. */

export interface ReadEntry {
  name: string;
  data: Uint8Array;
  /** The CRC-32 the archive records. */
  crc: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

export function readZip(archive: Uint8Array): ReadEntry[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const text = (at: number, length: number) => new TextDecoder().decode(archive.subarray(at, at + length));

  // No archive comment is written, so the end record is the last 22 bytes.
  const end = archive.length - 22;
  if (end < 0 || u32(end) !== EOCD_SIGNATURE) throw new Error("no end of central directory record");
  const count = u16(end + 10);
  if (u16(end + 8) !== count) throw new Error("entry counts disagree");
  const directorySize = u32(end + 12);
  const directoryOffset = u32(end + 16);
  if (directoryOffset + directorySize !== end) throw new Error("central directory does not end at the end record");

  const entries: ReadEntry[] = [];
  let at = directoryOffset;
  for (let i = 0; i < count; i += 1) {
    if (u32(at) !== CENTRAL_SIGNATURE) throw new Error(`bad central header ${i}`);
    const method = u16(at + 10);
    const crc = u32(at + 16);
    const compressed = u32(at + 20);
    const size = u32(at + 24);
    const nameLength = u16(at + 28);
    const extraLength = u16(at + 30);
    const commentLength = u16(at + 32);
    const localOffset = u32(at + 42);
    const name = text(at + 46, nameLength);
    if (method !== 0 || compressed !== size) throw new Error(`${name} is not stored`);

    if (u32(localOffset) !== LOCAL_SIGNATURE) throw new Error(`bad local header for ${name}`);
    if (u32(localOffset + 14) !== crc || u32(localOffset + 18) !== size || u32(localOffset + 22) !== size) {
      throw new Error(`local header for ${name} disagrees with the directory`);
    }
    const localName = text(localOffset + 30, u16(localOffset + 26));
    if (localName !== name) throw new Error(`local name ${localName} is not ${name}`);
    const dataStart = localOffset + 30 + u16(localOffset + 26) + u16(localOffset + 28);
    const data = archive.subarray(dataStart, dataStart + size);
    if (crc32(data) !== crc) throw new Error(`CRC-32 mismatch for ${name}`);

    entries.push({ name, data, crc });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
