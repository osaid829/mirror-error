import type { GateId } from "../nexus/registry";

type WorldIdentity = {
  readonly equation: string;
  readonly accent: number;
  readonly secondary: number;
  readonly backdrop: number;
  readonly architecture: "line" | "plane" | "volume" | "clock" | "fold" | "error" | "membrane" | "grid" | "crystal" | "strings" | "circle";
};

export const WORLD_IDENTITIES = {
  G01: { equation: "d = |x₂ − x₁|", accent: 0xe5dcdd, secondary: 0x9f8ab9, backdrop: 0x0d0a13, architecture: "line" },
  G02: { equation: "x² + y² ≤ 1 − h²", accent: 0xc9b2f4, secondary: 0xbfc7e2, backdrop: 0x110c1c, architecture: "plane" },
  G03: { equation: "P(x, y, z) = (x, y)", accent: 0xcbd6e8, secondary: 0x977fbc, backdrop: 0x0b101b, architecture: "volume" },
  G04: { equation: "Δτ = Δt √(1 − β²)", accent: 0xffdcb4, secondary: 0xb59bdc, backdrop: 0x190f19, architecture: "clock" },
  G05: { equation: "x′ = x cos θ − w sin θ", accent: 0xd5b7ff, secondary: 0xbccce6, backdrop: 0x130c25, architecture: "fold" },
  G06: { equation: "Pₐ = (x₁,x₂,x₃), Pᵦ = (x₁,x₄,x₅)", accent: 0xc0c6ed, secondary: 0xce8bb8, backdrop: 0x110e21, architecture: "error" },
  G07: { equation: "r² = 1 − h₄² − h₅² − h₆²", accent: 0xcdd9ee, secondary: 0xc094ed, backdrop: 0x0e1523, architecture: "membrane" },
  G08: { equation: "V = 2ⁿ · E = n2ⁿ⁻¹", accent: 0xd9ddd9, secondary: 0x9d9cd1, backdrop: 0x101424, architecture: "grid" },
  G09: { equation: "‖v‖₈ = √2", accent: 0xdac3f4, secondary: 0xb2cbea, backdrop: 0x111222, architecture: "crystal" },
  G10: { equation: "q = (n/r)² + (wr)²", accent: 0xf5dccc, secondary: 0xa994e5, backdrop: 0x1b1023, architecture: "strings" },
  G11: { equation: "R₁₁/ℓₛ = gₛ", accent: 0xf3dbff, secondary: 0xa3b7ed, backdrop: 0x150d26, architecture: "circle" },
} as const satisfies Record<GateId, WorldIdentity>;
