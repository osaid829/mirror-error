/**
 * Barge-in policy for ECHO's own playback.
 *
 * A sustained visitor voice over ECHO's response must stop that response, so
 * the newer instruction is heard instead of being suppressed by the old turn.
 * A single sample is not enough: require a clear level above room noise.
 */
export const BARGE_IN_LEVEL = 0.12;

export function shouldBargeIn(level: number, voiceState: string): boolean {
  return voiceState === "speaking" && Number.isFinite(level) && level > BARGE_IN_LEVEL;
}
