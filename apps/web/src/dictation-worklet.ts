// Standalone audio rendering thread. Transfer complete frames, never record to disk.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  ctor: typeof AudioWorkletProcessor,
): void;
class SpeechFrames extends AudioWorkletProcessor {
  private samples = new Float32Array(1024);
  private count = 0;
  private active = true;
  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data === "resume") {
        this.active = true;
        return;
      }
      this.active = false;
      this.send();
      this.port.postMessage(data);
    };
  }
  private send() {
    if (!this.count) return;
    const pcm = this.samples.slice(0, this.count);
    this.port.postMessage(pcm, [pcm.buffer]);
    this.count = 0;
  }
  process(inputs: Float32Array[][]) {
    const channel = inputs[0]?.[0];
    if (channel && this.active) {
      for (const x of channel) {
        this.samples[this.count++] = x;
        if (this.count === this.samples.length) this.send();
      }
    }
    return true;
  }
}
registerProcessor("speech-frames", SpeechFrames);
export {};
