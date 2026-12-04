import { useEffect, useState } from "react";

const TITLE_LINES = ["MIRROR /", "ERROR"] as const;
const GLYPHS = "◇×+01∷";
const FINAL_STEP = 13;
const LINE_STAGGER = 3;

export function HeroTitle({ ready, motion }: { ready: boolean; motion: boolean }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!ready) return;
    if (!motion) {
      setStep(FINAL_STEP);
      return;
    }
    let tick = 0;
    const timer = window.setInterval(() => {
      tick++;
      setStep((previous) => Math.max(previous, tick));
      if (tick === FINAL_STEP) window.clearInterval(timer);
    }, 52);
    return () => window.clearInterval(timer);
  }, [ready, motion]);

  return <>
    <h1 aria-label={TITLE_LINES.join(" ")}>
      <span className="title-letters" aria-hidden="true">
        {TITLE_LINES.map((line, lineIndex) => {
          const lineStep = step - lineIndex * LINE_STAGGER;
          return (
            <span className="title-line" key={line}>
              {Array.from(line, (letter, index) => {
                if (letter === " ") return " ";
                const decoding = ready && motion && lineStep < 4 + index;
                const glyph = GLYPHS[(index * 3 + Math.max(lineStep, 0)) % GLYPHS.length];
                return (
                  <span
                    key={index}
                    className={letter === "/" ? "title-letter slash" : "title-letter"}
                    data-glyph={decoding ? glyph : undefined}
                  >
                    <span className="title-face">{letter}</span>
                  </span>
                );
              })}
            </span>
          );
        })}
      </span>
    </h1>
  </>;
}
