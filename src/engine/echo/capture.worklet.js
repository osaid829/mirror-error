const TARGET_RATE = 16000;
const BLOCK = 512;

class AudioCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.source = new Float32Array(8192);
    this.sourceLength = 0;
    this.sourcePosition = 0;
    this.target = new Float32Array(BLOCK);
    this.targetLength = 0;
    this.ratio = sampleRate / TARGET_RATE;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input?.length) return true;
    if (this.sourceLength + input.length > this.source.length) {
      const keepFrom = Math.min(Math.floor(this.sourcePosition), this.sourceLength);
      this.source.copyWithin(0, keepFrom, this.sourceLength);
      this.sourceLength -= keepFrom;
      this.sourcePosition -= keepFrom;
    }
    this.source.set(input, this.sourceLength);
    this.sourceLength += input.length;
    while (this.sourcePosition + 1 < this.sourceLength) {
      const left = Math.floor(this.sourcePosition);
      const fraction = this.sourcePosition - left;
      this.target[this.targetLength++] = this.source[left] * (1 - fraction) + this.source[left + 1] * fraction;
      this.sourcePosition += this.ratio;
      if (this.targetLength === BLOCK) {
        this.port.postMessage({ type: "audio", data: this.target.slice() });
        this.targetLength = 0;
      }
    }
    return true;
  }
}

registerProcessor("audio-capture-processor", AudioCaptureProcessor);
