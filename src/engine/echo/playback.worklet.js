const SOURCE_RATE = 24000;
const MAX_QUEUED_CHUNKS = 32;

class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.audioQueue = [];
    this.sourceStep = SOURCE_RATE / sampleRate;
    this.port.onmessage = event => {
      if (event.data === "interrupt") {
        this.audioQueue.length = 0;
        return;
      }
      if (event.data instanceof Float32Array) {
        if (this.audioQueue.length >= MAX_QUEUED_CHUNKS) this.audioQueue.shift();
        this.audioQueue.push({ data: event.data, position: 0 });
      }
    };
  }

  process(_inputs, outputs) {
    const channel = outputs[0]?.[0];
    if (!channel) return true;
    channel.fill(0);
    let outputIndex = 0;
    while (outputIndex < channel.length && this.audioQueue.length) {
      const chunk = this.audioQueue[0];
      while (outputIndex < channel.length && chunk.position < chunk.data.length) {
        const left = Math.floor(chunk.position);
        const right = Math.min(left + 1, chunk.data.length - 1);
        const fraction = chunk.position - left;
        channel[outputIndex++] = chunk.data[left] * (1 - fraction) + chunk.data[right] * fraction;
        chunk.position += this.sourceStep;
      }
      if (chunk.position >= chunk.data.length) this.audioQueue.shift();
    }
    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);
