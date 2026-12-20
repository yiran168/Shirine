export const audioSizeLimit = 50 * 1024 * 1024;
// Preserve fingerprint matching for existing preset tracks. Larger files
// are streamed straight into the selected bucket with opaque random keys.
export const streamAudioAt = 10 * 1024 * 1024;
export const audioTypes: Record<string,string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
  "audio/aac": "aac",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/mp4": "m4a",
};

export function validateAudioMagicBytes(buffer: ArrayBuffer, mime: string): boolean {
  if (buffer.byteLength < 4) return false;
  const bytes = new Uint8Array(buffer.slice(0, 16));
  if (mime.includes("flac")) {
    return bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43;
  }
  if (mime.includes("ogg")) {
    return bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
  }
  if (mime.includes("wav")) {
    return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WAVE";
  }
  if (mime.includes("mp3") || mime.includes("mpeg")) {
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true; // ID3
    if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return true; // MPEG frame sync
    return false;
  }
  if (mime.includes("aac")) {
    return bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0; // ADTS sync and layer
  }
  if (mime.includes("m4a") || mime.includes("mp4")) {
    return bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === "ftyp";
  }
  return false;
}
