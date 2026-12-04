/** Require two forward gestures with a quiet gap, so one wheel fling cannot enter. */
export class ManifestScrollIntent {
  private last = -Infinity;
  private armedAt = -Infinity;
  private distance = 0;
  private gesture = "";
  private second = false;

  push(distance: number, now: number, gesture: "wheel" | "touch" | "key"): "continue" | "armed" | "enter" {
    if (!Number.isFinite(distance) || distance <= 0) {
      this.reset();
      return "continue";
    }
    if (gesture !== this.gesture) this.reset();
    if (now - this.last >= 180) {
      this.distance = 0;
      this.second = now - this.armedAt <= 4300;
    }
    this.gesture = gesture;
    this.last = now;
    this.distance += Math.min(distance, 280);
    if (this.second && this.distance >= 60) {
      this.reset();
      return "enter";
    }
    if (!this.second && this.distance >= 160 && now - this.armedAt > 4300) {
      this.armedAt = now;
      return "armed";
    }
    return "continue";
  }

  reset() {
    this.last = this.armedAt = -Infinity;
    this.distance = 0;
    this.gesture = "";
    this.second = false;
  }
}
