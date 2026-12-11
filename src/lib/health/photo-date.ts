/**
 * Reads the day a photo was taken from its EXIF data (DateTimeOriginal, else DateTime), in the
 * browser, as YYYY-MM-DD. Works for JPEGs, which is what iPhone hands the web picker by default.
 * Returns null when the file has no usable date (HEIC, screenshots, stripped metadata).
 */
export async function photoTakenOn(file: File): Promise<string | null> {
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    return exifDate(new DataView(buf));
  } catch {
    return null;
  }
}

export function exifDate(v: DataView): string | null {
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null; // not a JPEG
  let off = 2;
  while (off + 4 <= v.byteLength) {
    const marker = v.getUint16(off);
    if ((marker & 0xff00) !== 0xff00) return null;
    const size = v.getUint16(off + 2);
    if (marker === 0xffe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966 /* "Exif" */) {
      return fromTiff(v, off + 10);
    }
    if (marker === 0xffda) return null; // image data starts; no EXIF
    off += 2 + size;
  }
  return null;
}

function fromTiff(v: DataView, t: number): string | null {
  const le = v.getUint16(t) === 0x4949;
  const u16 = (o: number) => v.getUint16(t + o, le);
  const u32 = (o: number) => v.getUint32(t + o, le);
  const ascii = (o: number, n: number) => {
    let s = "";
    for (let i = 0; i < n && t + o + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(t + o + i));
    return s;
  };
  // Returns tag -> value offset (for ASCII) or the raw 32-bit value (for pointers).
  const ifd = (o: number) => {
    const out = new Map<number, number>();
    if (t + o + 2 > v.byteLength) return out;
    const n = u16(o);
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      if (t + e + 12 > v.byteLength) break;
      const tag = u16(e);
      out.set(tag, u32(e + 8));
    }
    return out;
  };
  const toYmd = (s: string) => {
    const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(s);
    if (!m || m[1] === "0000") return null;
    return `${m[1]}-${m[2]}-${m[3]}`;
  };
  const ifd0 = ifd(u32(4));
  const exifPtr = ifd0.get(0x8769);
  if (exifPtr != null) {
    const original = ifd(exifPtr).get(0x9003); // DateTimeOriginal
    if (original != null) {
      const d = toYmd(ascii(original, 19));
      if (d) return d;
    }
  }
  const dt = ifd0.get(0x0132); // DateTime
  return dt != null ? toYmd(ascii(dt, 19)) : null;
}
