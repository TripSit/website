import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import styles from "./webchat.module.css";
import { Resource, groundingSteps, resourceGroups } from "./webchatResources";

// Box breathing: four seconds each.
const breaths = ["Breathe in", "Hold", "Breathe out", "Hold"];

function Breathing() {
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => {
    if (step === null) return;
    const timer = setTimeout(() => setStep((step + 1) % breaths.length), 4000);
    return () => clearTimeout(timer);
  }, [step]);
  const running = step !== null;
  return (
    <div className={styles.breathing}>
      <p>
        Breathe in for four seconds, hold for four, breathe out for four, and
        hold for four. Follow the circle for as long as you like.
      </p>
      {running && (
        <div
          className={styles.breathCircle}
          data-step={step}
          aria-hidden="true"
        />
      )}
      {running && (
        <output className={styles.breathStep}>{breaths[step]}</output>
      )}
      <button
        type="button"
        className={styles.secondary}
        onClick={() => setStep(running ? null : 0)}
      >
        {running ? "Stop" : "Start breathing together"}
      </button>
    </div>
  );
}

// Everything opens in a new tab, so the conversation stays open here.
function ResourceLink({ item }: Readonly<{ item: Resource }>) {
  const label = (
    <>
      {item.name}
      <span className={styles.visuallyHidden}> (opens in a new tab)</span>
    </>
  );
  return (
    <li>
      {item.href.startsWith("/") ? (
        <Link href={item.href} target="_blank">
          {label}
        </Link>
      ) : (
        <a href={item.href} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      )}
      <span className={styles.hint}>{item.description}</span>
    </li>
  );
}

/**
 * Things a visitor can pick for themselves, before or while they talk to a volunteer: breathing, grounding,
 * music, trip toys and harm reduction information. Opens beside the chat without leaving it.
 */
export default function WebchatResources() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open]);

  return (
    <>
      <button
        ref={toggle}
        type="button"
        className={`${styles.secondary} ${styles.resourcesToggle}`}
        aria-expanded={open}
        aria-controls="chat-resources"
        onClick={() => setOpen((value) => !value)}
      >
        Resources
      </button>
      {open && (
        <section
          id="chat-resources"
          ref={panel}
          className={styles.resourcePanel}
          aria-labelledby="chat-resources-title"
          tabIndex={-1}
        >
          <div className={styles.resourceHeading}>
            <h2 id="chat-resources-title">Things that might help</h2>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setOpen(false);
                toggle.current?.focus();
              }}
            >
              Close
            </button>
          </div>
          <p className={styles.hint}>
            Links open in a new tab, so you won’t lose this conversation.
          </p>
          <details open>
            <summary>Breathe</summary>
            <Breathing />
          </details>
          <details>
            <summary>Ground yourself</summary>
            <ol>
              {groundingSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </details>
          {resourceGroups.map((group) => (
            <details key={group.id}>
              <summary>{group.title}</summary>
              <p className={styles.hint}>{group.intro}</p>
              <ul>
                {group.items.map((item) => (
                  <ResourceLink key={item.href} item={item} />
                ))}
              </ul>
            </details>
          ))}
        </section>
      )}
    </>
  );
}
