import { open } from 'node:fs/promises';
import { readVideo, VideoError } from './video.js';

export type AudioContainer = 'mp3' | 'm4a' | 'aac' | 'ogg';

export interface AudioInfo {
  container: AudioContainer;
  mimeType: string;
  /** Known for M4A files, which state it; null otherwise. */
  durationSeconds: number | null;
}

export class AudioError extends Error {}

const MIME: Record<AudioContainer, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg' };

/** The container of an audio file from its first bytes: MP3 (with or without ID3), ADTS AAC, Ogg or MP4/M4A. */
export function sniffAudio(head: Buffer): AudioContainer | null {
  if (head.length >= 3 && head.toString('latin1', 0, 3) === 'ID3') return 'mp3';
  if (head.length >= 4 && head.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  if (head.length >= 8 && head.toString('latin1', 4, 8) === 'ftyp') return 'm4a';
  if (head.length >= 2 && head[0] === 0xff && (head[1]! & 0xf0) === 0xf0) {
    // ADTS AAC has layer bits 00; MPEG audio frames (MP3) have a non-zero layer.
    return (head[1]! & 0x06) === 0 ? 'aac' : 'mp3';
  }
  if (head.length >= 2 && head[0] === 0xff && (head[1]! & 0xe0) === 0xe0 && (head[1]! & 0x06) !== 0) return 'mp3';
  return null;
}

/** Checks an uploaded music file is MP3, AAC, M4A or Ogg without decoding it. */
export async function readAudio(file: string): Promise<AudioInfo> {
  const fh = await open(file, 'r');
  let container: AudioContainer | null;
  try {
    const head = Buffer.alloc(12);
    const { bytesRead } = await fh.read(head, 0, 12, 0);
    container = sniffAudio(head.subarray(0, bytesRead));
  } finally {
    await fh.close();
  }
  if (!container) throw new AudioError('The file is not an MP3, AAC, M4A or Ogg audio file');
  let durationSeconds: number | null = null;
  if (container === 'm4a') {
    try {
      durationSeconds = (await readVideo(file)).durationSeconds;
    } catch (err) {
      if (err instanceof VideoError) throw new AudioError('The file is not a valid M4A audio file');
      throw err;
    }
  }
  return { container, mimeType: MIME[container], durationSeconds };
}
