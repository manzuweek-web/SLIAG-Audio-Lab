/**
 * Pure zero-dependency PKZIP 2.0 (Store method 0 + IEEE CRC-32) archive generator.
 * Produces standard .zip archives compatible with Godot 4.8, Linux, macOS, and Windows.
 */

export interface ZipInputEntry {
  path: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function createZipArchive(entries: ZipInputEntry[]): Uint8Array<ArrayBuffer> {
  const normalized = entries.map((entry) => ({
    nameBytes: encodeUtf8(entry.path.replace(/^\/+/, '')),
    data: entry.data,
    crc: computeCrc32(entry.data),
  }));

  let localSectionSize = 0;
  let centralDirSize = 0;

  for (const item of normalized) {
    localSectionSize += 30 + item.nameBytes.length + item.data.length;
    centralDirSize += 46 + item.nameBytes.length;
  }

  const totalSize = localSectionSize + centralDirSize + 22;
  const outputBuffer = new ArrayBuffer(totalSize);
  const output = new Uint8Array(outputBuffer);
  const view = new DataView(outputBuffer);

  const offsets: number[] = [];
  let cursor = 0;

  // Local file headers + file data
  for (const item of normalized) {
    offsets.push(cursor);
    view.setUint32(cursor, 0x04034b50, true); // Local file header signature
    view.setUint16(cursor + 4, 20, true); // Version needed (2.0)
    view.setUint16(cursor + 6, 0x0800, true); // General purpose flag (UTF-8)
    view.setUint16(cursor + 8, 0, true); // Compression method 0 (Store)
    view.setUint16(cursor + 10, 0, true); // Mod time
    view.setUint16(cursor + 12, 0x5421, true); // Mod date
    view.setUint32(cursor + 14, item.crc, true);
    view.setUint32(cursor + 18, item.data.length, true); // Compressed size
    view.setUint32(cursor + 22, item.data.length, true); // Uncompressed size
    view.setUint16(cursor + 26, item.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true); // Extra field length
    cursor += 30;

    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;

    output.set(item.data, cursor);
    cursor += item.data.length;
  }

  const centralDirOffset = cursor;

  // Central directory headers
  for (let i = 0; i < normalized.length; i++) {
    const item = normalized[i];
    view.setUint32(cursor, 0x02014b50, true); // Central directory signature
    view.setUint16(cursor + 4, 20, true); // Version made by
    view.setUint16(cursor + 6, 20, true); // Version needed
    view.setUint16(cursor + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(cursor + 10, 0, true); // Method 0 (Store)
    view.setUint16(cursor + 12, 0, true); // Mod time
    view.setUint16(cursor + 14, 0x5421, true); // Mod date
    view.setUint32(cursor + 16, item.crc, true);
    view.setUint32(cursor + 20, item.data.length, true);
    view.setUint32(cursor + 24, item.data.length, true);
    view.setUint16(cursor + 28, item.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true); // Extra length
    view.setUint16(cursor + 32, 0, true); // Comment length
    view.setUint16(cursor + 34, 0, true); // Disk number
    view.setUint16(cursor + 36, 0, true); // Internal attrs
    view.setUint32(cursor + 38, 0, true); // External attrs
    view.setUint32(cursor + 42, offsets[i], true); // Local header offset
    cursor += 46;

    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
  }

  // End of central directory record
  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 4, 0, true); // Disk number
  view.setUint16(cursor + 6, 0, true); // Start disk
  view.setUint16(cursor + 8, normalized.length, true);
  view.setUint16(cursor + 10, normalized.length, true);
  view.setUint32(cursor + 12, centralDirSize, true);
  view.setUint32(cursor + 16, centralDirOffset, true);
  view.setUint16(cursor + 20, 0, true); // Comment length

  return output;
}
