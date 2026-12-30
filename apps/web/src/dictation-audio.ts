import worklet from "./dictation-worklet.ts?worker&url";
// Short PCM frames work on desktop and mobile without splitting a compressed file.
export function wav(samples: Float32Array, rate: number) {
  const buf = new ArrayBuffer(44 + samples.length * 2),
    v = new DataView(buf);
  const str = (n: number, s: string) =>
    [...s].forEach((x, i) => v.setUint8(n + i, x.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, buf.byteLength - 8, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) =>
    v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, x * 32768)), true),
  );
  return new Blob([buf], { type: "audio/wav" });
}
export type Piece = { audio: Blob; pause: number; overlap: boolean };
export class Splitter {
  private frames: Float32Array[] = [];
  private active = false;
  private quiet = 0;
  private length = 0;
  private pause = 0;
  private overlap = false;
  constructor(
    private rate: number,
    private emit: (piece: Piece) => void,
  ) {}
  feed(data: Float32Array) {
    let power = 0,
      peak = 0;
    for (const x of data) {
      power += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    const voiced = power > data.length * 0.000006 || peak > 0.009;
    this.frames.push(data);
    this.length += data.length;
    if (!this.active && !voiced) {
      this.pause += (1000 * data.length) / this.rate;
      while (this.length > this.rate * 0.25)
        this.length -= this.frames.shift()!.length;
      return;
    }
    this.active = true;
    this.quiet = voiced ? 0 : this.quiet + data.length;
    if (this.quiet >= this.rate * 0.48) this.flush();
    else if (this.length >= this.rate * 7) this.flush(true);
  }
  flush(forced = false) {
    const all = new Float32Array(this.length);
    let n = 0;
    for (const frame of this.frames) {
      all.set(frame, n);
      n += frame.length;
    }
    const tail = forced ? all.slice(-Math.floor(this.rate * 0.28)) : null;
    const piece = this.active
      ? { audio: wav(all, this.rate), pause: this.pause, overlap: this.overlap }
      : null;
    this.pause = (1000 * this.quiet) / this.rate;
    this.overlap = forced;
    this.frames = tail ? [tail] : [];
    this.length = tail?.length ?? 0;
    this.active = false;
    this.quiet = 0;
    if (piece) this.emit(piece);
  }
}

export async function capture(
  emit: (piece: Piece) => void,
  interrupted: () => void,
  signal: AbortSignal,
) {
  const ctx = new AudioContext();
  let stream: MediaStream | undefined;
  let node: ScriptProcessorNode | undefined;
  let thread: AudioWorkletNode | undefined;
  let drain: (() => void) | undefined;
  let paused = false;
  const split = new Splitter(ctx.sampleRate, emit);
  function close() {
    if (thread) {
      thread.port.close();
      thread.disconnect();
    }
    drain?.();
    if (node) {
      node.onaudioprocess = null;
      node.disconnect();
    }
    for (const t of stream?.getTracks() ?? []) {
      t.onended = null;
      t.onmute = null;
      t.stop();
    }
    ctx.onstatechange = null;
    if (ctx.state !== "closed") void ctx.close().catch(() => {});
    signal.removeEventListener("abort", close);
  }
  signal.addEventListener("abort", close, { once: true });
  try {
    await ctx.resume();
    signal.throwIfAborted();
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    signal.throwIfAborted();
    const src = ctx.createMediaStreamSource(stream);
    if (ctx.audioWorklet) {
      try {
        await ctx.audioWorklet.addModule(worklet);
        thread = new AudioWorkletNode(ctx, "speech-frames", {
          channelCount: 1,
          channelCountMode: "explicit",
        });
      } catch {
        signal.throwIfAborted();
      }
    }
    signal.throwIfAborted();
    if (thread) {
      thread.port.onmessage = ({ data }) => {
        if (signal.aborted) return;
        if (data === "pause") split.flush();
        else if (data === "stop") drain?.();
        else if (data instanceof Float32Array) split.feed(data);
      };
      thread.onprocessorerror = interrupted;
      src.connect(thread);
      thread.connect(ctx.destination);
    } else {
      node = ctx.createScriptProcessor(1024, 1, 1);
      node.onaudioprocess = (e) => {
        if (!paused && !signal.aborted)
          split.feed(e.inputBuffer.getChannelData(0).slice());
      };
      src.connect(node);
      node.connect(ctx.destination);
    }
    stream.getAudioTracks()[0]!.onended = interrupted;
    stream.getAudioTracks()[0]!.onmute = () => {
      if (!paused) interrupted();
    };
    ctx.onstatechange = () => {
      if (!paused && ctx.state !== "running") interrupted();
    };
    return {
      pause(value: boolean) {
        paused = value;
        for (const track of stream!.getAudioTracks()) track.enabled = !paused;
        if (thread) thread.port.postMessage(value ? "pause" : "resume");
        else if (value) split.flush();
        if (!value) void ctx.resume().catch(interrupted);
      },
      async stop() {
        paused = true;
        if (thread) {
          const port = thread.port;
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 500);
            drain = () => {
              clearTimeout(timer);
              resolve();
            };
            port.postMessage("stop");
          });
        }
        close();
        if (!signal.aborted) split.flush();
      },
    };
  } catch (e) {
    close();
    throw e;
  }
}
