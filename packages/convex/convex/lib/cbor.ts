export type CborValue =
  | number
  | string
  | Uint8Array
  | boolean
  | null
  | CborValue[]
  | Map<CborValue, CborValue>;

const MAX_DEPTH = 8;
const MAX_ITEMS = 64;

class Reader {
  offset = 0;

  constructor(private readonly bytes: Uint8Array) {}

  take(count: number) {
    if (count < 0 || this.offset + count > this.bytes.length) {
      throw new Error("CBOR value is truncated.");
    }
    const slice = this.bytes.subarray(this.offset, this.offset + count);
    this.offset += count;
    return slice;
  }
}

function readLength(reader: Reader, info: number) {
  if (info < 24) {
    return info;
  }
  if (info === 24) {
    return reader.take(1)[0] ?? 0;
  }
  if (info === 25) {
    const bytes = reader.take(2);
    return ((bytes[0] ?? 0) << 8) | (bytes[1] ?? 0);
  }
  if (info === 26) {
    const bytes = reader.take(4);
    const value =
      ((bytes[0] ?? 0) * 2 ** 24) + ((bytes[1] ?? 0) << 16) + ((bytes[2] ?? 0) << 8) + (bytes[3] ?? 0);
    if (value > 1_000_000) {
      throw new Error("CBOR value is too large.");
    }
    return value;
  }
  throw new Error("CBOR integer is not supported.");
}

function decodeValue(reader: Reader, depth: number): CborValue {
  if (depth > MAX_DEPTH) {
    throw new Error("CBOR value is too deep.");
  }
  const initial = reader.take(1)[0] ?? 0;
  const major = initial >> 5;
  const info = initial & 31;
  if (info === 31) {
    throw new Error("Indefinite CBOR is not supported.");
  }
  if (major === 0) {
    return readLength(reader, info);
  }
  if (major === 1) {
    return -1 - readLength(reader, info);
  }
  if (major === 2) {
    return new Uint8Array(reader.take(readLength(reader, info)));
  }
  if (major === 3) {
    const bytes = reader.take(readLength(reader, info));
    return new TextDecoder().decode(bytes);
  }
  if (major === 4) {
    const count = readLength(reader, info);
    if (count > MAX_ITEMS) {
      throw new Error("CBOR array is too large.");
    }
    const items: CborValue[] = [];
    for (let index = 0; index < count; index += 1) {
      items.push(decodeValue(reader, depth + 1));
    }
    return items;
  }
  if (major === 5) {
    const count = readLength(reader, info);
    if (count > MAX_ITEMS) {
      throw new Error("CBOR map is too large.");
    }
    const map = new Map<CborValue, CborValue>();
    for (let index = 0; index < count; index += 1) {
      const key = decodeValue(reader, depth + 1);
      const value = decodeValue(reader, depth + 1);
      map.set(key, value);
    }
    return map;
  }
  if (major === 6) {
    readLength(reader, info);
    return decodeValue(reader, depth + 1);
  }
  if (major === 7 && info === 20) {
    return false;
  }
  if (major === 7 && info === 21) {
    return true;
  }
  if (major === 7 && (info === 22 || info === 23)) {
    return null;
  }
  throw new Error("CBOR value is not supported.");
}

export function cborDecode(bytes: Uint8Array) {
  const reader = new Reader(bytes);
  const value = decodeValue(reader, 0);
  return { value, consumed: reader.offset, total: bytes.length };
}

export function cborMapGet(map: Map<CborValue, CborValue>, key: CborValue) {
  for (const [candidate, value] of map) {
    if (candidate === key) {
      return value;
    }
    if (typeof candidate === "number" && typeof key === "number" && candidate === key) {
      return value;
    }
  }
  return undefined;
}

function encodeHead(major: number, value: number, out: number[]) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new Error("CBOR integer is not supported.");
  }
  if (value < 24) {
    out.push((major << 5) | value);
    return;
  }
  if (value < 256) {
    out.push((major << 5) | 24, value);
    return;
  }
  if (value < 65536) {
    out.push((major << 5) | 25, (value >> 8) & 255, value & 255);
    return;
  }
  out.push((major << 5) | 26, (value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
}

function encodeValue(value: CborValue, out: number[], depth: number) {
  if (depth > MAX_DEPTH) {
    throw new Error("CBOR value is too deep.");
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new Error("CBOR integer is not supported.");
    }
    if (value >= 0) {
      encodeHead(0, value, out);
      return;
    }
    encodeHead(1, -1 - value, out);
    return;
  }
  if (typeof value === "string") {
    const bytes = new TextEncoder().encode(value);
    encodeHead(3, bytes.length, out);
    for (const byte of bytes) {
      out.push(byte);
    }
    return;
  }
  if (value instanceof Uint8Array) {
    encodeHead(2, value.length, out);
    for (const byte of value) {
      out.push(byte);
    }
    return;
  }
  if (typeof value === "boolean") {
    out.push((7 << 5) | (value ? 21 : 20));
    return;
  }
  if (value === null) {
    out.push((7 << 5) | 22);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_ITEMS) {
      throw new Error("CBOR array is too large.");
    }
    encodeHead(4, value.length, out);
    for (const item of value) {
      encodeValue(item, out, depth + 1);
    }
    return;
  }
  if (value.size > MAX_ITEMS) {
    throw new Error("CBOR map is too large.");
  }
  encodeHead(5, value.size, out);
  for (const [key, item] of value) {
    encodeValue(key, out, depth + 1);
    encodeValue(item, out, depth + 1);
  }
}

export function cborEncode(value: CborValue) {
  const out: number[] = [];
  encodeValue(value, out, 0);
  return Uint8Array.from(out);
}
