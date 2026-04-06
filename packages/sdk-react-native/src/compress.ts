/**
 * Galacha React Native SDK - Compression
 * Uses pako for gzip compression (pure JS, works in React Native)
 */

import pako from 'pako';

export interface CompressResult {
  body: Uint8Array | string;
  compressed: boolean;
}

/**
 * Compress data using gzip
 * Returns compressed Uint8Array if successful, original string if not
 */
export function compress(data: string): CompressResult {
  try {
    const compressed = pako.gzip(data);
    return { body: compressed, compressed: true };
  } catch {
    // If compression fails, return original data
    return { body: data, compressed: false };
  }
}

/**
 * Decompress gzipped data (for testing purposes)
 */
export function decompress(data: Uint8Array): string {
  const decompressed = pako.ungzip(data, { to: 'string' });
  return decompressed;
}
