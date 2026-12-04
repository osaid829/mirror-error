import type { GateId } from "./nexus/registry";

export type SoundScene = "invitation" | "threshold" | "crossing" | "nexus" | GateId;
export type SoundEffect = "probe" | "reveal" | "anomaly" | "crossing";

type Voice = { gain: GainNode; nodes: AudioScheduledSourceNode[] };
const CUES = {
  probe: { volume: .065, frequency: 420, duration: .055 },
  reveal: { volume: .11, frequency: 645, duration: .19 },
  anomaly: { volume: .10, frequency: 118, duration: .23 },
  crossing: { volume: .10, frequency: 184, duration: .32 },
} satisfies Record<SoundEffect, { volume: number; frequency: number; duration: number }>;

const ROOM_TONES = {
  invitation: [48, 72, 110], threshold: [42, 67, 112], crossing: [36, 57, 88], nexus: [50, 75, 131],
  G01: [54, 81, 130], G02: [47, 75, 155], G03: [39, 61, 150], G04: [34, 52, 91],
  G05: [41, 63, 132], G06: [56, 79, 169], G07: [45, 69, 148], G08: [51, 78, 160],
  G09: [57, 85, 190], G10: [49, 74, 165], G11: [38, 61, 118],
} satisfies Record<SoundScene, readonly [number, number, number]>;

const AMBIENCE: Partial<Record<SoundScene, { file: string; gain: number }>> = {
  G01: { file: "space", gain: .22 }, G04: { file: "space", gain: .31 },
  G03: { file: "harmonic", gain: .29 }, G08: { file: "harmonic", gain: .27 }, G10: { file: "harmonic", gain: .31 },
  G06: { file: "extraterrestrial", gain: .27 }, G07: { file: "extraterrestrial", gain: .31 },
};
const COLLAPSE_SCORE = "ambience/collapse.mp3";

/** Uses the same user-unlocked Web Audio context for score, effects, and future speech ducking. */
export class BreachAudio {
  private context?: AudioContext;
  private master?: GainNode;
  private ambience?: GainNode;
  private desired: SoundScene = "invitation";
  private playing?: SoundScene;
  private incoming?: Voice;
  private retiring?: Voice;
  private breach?: Voice;
  private collapse?: Voice;
  private readonly effects = new Set<Voice>();
  private readonly clips = new Map<string, Promise<AudioBuffer | undefined>>();
  private noise?: AudioBuffer;
  private enabled = false;
  private visible = true;
  private speaking = false;
  private revision = 0;
  private lastProbe = -1;

  async enable(): Promise<boolean> {
    try {
      if (!this.context) this.initialize();
      if (!this.context) return false;
      await this.context.resume();
      this.enabled = this.context.state === "running";
      if (this.enabled) this.crossfade();
      return this.enabled;
    } catch {
      return false;
    }
  }

  private initialize(): void {
    const context = new AudioContext();
    const master = context.createGain();
    const ambience = context.createGain();
    const limiter = context.createDynamicsCompressor();
    master.gain.value = .54;
    ambience.gain.value = this.speaking ? .5 : 1;
    limiter.threshold.value = -12;
    limiter.knee.value = 6;
    limiter.ratio.value = 8;
    ambience.connect(master).connect(limiter).connect(context.destination);
    this.context = context;
    this.master = master;
    this.ambience = ambience;
  }

  setScene(scene: SoundScene): void {
    if (this.desired !== scene) this.cancelTransient();
    this.desired = scene;
    this.crossfade();
  }

  setSpeechActive(active: boolean): void {
    this.speaking = active;
    if (this.ambience && this.context) {
      this.fade(this.ambience.gain, active ? .5 : 1, this.context.currentTime, active ? .18 : .32);
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!this.context || !this.enabled) return;
    if (!visible) {
      this.clearVoices();
      void this.context.suspend().catch(() => {});
    } else {
      void this.context.resume().then(() => this.crossfade()).catch(() => {});
    }
  }

  private fade(parameter: AudioParam, to: number, now: number, duration: number): void {
    if (typeof parameter.cancelAndHoldAtTime === "function") parameter.cancelAndHoldAtTime(now);
    else {
      const current = parameter.value;
      parameter.cancelScheduledValues(now);
      parameter.setValueAtTime(current, now);
    }
    parameter.linearRampToValueAtTime(to, now + duration);
  }

  private finish(voice: Voice, at: number): void {
    for (const node of voice.nodes) {
      try { node.stop(at); } catch { /* Already ended. */ }
    }
  }

  private release(voice: Voice): void {
    for (const node of voice.nodes) node.disconnect();
    voice.gain.disconnect();
    this.effects.delete(voice);
    if (this.incoming === voice) this.incoming = undefined;
    if (this.retiring === voice) this.retiring = undefined;
    if (this.breach === voice) this.breach = undefined;
    if (this.collapse === voice) this.collapse = undefined;
  }

  private voice(target: AudioNode, nodes: AudioScheduledSourceNode[]): Voice {
    const gain = this.context!.createGain();
    gain.gain.value = 0;
    gain.connect(target);
    const voice = { gain, nodes };
    let alive = nodes.length;
    for (const node of nodes) node.onended = () => { if (--alive === 0) this.release(voice); };
    return voice;
  }

  private soundBed(context: AudioContext): AudioBuffer {
    if (this.noise) return this.noise;
    const frames = context.sampleRate * 3;
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 131, smooth = 0;
    for (let index = 0; index < frames; index++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      smooth = .93 * smooth + .07 * ((seed / 4294967296) * 2 - 1);
      const edge = Math.min(1, index / 2500, (frames - index - 1) / 2500);
      data[index] = smooth * edge;
    }
    return this.noise = buffer;
  }

  private crossfade(): void {
    const context = this.context;
    const ambience = this.ambience;
    if (!context || !ambience || !this.enabled || !this.visible || context.state !== "running" || this.playing === this.desired) return;
    const scene = this.desired;
    const bed = context.createBufferSource();
    const first = context.createOscillator(), second = context.createOscillator();
    const filter = context.createBiquadFilter();
    const partial = context.createGain();
    const voice = this.voice(ambience, [first, second, bed]);
    const [root, interval, cutoff] = ROOM_TONES[scene];
    first.frequency.value = root;
    second.frequency.value = interval;
    second.type = "sine";
    partial.gain.value = .25;
    first.connect(voice.gain);
    second.connect(partial).connect(voice.gain);
    bed.buffer = this.soundBed(context);
    bed.loop = true;
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    bed.connect(filter).connect(voice.gain);
    this.switchBed(voice, scene === "nexus" ? .029 : .039);
    this.playing = scene;

    const arrangement = AMBIENCE[scene];
    if (arrangement) void this.loadClip(context, `ambience/${arrangement.file}.mp3`).then(clip => {
      // A delayed decode may replace only the fallback that requested it.
      if (!clip || this.incoming !== voice || !this.enabled || !this.visible || context.state !== "running") return;
      const loop = context.createBufferSource();
      loop.buffer = clip;
      loop.loop = true;
      const scored = this.voice(ambience, [loop]);
      loop.connect(scored.gain);
      this.switchBed(scored, arrangement.gain);
    });
    if (scene === "G11") void this.loadClip(context, COLLAPSE_SCORE);
  }

  private switchBed(voice: Voice, level: number): void {
    const now = this.context!.currentTime;
    if (this.retiring) this.finish(this.retiring, now);
    if (this.incoming) {
      this.retiring = this.incoming;
      this.fade(this.retiring.gain.gain, 0, now, .58);
      this.finish(this.retiring, now + .62);
    }
    voice.gain.gain.setValueAtTime(0, now);
    voice.gain.gain.linearRampToValueAtTime(level, now + .66);
    for (const node of voice.nodes) node.start(now);
    this.incoming = voice;
  }

  private loadClip(context: AudioContext, filename: string): Promise<AudioBuffer | undefined> {
    let pending = this.clips.get(filename);
    if (!pending) {
      pending = fetch(`/media/living/audio/${filename}`).then(response => {
        if (!response.ok) throw new Error("Audio unavailable");
        return response.arrayBuffer();
      }).then(data => context.decodeAudioData(data)).catch(() => undefined);
      this.clips.set(filename, pending);
    }
    return pending;
  }

  play(reduced: boolean): void {
    const context = this.context;
    if (!context || !this.master || !this.enabled || !this.visible || context.state !== "running") return;
    const now = context.currentTime;
    if (this.breach) this.finish(this.breach, now);
    const low = context.createOscillator();
    const sweep = context.createOscillator();
    const voice = this.voice(this.master, [low, sweep]);
    const duration = reduced ? .58 : 2.85;
    low.frequency.setValueAtTime(68, now);
    low.frequency.exponentialRampToValueAtTime(34, now + duration);
    sweep.type = "triangle";
    sweep.frequency.setValueAtTime(119, now);
    sweep.frequency.exponentialRampToValueAtTime(244, now + duration * .58);
    sweep.frequency.exponentialRampToValueAtTime(77, now + duration);
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 200;
    sweep.connect(filter).connect(voice.gain);
    low.connect(voice.gain);
    voice.gain.gain.setValueAtTime(.0001, now);
    voice.gain.gain.exponentialRampToValueAtTime(reduced ? .045 : .095, now + .18);
    voice.gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
    for (const node of voice.nodes) node.start(now);
    this.finish(voice, now + duration);
    this.breach = voice;
  }

  async effect(kind: SoundEffect): Promise<void> {
    const context = this.context;
    if (!context || !this.master || !this.enabled || !this.visible || context.state !== "running") return;
    if (kind === "probe") {
      if (context.currentTime - this.lastProbe < .16) return;
      this.lastProbe = context.currentTime;
    }
    const revision = this.revision;
    const collapseScore = kind === "reveal" && this.desired === "G11" ? await this.loadClip(context, COLLAPSE_SCORE) : undefined;
    const clip = collapseScore ?? await this.loadClip(context, `${kind}.ogg`);
    if (revision !== this.revision || !this.enabled || !this.visible || context.state !== "running") return;
    const now = context.currentTime;
    if (this.effects.size >= 4) {
      const head = this.effects.values().next().value;
      if (head) { this.effects.delete(head); this.finish(head, now); }
    }
    const style = CUES[kind];
    const source = clip ? context.createBufferSource() : context.createOscillator();
    if ("buffer" in source && clip) source.buffer = clip;
    else if ("frequency" in source) source.frequency.value = style.frequency;
    if (collapseScore && this.collapse) {
      this.fade(this.collapse.gain.gain, 0, now, .15);
      this.finish(this.collapse, now + .16);
    }
    const voice = this.voice(collapseScore && this.ambience ? this.ambience : this.master, [source]);
    source.connect(voice.gain);
    voice.gain.gain.setValueAtTime(0, now);
    voice.gain.gain.linearRampToValueAtTime(collapseScore ? .32 : style.volume, now + .008);
    if (collapseScore && this.incoming) {
      // Keep the held convergence quiet before the strands and room tone return.
      const bed = this.incoming.gain.gain;
      this.fade(bed, .039, now, .2);
      bed.setValueAtTime(.039, now + 3.2);
      bed.linearRampToValueAtTime(0, now + 3.8);
      bed.setValueAtTime(0, now + 5.8);
      bed.linearRampToValueAtTime(.039, now + 6.6);
      voice.gain.gain.setValueAtTime(.32, now + 3.2);
      voice.gain.gain.linearRampToValueAtTime(0, now + 3.8);
      voice.gain.gain.setValueAtTime(0, now + 5.8);
      voice.gain.gain.linearRampToValueAtTime(.22, now + 6.6);
    }
    if (!clip) voice.gain.gain.linearRampToValueAtTime(0, now + style.duration);
    this.effects.add(voice);
    if (collapseScore) this.collapse = voice;
    source.start(now);
    if (!clip) this.finish(voice, now + style.duration + .01);
  }

  cancelTransient(): void {
    this.revision++;
    this.setSpeechActive(false);
    if (!this.context) return;
    const now = this.context.currentTime;
    for (const voice of [...this.effects, ...(this.breach ? [this.breach] : [])]) {
      this.fade(voice.gain.gain, 0, now, .04);
      this.finish(voice, now + .05);
    }
    this.effects.clear();
  }

  private clearVoices(): void {
    const now = this.context?.currentTime ?? 0;
    this.cancelTransient();
    for (const voice of [this.incoming, this.retiring]) if (voice) this.finish(voice, now);
    this.incoming = this.retiring = undefined;
    this.playing = undefined;
  }

  stop(): void {
    this.enabled = false;
    this.clearVoices();
  }

  dispose(): void {
    this.stop();
    this.clips.clear();
    void this.context?.close().catch(() => {});
  }
}
