import { RefObject, useEffect, useRef, useState } from "react";
import styles from "./webchat.module.css";
import { emojiGroups } from "./webchatEmoji";
import { BiEmojiSmile } from "./icons";

type Props = Readonly<{
  // The message box the emoji goes into, at the cursor.
  textarea: RefObject<HTMLTextAreaElement | null>;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
  disabled?: boolean;
}>;

function matching(query: string) {
  const words = query.trim().toLowerCase();
  if (!words) return emojiGroups;
  return emojiGroups
    .map((group) => ({
      ...group,
      emoji: group.emoji.filter(([, name]) => name.includes(words)),
    }))
    .filter((group) => group.emoji.length > 0);
}

/** Adds an emoji to the message where the cursor is. Opens from the button beside the message box. */
export default function WebchatEmojiPicker({
  textarea,
  value,
  maxLength,
  onChange,
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);

  function close() {
    setOpen(false);
    setQuery("");
    toggle.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    // A tap or click anywhere else closes it.
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !toggle.current?.contains(target))
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      setQuery("");
      toggle.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function pick(emoji: string) {
    const box = textarea.current;
    const start = box ? box.selectionStart : value.length;
    const end = box ? box.selectionEnd : value.length;
    const next = value.slice(0, start) + emoji + value.slice(end);
    setOpen(false);
    setQuery("");
    if (next.length > maxLength) return;
    onChange(next);
    // Back to typing, just after the emoji.
    requestAnimationFrame(() => {
      box?.focus();
      box?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  const groups = matching(query);
  return (
    <div className={styles.emoji}>
      <button
        ref={toggle}
        type="button"
        className={`${styles.secondary} ${styles.emojiToggle}`}
        aria-label="Add an emoji"
        aria-expanded={open}
        aria-controls="chat-emoji"
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <BiEmojiSmile />
      </button>
      {open && (
        // Not modal: the visitor can still read the conversation while picking.
        <dialog
          open
          id="chat-emoji"
          ref={panel}
          className={styles.emojiPanel}
          aria-label="Emoji"
        >
          <input
            ref={search}
            type="search"
            aria-label="Search emoji"
            placeholder="Search emoji"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {groups.map((group) => (
            <section key={group.name} aria-label={group.name}>
              <h3>{group.name}</h3>
              <div className={styles.emojiGrid}>
                {group.emoji.map(([emoji, name]) => (
                  <button
                    key={emoji}
                    type="button"
                    title={name}
                    aria-label={name}
                    onClick={() => pick(emoji)}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </section>
          ))}
          {groups.length === 0 && (
            <p className={styles.hint}>No emoji match “{query.trim()}”.</p>
          )}
        </dialog>
      )}
    </div>
  );
}
