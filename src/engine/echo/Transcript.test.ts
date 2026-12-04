import { expect, it } from "vitest";
import { EchoTranscript, routeConsent } from "./Transcript";

it("preserves streamed speech and cumulative output in one readable exchange", () => {
  const turns = new EchoTranscript();
  turns.inputPacket("Take me");
  turns.inputPacket(" to Flatland.");
  turns.outputPacket("I can take you");
  turns.outputPacket("I can take you there. Confirm?", true);
  expect(turns.finish()).toEqual([
    { speaker: "visitor", text: "Take me to Flatland." },
    { speaker: "echo", text: "I can take you there. Confirm?", interrupted: false },
  ]);
});

it("avoids duplicated typed echoes and labels interrupted output", () => {
  const turns = new EchoTranscript();
  turns.typedMessage("Go.");
  turns.inputPacket("Go.");
  turns.textPacket("Travel");
  turns.textPacket(" started");
  expect(turns.finish(true)).toEqual([{ speaker: "echo", text: "Travel started", interrupted: true }]);
  expect(turns.finish()).toEqual([]);
  expect(routeConsent("Go ahead.")).toBe(true);
  expect(routeConsent("No, I meant another gate.")).toBeUndefined();
});
