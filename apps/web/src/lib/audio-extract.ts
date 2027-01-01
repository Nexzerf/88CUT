'use client';

/**
 * Pulls the sound out of a video without reading the whole file into memory.
 * A one-minute 4K phone clip is several hundred MB, but its audio track is ~1 MB,
 * so we copy that track into a tiny file first and decode only that.
 */

export const MIX_SAMPLE_RATE = 48000;

async function decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  // An offline context can decode without a user gesture, unlike AudioContext on iOS.
  const ctx = new OfflineAudioContext(2, 1, MIX_SAMPLE_RATE);
  return ctx.decodeAudioData(bytes);
}

/** Shifts audio so that sample 0 lines up with t=0 of the video. */
function padStart(buffer: AudioBuffer, seconds: number): AudioBuffer {
  const lead = Math.round(seconds * buffer.sampleRate);
  if (lead < buffer.sampleRate * 0.01) return buffer;
  const out = new AudioBuffer({
    length: buffer.length + lead,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: buffer.sampleRate,
  });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.copyToChannel(buffer.getChannelData(c), c, lead);
  }
  return out;
}

async function decodeAudioTrackOnly(blob: Blob): Promise<AudioBuffer | null> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS });
  try {
    const tracks = await input.getAudioTracks();
    if (tracks.length === 0) return null;
    // Recent iPhones add a second spatial-audio track that browsers cannot decode.
    let track = tracks[0];
    let codec = await track.getCodec();
    for (const t of tracks) {
      const c = await t.getCodec();
      if (c) {
        track = t;
        codec = c;
        break;
      }
    }
    if (!codec) throw new Error('unknown audio codec');

    const isWebCodec = codec === 'opus' || codec === 'vorbis';
    const isPcm = codec.startsWith('pcm');
    const target = new mb.BufferTarget();
    const output = new mb.Output({
      format: isWebCodec
        ? new mb.WebMOutputFormat()
        : isPcm
          ? new mb.WavOutputFormat()
          : new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });
    const firstTimestamp = await track.getFirstTimestamp();
    const conversion = await mb.Conversion.init({
      input,
      output,
      video: { discard: true },
      audio: (t) => (t.id === track.id ? {} : { discard: true }),
      showWarnings: false,
    });
    if (!conversion.isValid) throw new Error('audio track cannot be copied');
    await conversion.execute();
    if (!target.buffer) throw new Error('empty audio track');
    return padStart(await decode(target.buffer), firstTimestamp);
  } finally {
    input.dispose();
  }
}

/** Returns null when the clip has no sound at all. */
export async function extractAudio(blob: Blob): Promise<AudioBuffer | null> {
  try {
    return await decodeAudioTrackOnly(blob);
  } catch (err) {
    console.warn('[88CUT] Audio track copy failed, decoding the whole file:', err);
    if (blob.size > 400 * 1024 * 1024) return null;
    try {
      return await decode(await blob.arrayBuffer());
    } catch {
      return null;
    }
  }
}

/** Mono 16 kHz samples, the input format of every Whisper-family model. */
export async function toMono16k(buffer: AudioBuffer): Promise<Float32Array> {
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(buffer.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0);
  return (await offline.startRendering()).getChannelData(0);
}
