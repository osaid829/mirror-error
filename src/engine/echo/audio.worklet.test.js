import { beforeEach, describe, expect, it, vi } from "vitest";

class TestAudioWorkletProcessor {
  constructor() {
    this.sent = [];
    this.port = { postMessage: value => this.sent.push(value), onmessage: null };
  }
}

describe("ECHO PCM AudioWorklets", () => {
  beforeEach(() => {
    vi.resetModules();
    globalThis.AudioWorkletProcessor = TestAudioWorkletProcessor;
    globalThis.registerProcessor = (_name, Processor) => { globalThis.__registeredProcessor = Processor; };
  });

  it("resamples arbitrary browser capture rate to 16 kHz PCM blocks", async () => {
    globalThis.sampleRate = 48000;
    await import("./capture.worklet.js");
    const Processor = globalThis.__registeredProcessor;
    const processor = new Processor();
    for (let block = 0; block < 38; block++) {
      const samples = Float32Array.from({ length: 128 }, (_, index) => Math.sin((block * 128 + index) * .01));
      processor.process([[samples]]);
    }
    expect(processor.sent).toHaveLength(3);
    expect(processor.sent.every(message => message.type === "audio" && message.data.length === 512)).toBe(true);
    expect(processor.sent.flatMap(message => [...message.data]).every(Number.isFinite)).toBe(true);
  });

  it("resamples 24 kHz playback, bounds its queue and clears queued audio on interruption", async () => {
    globalThis.sampleRate = 48000;
    await import("./playback.worklet.js");
    const Processor = globalThis.__registeredProcessor;
    const processor = new Processor();
    processor.port.onmessage({ data: new Float32Array(2400).fill(.25) });
    const output = new Float32Array(4864);
    for (let offset = 0; offset < output.length; offset += 128) processor.process([], [[output.subarray(offset, offset + 128)]]);
    expect(output.slice(0, 4800).every(value => value === .25)).toBe(true);
    expect(output.slice(4800).every(value => value === 0)).toBe(true);
    for (let i = 0; i < 40; i++) processor.port.onmessage({ data: new Float32Array(100).fill(.5) });
    expect(processor.audioQueue.length).toBe(32);
    processor.port.onmessage({ data: "interrupt" });
    expect(processor.audioQueue).toHaveLength(0);
  });

  it("unlocks capture before the permission prompt and sends live PCM after the first frame", async () => {
    const { EchoVoiceClient } = await import("./EchoVoiceClient.js");
    const wake = vi.fn(async function () { this.state = "running"; });
    let capture;
    const track = { stop: vi.fn(), addEventListener: vi.fn() };
    const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
    const getUserMedia = vi.fn(async () => {
      expect(wake).toHaveBeenCalledOnce();
      return stream;
    });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("WebSocket", { OPEN: 1 });
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      sampleRate = 48000;
      destination = {};
      resume = wake;
      close = vi.fn(async () => {});
      audioWorklet = { addModule: vi.fn(async () => {}) };
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    });
    vi.stubGlobal("AudioWorkletNode", class {
      constructor() { capture = this; }
      port = { onmessage: null };
      connect() {}
      disconnect() {}
    });
    const client = new EchoVoiceClient("", { invoke() {} });
    client.webSocket = { readyState: 1, send: vi.fn() };
    client.onMicrophoneChange = vi.fn();
    try {
      await client.startMicrophone();
      expect(client.onMicrophoneChange).not.toHaveBeenCalled();
      capture.port.onmessage({ data: { type: "audio", data: new Float32Array([1, -1]) } });
      expect(client.onMicrophoneChange).toHaveBeenCalledWith(true);
      expect(client.webSocket.send).not.toHaveBeenCalled();
      client.ready = true;
      capture.port.onmessage({ data: { type: "audio", data: new Float32Array([1, -1]) } });
      const message = JSON.parse(client.webSocket.send.mock.calls[0][0]);
      expect(message.realtimeInput.audio.mimeType).toBe("audio/pcm;rate=16000");
      expect([...atob(message.realtimeInput.audio.data)].map(c => c.charCodeAt(0))).toEqual([255, 127, 1, 128]);
    } finally {
      client.stopMicrophone();
      vi.unstubAllGlobals();
    }
  });

  it("stops microphone tracks and releases capture and playback nodes and contexts", async () => {
    globalThis.WebSocket = class { static OPEN = 1; };
    const { EchoVoiceClient } = await import("./EchoVoiceClient.js");
    const client = new EchoVoiceClient("", { invoke: () => ({ success: true }) });
    const stop = vi.fn();
    const captureDisconnect = vi.fn();
    const sourceDisconnect = vi.fn();
    const playerDisconnect = vi.fn();
    const captureClose = vi.fn(async () => {});
    const playbackClose = vi.fn(async () => {});
    client.mediaStream = { getAudioTracks: () => [{ stop }] };
    client.captureWorklet = { disconnect: captureDisconnect, port: {} };
    client.captureSource = { disconnect: sourceDisconnect };
    client.captureContext = { state: "running", close: captureClose };
    client.audioPlayer = { disconnect: playerDisconnect, port: { postMessage: vi.fn() } };
    client.playbackContext = { state: "running", close: playbackClose };
    client.stopMicrophone();
    await client.closePlayback();
    expect(stop).toHaveBeenCalledOnce();
    expect(captureDisconnect).toHaveBeenCalledOnce();
    expect(sourceDisconnect).toHaveBeenCalledOnce();
    expect(captureClose).toHaveBeenCalledOnce();
    expect(playerDisconnect).toHaveBeenCalledOnce();
    expect(playbackClose).toHaveBeenCalledOnce();
    expect(client.mediaStream).toBeNull();
    expect(client.audioPlayer).toBeNull();
  });

  it("reports denied microphone permission without retaining capture resources", async () => {
    const { EchoVoiceClient } = await import("./EchoVoiceClient.js");
    const closeFn = vi.fn(async () => {});
    const getUserMedia = vi.fn(async () => { throw new DOMException("Permission denied", "NotAllowedError"); });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      resume = vi.fn(async () => { this.state = "running"; });
      close = closeFn;
      audioWorklet = { addModule: vi.fn(async () => {}) };
    });
    const client = new EchoVoiceClient("", { invoke() {} });
    try {
      await expect(client.startMicrophone()).rejects.toMatchObject({ name: "NotAllowedError" });
      expect(getUserMedia).toHaveBeenCalledOnce();
      expect(closeFn).toHaveBeenCalledOnce();
      expect(client.captureContext).toBeNull();
      expect(client.mediaStream).toBeNull();
    } finally {
      client.stopMicrophone();
      vi.unstubAllGlobals();
    }
  });

  it("stops a microphone stream granted after the visitor cancelled the pending request", async () => {
    const { EchoVoiceClient } = await import("./EchoVoiceClient.js");
    let grant;
    const track = { stop: vi.fn(), addEventListener: vi.fn() };
    const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
    const getUserMedia = vi.fn(() => new Promise(resolve => { grant = resolve; }));
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      resume = vi.fn(async () => { this.state = "running"; });
      close = vi.fn(async () => {});
      audioWorklet = { addModule: vi.fn(async () => {}) };
    });
    const client = new EchoVoiceClient("", { invoke() {} });
    try {
      const pending = client.startMicrophone();
      expect(getUserMedia).toHaveBeenCalledOnce();
      client.stopMicrophone();
      grant(stream);
      await pending;
      expect(track.stop).toHaveBeenCalledOnce();
      expect(client.mediaStream).toBeNull();
      expect(client.captureContext).toBeNull();
    } finally {
      client.stopMicrophone();
      vi.unstubAllGlobals();
    }
  });
});
