import { describe, expect, it, vi, beforeEach } from "vitest";
import { ECHO_GREETING, greetingSupported, speakEchoGreeting, stopEchoGreeting, isGreetingAudioAvailable } from "./EchoGreeting";

describe("ECHO's first-contact greeting", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  it("keeps the written greeting independent of audio playback", () => {
    expect(ECHO_GREETING).toBe("What should I call you, traveler?");
    expect(greetingSupported()).toBe(true);
  });

  it("speakEchoGreeting returns unavailable when audio asset is unavailable (Node environment)", async () => {
    const result = await speakEchoGreeting();
    expect(result).toBe("unavailable");
  });

  it("stopEchoGreeting does not throw", () => {
    expect(() => stopEchoGreeting()).not.toThrow();
  });

  it("isGreetingAudioAvailable returns false in Node environment", () => {
    expect(isGreetingAudioAvailable()).toBe(false);
  });
});
