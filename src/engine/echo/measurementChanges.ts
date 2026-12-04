/** Compare the display-precision readings from a synchronous parameter update. */
export function measurementChanges<T>(before: readonly T[], after: readonly T[], key: (reading: T, index: number) => string | number) {
  const previous = new Map(before.map((reading, index) => [key(reading, index), reading]));
  const changedMeasurements: { previous: T | null; current: T | null }[] = [];
  const unchangedMeasurements: T[] = [];
  after.forEach((current, index) => {
    const id = key(current, index);
    const old = previous.get(id);
    previous.delete(id);
    if (old !== undefined && JSON.stringify(old) === JSON.stringify(current)) unchangedMeasurements.push(current);
    else changedMeasurements.push({ previous: old ?? null, current });
  });
  for (const old of previous.values()) changedMeasurements.push({ previous: old, current: null });
  return { changedMeasurements, unchangedMeasurements };
}
