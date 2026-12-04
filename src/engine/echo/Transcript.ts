export type Caption = { speaker: "visitor" | "echo"; text: string; interrupted?: boolean };

// Transcription packets may be deltas or a cumulative snapshot of the same utterance.
function append(previous: string, text: string, finished: boolean) {
  const cumulative = previous.length > 0 && text.startsWith(previous) &&
    (finished || text.length > previous.length);
  return (cumulative ? text : previous + text).slice(0, 8000);
}

export class EchoTranscript {
  private input = "";
  private output = "";
  private text = "";
  private typed = "";

  typedMessage(text: string) { this.typed = text; }

  inputPacket(text: string, finished = false) {
    this.input = append(this.input, text, finished);
  }

  outputPacket(text: string, finished = false) {
    this.output = append(this.output, text, finished);
  }

  textPacket(text: string) { this.text = append(this.text, text, false); }

  get caption() { return (this.output || this.text || this.input).trim(); }

  takeInput(): string {
    const text = this.input.trim();
    this.input = "";
    return text === this.typed ? "" : text;
  }

  finish(interrupted = false): Caption[] {
    const input = this.takeInput();
    const output = (this.output || this.text).trim();
    this.output = this.text = this.typed = "";
    const result: Caption[] = [];
    if (input) result.push({ speaker: "visitor", text: input });
    if (output) result.push({ speaker: "echo", text: output, interrupted });
    return result;
  }
}

export function routeConsent(utterance: string): boolean | undefined {
  const text = utterance.trim().toLowerCase().replace(/[.!?]+$/, "");
  if (/^(yes|yes please|go|go ahead|confirm)$/.test(text)) return true;
  if (/^(no|no thanks|stay|cancel)$/.test(text)) return false;
}
