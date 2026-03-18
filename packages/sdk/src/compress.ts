/**
 * Compress a string payload using the CompressionStream API (gzip).
 * Returns the original string if CompressionStream is not available.
 */
export async function compress(data: string): Promise<{ body: Blob | string; compressed: boolean }> {
  if (typeof CompressionStream === 'undefined') {
    return { body: data, compressed: false };
  }

  try {
    const encoder = new TextEncoder();
    const stream = new Blob([encoder.encode(data)])
      .stream()
      .pipeThrough(new CompressionStream('gzip'));

    const compressedBlob = await new Response(stream).blob();
    return { body: compressedBlob, compressed: true };
  } catch {
    // Fall back to uncompressed if anything goes wrong
    return { body: data, compressed: false };
  }
}
