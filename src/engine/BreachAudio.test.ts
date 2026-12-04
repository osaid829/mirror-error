import { afterEach, describe, expect, it, vi } from "vitest";
import { BreachAudio } from "./BreachAudio";

class Parameter {
  value = 0;
  readonly ramps: number[] = [];
  cancelAndHoldAtTime() {}
  setValueAtTime(value: number) { this.value = value; }
  linearRampToValueAtTime(value: number) { this.ramps.push(value); }
}

class Node {
  gain = new Parameter();
  frequency = new Parameter();
  threshold = new Parameter();
  knee = new Parameter();
  ratio = new Parameter();
  start = vi.fn();
  stop = vi.fn();
  connect(node: Node) { return node; }
  disconnect() {}
}

class TestContext {
  static current: TestContext;
  state = "suspended";
  currentTime = 1;
  sampleRate = 32;
  destination = new Node();
  gains: Node[] = [];
  sources: Node[] = [];
  oscillators: Node[] = [];
  constructor() { TestContext.current = this; }
  resume() { this.state = "running"; return Promise.resolve(); }
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  close() { return Promise.resolve(); }
  createGain() { const node = new Node(); this.gains.push(node); return node; }
  createOscillator() { const node = new Node(); this.oscillators.push(node); return node; }
  createDynamicsCompressor() { return new Node(); }
  createBiquadFilter() { return new Node(); }
  createBufferSource() { const node = new Node(); this.sources.push(node); return node; }
  createBuffer() { return { getChannelData: () => new Float32Array(96) }; }
  decodeAudioData() { return Promise.resolve({}); }
}

afterEach(() => vi.unstubAllGlobals());

describe("Living Reality audio", () => {
  it("crossfades on one context and ducks the ambience bus", async () => {
    vi.stubGlobal("AudioContext", TestContext);
    const audio = new BreachAudio();
    audio.setScene("G02");
    expect(await audio.enable()).toBe(true);
    const context = TestContext.current;
    const first = context.sources[0];
    audio.setScene("G03");
    expect(context.sources).toHaveLength(2);
    expect(first.stop).toHaveBeenCalledWith(1.62);
    audio.setSpeechActive(true);
    audio.setSpeechActive(false);
    expect(context.gains[1].gain.ramps.slice(-2)).toEqual([.5, 1]);
    audio.dispose();
  });

  it("suppresses a cue decoded after its scene was cancelled", async () => {
    vi.stubGlobal("AudioContext", TestContext);
    let resolve!: (value: object) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise(complete => { resolve = complete; })));
    const audio = new BreachAudio();
    await audio.enable();
    const cue = audio.effect("reveal");
    audio.setScene("G05");
    resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) });
    await cue;
    expect(TestContext.current.sources).toHaveLength(2);
    audio.dispose();
  });

  it("keeps the procedural bed until the assigned score arrives and ignores a stale score on direct travel", async () => {
    vi.stubGlobal("AudioContext", TestContext);
    let finishDownload!: (response: object) => void;
    const download = vi.fn(() => new Promise(resolve => { finishDownload = resolve; }));
    vi.stubGlobal("fetch", download);
    const audio = new BreachAudio();
    audio.setScene("G04");
    await audio.enable();
    const context = TestContext.current;
    expect(download).toHaveBeenCalledWith("/media/living/audio/ambience/space.mp3");
    expect(context.oscillators).toHaveLength(2);
    audio.setScene("G05");
    finishDownload({ok: true, arrayBuffer: async () => new ArrayBuffer(4)});
    await vi.waitFor(() => expect(context.sources).toHaveLength(2));
    audio.setScene("G04");
    await vi.waitFor(() => expect(context.sources).toHaveLength(4));
    expect(context.sources[2].stop).toHaveBeenCalledWith(1.62);
    expect(download).toHaveBeenCalledOnce();
    audio.dispose();
  });
});
