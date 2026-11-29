import { crc32, deflateRawSync } from 'node:zlib';

/**
 * Builds small but real APK files for tests: a ZIP holding a binary (AXML) AndroidManifest.xml in
 * the format aapt2 writes. Android's tools aren't available to tests, so this writes the format.
 */

type Value = string | number | { ref: number };
interface Element {
  name: string;
  attrs: Record<string, Value>;
  children?: Element[];
}

const ANDROID_NS = 'http://schemas.android.com/apk/res/android';
const TYPE_REFERENCE = 0x01;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;

function chunk(type: number, headerSize: number, header: Buffer, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt16LE(type, 0);
  head.writeUInt16LE(headerSize, 2);
  head.writeUInt32LE(8 + header.length + body.length, 4);
  return Buffer.concat([head, header, body]);
}

function stringPool(strings: string[]): Buffer {
  const offsets = Buffer.alloc(4 * strings.length);
  const data: Buffer[] = [];
  let at = 0;
  strings.forEach((s, i) => {
    offsets.writeUInt32LE(at, 4 * i);
    const b = Buffer.alloc(2 + 2 * s.length + 2);
    b.writeUInt16LE(s.length, 0);
    b.write(s, 2, 'utf16le');
    data.push(b);
    at += b.length;
  });
  let body = Buffer.concat([offsets, ...data]);
  if (body.length % 4) body = Buffer.concat([body, Buffer.alloc(4 - (body.length % 4))]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(strings.length, 0);
  header.writeUInt32LE(0, 4); // styles
  header.writeUInt32LE(0, 8); // UTF-16
  header.writeUInt32LE(28 + offsets.length, 12);
  header.writeUInt32LE(0, 16);
  return chunk(0x0001, 28, header, body);
}

export function binaryManifest(root: Element): Buffer {
  const strings: string[] = [];
  const idx = (s: string) => {
    let i = strings.indexOf(s);
    if (i < 0) i = strings.push(s) - 1;
    return i;
  };
  const nsPrefix = idx('android');
  const nsUri = idx(ANDROID_NS);
  const nodes: Buffer[] = [];
  const lineHeader = () => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(1, 0);
    h.writeInt32LE(-1, 4);
    return h;
  };
  const ns = (type: number) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(nsPrefix, 0);
    b.writeUInt32LE(nsUri, 4);
    return chunk(type, 16, lineHeader(), b);
  };
  const walk = (e: Element, top: boolean) => {
    const attrs = Object.entries(e.attrs);
    const ext = Buffer.alloc(20 + 20 * attrs.length);
    ext.writeInt32LE(-1, 0);
    ext.writeUInt32LE(idx(e.name), 4);
    ext.writeUInt16LE(20, 8);
    ext.writeUInt16LE(20, 10);
    ext.writeUInt16LE(attrs.length, 12);
    attrs.forEach(([name, value], i) => {
      const o = 20 + 20 * i;
      ext.writeInt32LE(top && name === 'package' ? -1 : nsUri, o);
      ext.writeUInt32LE(idx(name), o + 4);
      ext.writeUInt16LE(8, o + 12);
      if (typeof value === 'string') {
        const s = idx(value);
        ext.writeInt32LE(s, o + 8);
        ext.writeUInt8(TYPE_STRING, o + 15);
        ext.writeUInt32LE(s, o + 16);
      } else {
        ext.writeInt32LE(-1, o + 8);
        ext.writeUInt8(typeof value === 'number' ? TYPE_INT_DEC : TYPE_REFERENCE, o + 15);
        ext.writeUInt32LE(typeof value === 'number' ? value : value.ref, o + 16);
      }
    });
    nodes.push(chunk(0x0102, 16, lineHeader(), ext));
    for (const c of e.children ?? []) walk(c, false);
    const end = Buffer.alloc(8);
    end.writeInt32LE(-1, 0);
    end.writeUInt32LE(idx(e.name), 4);
    nodes.push(chunk(0x0103, 16, lineHeader(), end));
  };
  walk(root, true);
  const body = Buffer.concat([stringPool(strings), ns(0x0100), ...nodes, ns(0x0101)]);
  return chunk(0x0003, 8, Buffer.alloc(0), body);
}

/** A ZIP of the given files, deflated like an APK. */
export function zip(files: Record<string, Buffer>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const packed = deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBuf.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    central.push(entry, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/** An installable-looking APK for `packageName` at `versionCode`. */
export function fakeApk(opts: { packageName: string; versionCode: number; versionName?: string; label?: Value; minSdk?: number; padding?: number }): Buffer {
  const manifest = binaryManifest({
    name: 'manifest',
    attrs: { versionCode: opts.versionCode, versionName: opts.versionName ?? `${opts.versionCode}.0`, package: opts.packageName },
    children: [
      { name: 'uses-sdk', attrs: { minSdkVersion: opts.minSdk ?? 24, targetSdkVersion: 34 } },
      { name: 'application', attrs: { label: opts.label ?? 'Test App', icon: { ref: 0x7f080001 } } },
    ],
  });
  return zip({ 'AndroidManifest.xml': manifest, 'classes.dex': Buffer.alloc(opts.padding ?? 1024, 7) });
}
