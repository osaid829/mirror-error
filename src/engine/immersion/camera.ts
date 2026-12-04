import { Euler, MathUtils, Vector3 } from "three";
import type { PerspectiveCamera } from "three";
import { smooth } from "../BreachJourney";

export type ViewCommand = "home" | "forward" | "back" | "left" | "right" | "up" | "down" | "look-left" | "look-right" | "look-up" | "look-down";

export class InteriorCamera {
  private readonly target = new Vector3();
  private readonly pose = new Vector3();
  private readonly angles = new Euler(0, 0, 0, "YXZ");
  private yaw = 0;
  private pitch = 0;
  private readonly eye = new Vector3();
  private readonly travelEye = new Vector3();
  private readonly travelAim = new Vector3();
  private readonly forward = new Vector3();

  reset(): void {
    this.target.set(0, 0, 0);
    this.pose.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.angles.set(0, 0, 0, "YXZ");
  }

  look(horizontal: number, vertical: number): void {
    this.yaw = MathUtils.clamp(this.yaw + horizontal, -.54, .54);
    this.pitch = MathUtils.clamp(this.pitch + vertical, -.29, .29);
  }

  /** Absolute viewing direction. Angles are radians and stay inside the rig limits. */
  aim(yaw: number, pitch: number): void {
    this.yaw = MathUtils.clamp(yaw, -.54, .54);
    this.pitch = MathUtils.clamp(pitch, -.29, .29);
  }

  /** Committed target orientation, not the damped in-between pose. */
  orientation() {
    return {
      yaw: this.yaw,
      pitch: this.pitch,
      yawDegrees: Number(MathUtils.radToDeg(this.yaw).toFixed(2)),
      pitchDegrees: Number(MathUtils.radToDeg(this.pitch).toFixed(2)),
    };
  }

  move(command: ViewCommand): void {
    switch (command) {
      case "home": this.reset(); break;
      case "forward": this.target.z -= .56; break;
      case "back": this.target.z += .56; break;
      case "left": this.target.x -= .46; break;
      case "right": this.target.x += .46; break;
      case "up": this.target.y += .32; break;
      case "down": this.target.y -= .32; break;
      case "look-left": this.look(.12, 0); break;
      case "look-right": this.look(-.12, 0); break;
      case "look-up": this.look(0, .1); break;
      case "look-down": this.look(0, -.1); break;
    }
    this.target.clampScalar(-2.6, 2.6);
    this.target.y = MathUtils.clamp(this.target.y, -1.2, 1.2);
    this.target.z = MathUtils.clamp(this.target.z, -1.2, 2.6);
  }

  update(camera: PerspectiveCamera, seconds: number, reduced: boolean, transit: number, doorway: Vector3): void {
    const damping = reduced ? 1 : 1 - Math.exp(-seconds * 9);
    this.pose.lerp(this.target, damping);
    this.angles.x += (this.pitch - this.angles.x) * damping;
    this.angles.y += (this.yaw - this.angles.y) * damping;
    this.eye.copy(this.pose).add(this.travelEye.set(0, 0, 8.6));
    camera.position.copy(this.eye);
    camera.quaternion.setFromEuler(this.angles);
    if (transit > 0 && !reduced) {
      const approach = smooth(0, 1, transit);
      this.travelEye.copy(doorway).add(this.travelAim.set(0, 0, 1.0));
      camera.position.lerp(this.travelEye, approach);
      this.forward.set(0, 0, -1).applyEuler(this.angles).multiplyScalar(8.6).add(this.eye);
      this.travelAim.copy(this.forward).lerp(doorway, approach);
      camera.lookAt(this.travelAim);
    }
    if (camera.fov !== 46) {
      camera.fov = 46;
      camera.updateProjectionMatrix();
    }
  }
}
