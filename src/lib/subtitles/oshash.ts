const HASH_CHUNK_BYTES = 65_536;

/**
 * Computes the standard 64-bit OpenSubtitles hash (`oshash`) from file size
 * plus the first and last 64 KiB slices (16-char lowercase hex).
 */
export function computeOshashFromSlices(
  fileSize: number,
  headBytes: Uint8Array,
  tailBytes: Uint8Array,
): string {
  let hash = BigInt(fileSize);
  const mask = 0xffff_ffff_ffff_ffffn;

  const addChunk = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const words = Math.floor(bytes.byteLength / 8);
    for (let i = 0; i < words; i++) {
      hash = (hash + view.getBigUint64(i * 8, true)) & mask;
    }
  };

  addChunk(headBytes);
  addChunk(tailBytes);
  return hash.toString(16).padStart(16, "0");
}

export async function computeFileOshash(file: Blob): Promise<string | null> {
  if (!file || file.size < HASH_CHUNK_BYTES) return null;
  const headBuf = await file.slice(0, HASH_CHUNK_BYTES).arrayBuffer();
  const tailBuf = await file.slice(Math.max(0, file.size - HASH_CHUNK_BYTES), file.size).arrayBuffer();
  return computeOshashFromSlices(file.size, new Uint8Array(headBuf), new Uint8Array(tailBuf));
}
