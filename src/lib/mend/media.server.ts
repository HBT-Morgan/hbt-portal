import { ALL_FORMATS, CustomSource, Input, EncodedPacketSink, EncodedAudioPacketSource, Output, BufferTarget, Mp3OutputFormat, Mp4OutputFormat, WavOutputFormat } from "mediabunny";
import { TRANSCRIPT_SECONDS_PER_BATCH } from "./processing";

export const MEDIA_TOO_LARGE = "This recording is too large to transcribe. Try compressing it or splitting it into smaller files.";
/** Remux just the next audio segment. No decoding, native binaries, video frames, or whole-file download. */
export async function readAudioSegment(url: string, size: number, start: number) {
  if (size > 200 * 1024 * 1024) throw new Error(MEDIA_TOO_LARGE);
  const input = new Input({ formats: ALL_FORMATS, source: new CustomSource({
    getSize: () => size, maxCacheSize: 4 * 1024 * 1024,
    read: async (from, to) => {
      const r = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` } });
      if (r.status !== 206) { await r.body?.cancel(); throw new Error("Could not read a portion of this recording. Try splitting it into smaller files."); }
      return new Uint8Array(await r.arrayBuffer());
    },
  }) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error("This file has no audio track to transcribe.");
    const codec = await track.getCodec(), config = await track.getDecoderConfig();
    if (!codec || !config) throw new Error("Could not read this recording. Try exporting it as MP3 or WAV.");
    const total = await track.computeDuration();
    if (!Number.isFinite(total) || total <= 0) throw new Error("This recording has no readable audio.");
    if (total > 6 * 60 * 60) throw new Error(MEDIA_TOO_LARGE);
    const end = Math.min(total, start + TRANSCRIPT_SECONDS_PER_BATCH);
    const format = codec === "mp3" ? new Mp3OutputFormat() : codec.startsWith("pcm") ? new WavOutputFormat() : new Mp4OutputFormat();
    const target = new BufferTarget(), output = new Output({ format, target });
    const source = new EncodedAudioPacketSource(codec);
    output.addAudioTrack(source); await output.start();
    const sink = new EncodedPacketSink(track), first = await sink.getPacket(start) ?? await sink.getFirstPacket();
    if (!first) throw new Error("Could not read the next audio segment.");
    let bytes = 0;
    for await (const packet of sink.packets(first)) {
      if (packet.timestamp >= end) break;
      if (packet.timestamp + packet.duration <= start) continue;
      bytes += packet.data.byteLength;
      if (bytes > 20 * 1024 * 1024) { await output.cancel(); throw new Error(MEDIA_TOO_LARGE); }
      await source.add(packet.clone({ timestamp: Math.max(0, packet.timestamp - start) }), { decoderConfig: config });
    }
    source.close(); await output.finalize();
    if (!target.buffer) throw new Error("Could not prepare this recording for transcription.");
    const ext = codec === "mp3" ? "mp3" : codec.startsWith("pcm") ? "wav" : "m4a";
    return { file: new File([target.buffer], `segment.${ext}`, { type: ext === "mp3" ? "audio/mpeg" : ext === "wav" ? "audio/wav" : "audio/mp4" }), end, total };
  } finally { input.dispose(); }
}