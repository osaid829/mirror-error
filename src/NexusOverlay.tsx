import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { GATES, type Gate, type GateId } from "./engine/nexus/registry";
import type { GateProjection } from "./engine/render/BreachSpace";
import { GuidedJourney } from "./GuidedJourney";
import type { GuidedProgress } from "./guidedState";

import type { ObserverSession } from "./session";

interface Props {
  session: ObserverSession;
  markRoot: RefObject<HTMLDivElement | null>;
  entrance: RefObject<HTMLButtonElement | null>;
  manifestArmed: boolean;
  focused: Gate | undefined;
  selected: Gate | undefined;
  catalog: boolean;
  motion: boolean;
  guided: GuidedProgress | null;
  onGuidedAction(action: GuidedProgress["action"]): void;
  onGuidedDismiss(): void;
  onCatalog(open: boolean): void;
  onFocus(id: GateId | null): void;
  onSelect(id: GateId): void;
  onDismiss(): void;
  onDepth(distance: number): void;
  onRandom(): void;
  onManifest(): void;
}

export function positionGatewayMarks(root: HTMLDivElement, marks: readonly GateProjection[]): void {
  const width = root.clientWidth;
  const height = root.clientHeight;
  const nodes = root.children;
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i];
    const node = nodes.item(i) as HTMLElement | null;
    if (!node) continue;
    node.hidden = !mark.visible;
    if (mark.visible) node.style.transform = `translate3d(${Math.round(mark.x * width)}px,${Math.round(mark.y * height)}px,0)`;
  }
}

export function NexusOverlay({ session, markRoot, entrance, manifestArmed, focused, selected, catalog, motion, guided, onGuidedAction, onGuidedDismiss, onCatalog, onFocus, onSelect, onDismiss, onDepth, onRandom, onManifest }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (catalog) list.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    if (!catalog && wasOpen.current) toggle.current?.focus({ preventScroll: true });
    wasOpen.current = catalog;
  }, [catalog]);

  const navigate = (event: KeyboardEvent<HTMLUListElement>) => {
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const direction = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
      (index + direction + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  const detail = selected ?? focused;
  const canTravel = GATES.some(gate => gate.availability === "playable");
  return (
    <section className="nexus" aria-labelledby="nexus-title">
      <header className="nexus-heading">
        <p>ELEVEN PERSPECTIVES</p>
        <h2 id="nexus-title">THE SEA OF DOORS</h2>
        {session.name && <span>{session.name}, choose a gateway.</span>}
      </header>

      {guided?.visible && <GuidedJourney progress={guided} onAction={onGuidedAction} onDismiss={onGuidedDismiss} />}

      <div className="gateway-marks" ref={markRoot} aria-hidden="true">
        {GATES.map(gate => <span key={gate.id} hidden data-mark={gate.id} data-focused={detail?.id === gate.id}>
          <span>{gate.id.slice(1)}</span>
        </span>)}
      </div>

      <button ref={entrance} type="button" className="manifest-entrance" data-nexus-ui="" data-manifest-entrance=""
        aria-label="Enter MANIFEST, the AI mathematical creation laboratory" aria-describedby="manifest-continuation"
        data-armed={manifestArmed} onClick={onManifest}>
        <strong>MANIFEST</strong>
        <em>Describe it — it becomes interactive geometry.</em>
        <span id="manifest-continuation">{manifestArmed ? "Click to enter, or scroll again" : "Click to enter, or scroll further"}</span>
      </button>

      <div className="nexus-tools" data-nexus-ui="">
        <button ref={toggle} className="nexus-button" type="button" aria-expanded={catalog} aria-controls="gate-directory"
          onClick={() => onCatalog(!catalog)}>{catalog ? "Close gate index" : "Gate index"} <span aria-hidden="true">{catalog ? "−" : "+"}</span></button>
        <div className="nexus-distance" aria-label="Adjust viewpoint">
          <button className="nexus-button" type="button" disabled={!motion} aria-label="Move closer" onClick={() => onDepth(0.58)}>＋</button>
          <button className="nexus-button" type="button" disabled={!motion} aria-label="Move back" onClick={() => onDepth(-0.58)}>−</button>
        </div>
      </div>

      {catalog && (
        <nav id="gate-directory" className="gate-directory" aria-label="Eleven gateways" data-nexus-ui=""
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onFocus(null); }}>
          <ul ref={list} onKeyDown={navigate}>
            {GATES.map(gate => <li key={gate.id}>
              <button type="button" data-gate={gate.id} aria-pressed={selected?.id === gate.id}
                aria-label={`${gate.id.slice(1)} ${gate.name}, ${gate.classification}, ${gate.availability}`}
                onFocus={() => onFocus(gate.id)} onClick={() => onSelect(gate.id)}>
                <span>{gate.id.slice(1)}</span><strong>{gate.name}</strong><small>{gate.availability}</small>
              </button>
            </li>)}
          </ul>
          <button className="nexus-button gate-random" type="button" disabled={!canTravel} onClick={onRandom} aria-describedby={canTravel ? undefined : "random-status"}>Transmigrate</button>
          {!canTravel && <p id="random-status">Transmigration unlocks when a gateway is playable.</p>}
        </nav>
      )}

      {detail && (
        <article className="gateway-detail" data-selected={Boolean(selected)} data-nexus-ui="" aria-label={`Gateway ${detail.id.slice(1)} information`}>
          <p className="gateway-status">{detail.classification} <span>·</span> {detail.availability}</p>
          <h3><span>{detail.id.slice(1)}</span> {detail.name}</h3>
          <p>{detail.concept}</p>
          {selected && <div className="gateway-detail-footer">
            <span>{selected.availability === "preview" ? "Visual preview · experiment pending" : "Experiment unavailable"}</span>
            <button className="nexus-button" type="button" onClick={onDismiss}>Close preview</button>
          </div>}
        </article>
      )}
      <p className="sr-only" role="status">{selected ? `${selected.name}. ${selected.availability}. ${selected.concept}` : ""}</p>
    </section>
  );
}
