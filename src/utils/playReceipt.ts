// src/utils/playReceipt.ts - Checks that a purchase receipt was signed by Google Play
//
// Tools like Lucky Patcher answer the game in the name of Google Play and say "purchased". They cannot sign that
// answer, because only Google has the private key. The check is written here in plain code on purpose: those tools
// switch off the signature check that is built into Android.

export interface PlayReceipt {
  packageName: string;
  productIds: string[];
  /** The same for every copy of one purchase. */
  transactionKey: string;
  /** Short fingerprint of Google's purchase token. Every purchase has its own. Empty when the token is missing. */
  purchaseKey: string;
  /** Who bought it, as the game told Google Play before the payment. null: nobody was named. */
  buyerId: string | null;
  isPending: boolean;
}

interface RsaPublicKey {
  modulus: bigint;
  exponent: bigint;
  byteLength: number;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const RSA_OID_HEX = '06092a864886f70d010101';
/** The fixed bytes in front of a SHA-1 hash in an RSASSA-PKCS1-v1_5 signature. */
const SHA1_PREFIX_HEX = '3021300906052b0e03021a05000414';
const MIN_KEY_BYTES = 128;
const PENDING_STATE = 4;

function decodeBase64(text: string): number[] {
  const clean = text.replace(/\s+/g, '');
  if (clean.length === 0 || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    throw new Error('Not base64');
  }
  const bytes: number[] = [];
  let bits = 0;
  let bitCount = 0;
  for (const char of clean.replace(/=+$/, '')) {
    bits = ((bits << 6) | BASE64_CHARS.indexOf(char)) & 0xffff;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes.push((bits >> bitCount) & 0xff);
    }
  }
  return bytes;
}

function encodeUtf8(text: string): number[] {
  const bytes: number[] = [];
  const encoded = encodeURIComponent(text);
  for (let i = 0; i < encoded.length; i++) {
    if (encoded[i] === '%') {
      bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(encoded.charCodeAt(i));
    }
  }
  return bytes;
}

const toHex = (bytes: number[]): string => bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
const toBigInt = (bytes: number[]): bigint => BigInt(`0x${toHex(bytes) || '0'}`);

function sha1Hex(message: number[]): string {
  const rotate = (value: number, by: number) => (value << by) | (value >>> (32 - by));
  const bytes = [...message, 0x80];
  while (bytes.length % 64 !== 56) bytes.push(0);
  const bitLength = message.length * 8;
  bytes.push(0, 0, 0, Math.floor(bitLength / 2 ** 32) & 0xff);
  bytes.push((bitLength >>> 24) & 0xff, (bitLength >>> 16) & 0xff, (bitLength >>> 8) & 0xff, bitLength & 0xff);

  const hash = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let start = 0; start < bytes.length; start += 64) {
    const words: number[] = [];
    for (let i = 0; i < 80; i++) {
      const at = start + i * 4;
      words[i] =
        i < 16
          ? (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]
          : rotate(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1);
    }
    let [a, b, c, d, e] = hash;
    for (let i = 0; i < 80; i++) {
      const [mix, constant] =
        i < 20
          ? [(b & c) | (~b & d), 0x5a827999]
          : i < 40
          ? [b ^ c ^ d, 0x6ed9eba1]
          : i < 60
          ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc]
          : [b ^ c ^ d, 0xca62c1d6];
      const next = (rotate(a, 5) + mix + e + constant + words[i]) | 0;
      e = d;
      d = c;
      c = rotate(b, 30);
      b = a;
      a = next;
    }
    [a, b, c, d, e].forEach((value, i) => {
      hash[i] = (hash[i] + value) | 0;
    });
  }
  return hash.map((word) => (word >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Reads one DER element: its content, and where the next element starts. */
function readDer(bytes: number[], start: number, tag: number): { content: number[]; end: number } {
  if (bytes[start] !== tag) throw new Error('Unexpected key format');
  let length = bytes[start + 1];
  let at = start + 2;
  if (length & 0x80) {
    const lengthBytes = length & 0x7f;
    length = 0;
    for (let i = 0; i < lengthBytes; i++) length = length * 256 + bytes[at + i];
    at += lengthBytes;
  }
  const end = at + length;
  if (!(end <= bytes.length)) throw new Error('Key is cut off');
  return { content: bytes.slice(at, end), end };
}

function parsePublicKey(keyBase64: string): RsaPublicKey {
  const SEQUENCE = 0x30;
  const INTEGER = 0x02;
  const BIT_STRING = 0x03;
  const outer = readDer(decodeBase64(keyBase64), 0, SEQUENCE).content;
  const algorithm = readDer(outer, 0, SEQUENCE);
  if (!toHex(algorithm.content).startsWith(RSA_OID_HEX)) throw new Error('Not an RSA key');
  // The first byte of a bit string counts its unused bits
  const numbers = readDer(readDer(outer, algorithm.end, BIT_STRING).content.slice(1), 0, SEQUENCE).content;
  const modulus = readDer(numbers, 0, INTEGER);
  const exponent = readDer(numbers, modulus.end, INTEGER);
  const modulusBytes = modulus.content[0] === 0 ? modulus.content.slice(1) : modulus.content;
  if (modulusBytes.length < MIN_KEY_BYTES) throw new Error('Key is too short');
  return {
    modulus: toBigInt(modulusBytes),
    exponent: toBigInt(exponent.content),
    byteLength: modulusBytes.length,
  };
}

function powerModulo(base: bigint, exponent: bigint, modulus: bigint): bigint {
  const zero = BigInt(0);
  const one = BigInt(1);
  let result = one;
  let factor = base % modulus;
  for (let rest = exponent; rest > zero; rest >>= one) {
    if (rest & one) result = (result * factor) % modulus;
    factor = (factor * factor) % modulus;
  }
  return result;
}

function isSignedBy(key: RsaPublicKey, text: string, signatureBase64: string): boolean {
  const signature = decodeBase64(signatureBase64);
  if (signature.length !== key.byteLength) return false;
  const value = toBigInt(signature);
  if (value >= key.modulus) return false;
  const actual = powerModulo(value, key.exponent, key.modulus)
    .toString(16)
    .padStart(key.byteLength * 2, '0');
  // Compared as a whole, so nothing can hide inside the padding
  const ending = `00${SHA1_PREFIX_HEX}${sha1Hex(encodeUtf8(text))}`;
  return actual === `0001${ending.padStart(key.byteLength * 2 - 4, 'f')}`;
}

export function isPlayLicenseKey(keyBase64: string): boolean {
  try {
    return Boolean(parsePublicKey(keyBase64));
  } catch {
    return false;
  }
}

/**
 * Returns what Google Play signed, or null when the receipt is missing, changed, or not signed by Google.
 * Only trust these values: everything else about a purchase can be made up on the phone.
 */
export function readPlayReceipt(
  signedText: string | null | undefined,
  signatureBase64: string | null | undefined,
  licenseKey: string
): PlayReceipt | null {
  if (!signedText || !signatureBase64) return null;
  try {
    if (!isSignedBy(parsePublicKey(licenseKey), signedText, signatureBase64)) return null;
    const data = JSON.parse(signedText);
    const transactionKey = String(data.orderId || data.purchaseToken || '').trim();
    if (!transactionKey) return null;
    return {
      packageName: String(data.packageName ?? ''),
      productIds: Array.isArray(data.productIds) ? data.productIds.map(String) : [String(data.productId ?? '')],
      transactionKey,
      purchaseKey: data.purchaseToken ? sha1Hex(encodeUtf8(String(data.purchaseToken))).slice(0, 20) : '',
      buyerId: data.obfuscatedAccountId ? String(data.obfuscatedAccountId) : null,
      // Google's own billing library reads every other state as purchased
      isPending: data.purchaseState === PENDING_STATE,
    };
  } catch {
    return null;
  }
}
