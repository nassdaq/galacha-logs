/// Galacha Flutter SDK - Compression
/// Uses dart:io gzip for compression

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

/// Result of compression operation
class CompressResult {
  final Uint8List body;
  final bool compressed;

  CompressResult({required this.body, required this.compressed});
}

/// Compress data using gzip
CompressResult compress(String data) {
  try {
    final bytes = utf8.encode(data);
    final compressed = gzip.encode(bytes);
    return CompressResult(
      body: Uint8List.fromList(compressed),
      compressed: true,
    );
  } catch (e) {
    // If compression fails, return original data as bytes
    return CompressResult(
      body: Uint8List.fromList(utf8.encode(data)),
      compressed: false,
    );
  }
}

/// Decompress gzipped data (for testing purposes)
String decompress(Uint8List data) {
  final decompressed = gzip.decode(data);
  return utf8.decode(decompressed);
}
