// ECHO's first contact uses a pre-recorded Despina greeting asset.
// No provider session, no token, and no microphone. The visible heading remains
// the authoritative greeting if the audio asset is unavailable or autoplay is blocked.

export const ECHO_GREETING = "What should I call you, traveler?";

export type GreetingResult = "played" | "autoplay-blocked" | "unavailable";

// Path to the pre-recorded Despina greeting. Generated externally via an
// authorized Google voice service (e.g., Cloud Text-to-Speech with Despina voice)
// and committed to the repository. If absent, the greeting is text-only.
const GREETING_AUDIO_PATH = "/media/living/audio/echo-greeting.ogg";

let greetingAudio: HTMLAudioElement | null = null;
let greetingAudioPromise: Promise<void> | null = null;

function loadGreetingAudio(): Promise<void> {
  if (greetingAudioPromise) return greetingAudioPromise;

  greetingAudioPromise = (async () => {
    try {
      const response = await fetch(GREETING_AUDIO_PATH, { method: "HEAD", cache: "no-cache" });
      if (!response.ok) throw new Error("Greeting audio not found");
      greetingAudio = new Audio(GREETING_AUDIO_PATH);
      greetingAudio.preload = "auto";
      await new Promise<void>((resolve, reject) => {
        if (!greetingAudio) return reject(new Error("Audio element not created"));
        greetingAudio.oncanplaythrough = () => resolve();
        greetingAudio.onerror = () => reject(new Error("Failed to load greeting audio"));
        greetingAudio.load();
      });
    } catch {
      greetingAudio = null;
      // Audio asset unavailable — text-only mode. This is not an error.
    }
  })();

  return greetingAudioPromise;
}

export function greetingSupported(): boolean {
  // Always supported — text is always available. Audio is a progressive enhancement.
  return true;
}

export async function speakEchoGreeting(onEnd?: () => void): Promise<GreetingResult> {
  // Preload the audio asset on first call.
  await loadGreetingAudio();

  if (!greetingAudio) {
    // No audio asset — genuinely unavailable.
    if (onEnd) setTimeout(onEnd, 0);
    return "unavailable";
  }

  try {
    greetingAudio.onended = () => { if (onEnd) onEnd(); };
    greetingAudio.onerror = () => { if (onEnd) onEnd(); };
    greetingAudio.currentTime = 0;
    await greetingAudio.play();
    return "played";
  } catch (error) {
    // Autoplay blocked or playback failed — offer replay via user gesture.
    if (onEnd) setTimeout(onEnd, 0);
    return "autoplay-blocked";
  }
}

export function stopEchoGreeting(): void {
  if (greetingAudio) {
    greetingAudio.pause();
    greetingAudio.currentTime = 0;
  }
}

export function isGreetingAudioAvailable(): boolean {
  return greetingAudio !== null;
}
