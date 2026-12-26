"use client";

/**
 * Encode des échantillons mono `Float32Array` (sortie 16 kHz du VAD local) en
 * un `Blob` RIFF/WAVE PCM 16 bits valide pour `/api/audio/transcriptions`.
 */
export function encodeFloat32PcmToWavBlob(
  samples: Float32Array,
  sampleRate = 16_000
): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // taille sous-chunk PCM
  view.setUint16(20, 1, true); // format PCM linéaire
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (const sample of samples) {
    const s = Math.max(-1, Math.min(1, sample));
    view.setInt16(offset, s < 0 ? s * 0x80_00 : s * 0x7f_ff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}
