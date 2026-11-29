import { open, type FileHandle } from 'node:fs/promises';

export interface VideoInfo {
  container: 'mp4' | 'webm';
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
}

export class VideoError extends Error {}

const MAX_BOXES = 10_000;

async function read(fh: FileHandle, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, position);
  return buf.subarray(0, bytesRead);
}

/** Box headers in [start, end): type, payload start and end. 64-bit and to-end-of-file sizes included. */
async function* boxes(fh: FileHandle, start: number, end: number): AsyncGenerator<{ type: string; body: number; end: number }> {
  let pos = start;
  for (let n = 0; pos + 8 <= end && n < MAX_BOXES; n++) {
    const head = await read(fh, pos, 16);
    if (head.length < 8) return;
    let size = head.readUInt32BE(0);
    const type = head.toString('latin1', 4, 8);
    let body = pos + 8;
    if (size === 1) {
      if (head.length < 16) return;
      size = Number(head.readBigUInt64BE(8));
      body = pos + 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < body - pos || pos + size > end) return;
    yield { type, body, end: pos + size };
    pos += size;
  }
}

async function readMp4(fh: FileHandle, fileSize: number): Promise<VideoInfo> {
  const info: VideoInfo = { container: 'mp4', width: null, height: null, durationSeconds: null };
  let sawFtyp = false;
  for await (const box of boxes(fh, 0, fileSize)) {
    if (box.type === 'ftyp') sawFtyp = true;
    if (box.type !== 'moov') continue;
    for await (const child of boxes(fh, box.body, box.end)) {
      if (child.type === 'mvhd') {
        const b = await read(fh, child.body, 32);
        const v1 = b[0] === 1;
        const timescale = v1 ? b.readUInt32BE(20) : b.readUInt32BE(12);
        const duration = v1 ? Number(b.readBigUInt64BE(24)) : b.readUInt32BE(16);
        if (timescale > 0 && duration > 0 && duration !== 0xffffffff) info.durationSeconds = Math.round((duration / timescale) * 10) / 10;
      } else if (child.type === 'trak' && info.width === null) {
        for await (const t of boxes(fh, child.body, child.end)) {
          if (t.type !== 'tkhd') continue;
          const b = await read(fh, t.body, 96);
          const at = b[0] === 1 ? 88 : 76;
          if (b.length < at + 8) continue;
          const w = b.readUInt32BE(at) >>> 16;
          const h = b.readUInt32BE(at + 4) >>> 16;
          if (w > 0 && h > 0) {
            info.width = w;
            info.height = h;
          }
        }
      }
    }
  }
  if (!sawFtyp) throw new VideoError('The file is not an MP4 video');
  return info;
}

/** EBML variable-length integer at `pos`: its value and length. IDs keep their marker bits. */
function vint(buf: Buffer, pos: number, keepMarker: boolean): { value: number; length: number; unknown: boolean } | null {
  const first = buf[pos];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (pos + length > buf.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === (0xff >> length);
  for (let i = 1; i < length; i++) {
    value = value * 256 + buf[pos + i]!;
    if (buf[pos + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

const EBML = { header: 0x1a45dfa3, segment: 0x18538067, info: 0x1549a966, timecodeScale: 0x2ad7b1, duration: 0x4489, tracks: 0x1654ae6b, trackEntry: 0xae, video: 0xe0, pixelWidth: 0xb0, pixelHeight: 0xba } as const;
const MASTER = new Set<number>([EBML.segment, EBML.info, EBML.tracks, EBML.trackEntry, EBML.video]);

function readWebm(buf: Buffer): VideoInfo {
  const info: VideoInfo = { container: 'webm', width: null, height: null, durationSeconds: null };
  let scale = 1_000_000;
  let rawDuration: number | null = null;
  const uint = (start: number, size: number) => {
    let v = 0;
    for (let i = 0; i < size && i < 8; i++) v = v * 256 + buf[start + i]!;
    return v;
  };
  const walk = (start: number, end: number, depth: number) => {
    let pos = start;
    while (pos < end && depth < 8) {
      const id = vint(buf, pos, true);
      if (!id) return;
      const size = vint(buf, pos + id.length, false);
      if (!size) return;
      const body = pos + id.length + size.length;
      const stop = size.unknown ? end : Math.min(end, body + size.value);
      if (MASTER.has(id.value)) walk(body, stop, depth + 1);
      else if (id.value === EBML.timecodeScale) scale = uint(body, size.value) || scale;
      else if (id.value === EBML.duration) rawDuration = size.value === 4 ? buf.readFloatBE(body) : size.value === 8 ? buf.readDoubleBE(body) : null;
      else if (id.value === EBML.pixelWidth && info.width === null) info.width = uint(body, size.value);
      else if (id.value === EBML.pixelHeight && info.height === null) info.height = uint(body, size.value);
      if (size.unknown && !MASTER.has(id.value)) return;
      pos = stop;
    }
  };
  walk(0, buf.length, 0);
  if (rawDuration !== null && Number.isFinite(rawDuration) && rawDuration > 0) info.durationSeconds = Math.round(((rawDuration * scale) / 1e9) * 10) / 10;
  return info;
}

/** WebM keeps its header, info and tracks at the start; this much always covers them. */
const WEBM_HEAD_BYTES = 4 * 1024 * 1024;

/**
 * Reads an uploaded video's container, size and length without decoding it. Rejects files that
 * are neither MP4 nor WebM. Width, height and duration are null when the file does not state them.
 */
export async function readVideo(file: string): Promise<VideoInfo> {
  const fh = await open(file, 'r');
  try {
    const { size } = await fh.stat();
    const head = await read(fh, 0, 12);
    if (head.length >= 4 && head.readUInt32BE(0) === EBML.header) return readWebm(await read(fh, 0, Math.min(size, WEBM_HEAD_BYTES)));
    if (head.length >= 8 && head.toString('latin1', 4, 8) === 'ftyp') return await readMp4(fh, size);
    throw new VideoError('The file is not an MP4 or WebM video');
  } finally {
    await fh.close();
  }
}
