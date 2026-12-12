import avatars from "@/assets/webchatAvatars.json";

/** What WidgetBot needs to sign a visitor in as a guest without asking for a name. */
export interface WebchatGuest {
  username: string;
  avatar: string;
}

interface StoredGuest {
  name: string;
  animal: string;
  color: string;
}

/** Returns a whole number from 0 up to, but not including, `length`. */
export type RandomIndex = (length: number) => number;

type GuestStorage = Pick<Storage, "getItem" | "setItem">;

// Kind words only: the person reading their name may be having a hard time.
export const ADJECTIVES = [
  "Agile",
  "Blissful",
  "Bold",
  "Brave",
  "Calm",
  "Charming",
  "Clever",
  "Cool",
  "Curious",
  "Daring",
  "Dreamy",
  "Fast",
  "Fierce",
  "Funny",
  "Gentle",
  "Golden",
  "Happy",
  "Honest",
  "Hungry",
  "Innocent",
  "Jolly",
  "Joyful",
  "Keen",
  "Kind",
  "Loyal",
  "Mellow",
  "Noble",
  "Peaceful",
  "Playful",
  "Quick",
  "Quiet",
  "Radiant",
  "Serene",
  "Shy",
  "Silly",
  "Sleepy",
  "Swift",
  "Wise",
  "Witty",
] as const;

export const ANIMALS: readonly string[] = avatars.animals;
export const AVATAR_COLORS: readonly string[] = Object.keys(avatars.colors);

// Per tab: a reload keeps the name, so a volunteer can follow the conversation, and closing the
// tab forgets it.
const STORAGE_KEY = "tripsit:webchat-guest";
const NAME_PATTERN = /^[A-Z][a-z]+[A-Z][a-z]+\d{2}$/;

// Every index is equally likely: keep only the bits needed to cover `length`, and draw again
// when the result is past the end. Scaling or `%` would favour some indexes.
export const secureRandomIndex: RandomIndex = (length) => {
  const mask = 2 ** Math.ceil(Math.log2(length)) - 1;
  const value = new Uint32Array(1);
  let index: number;
  do {
    index = crypto.getRandomValues(value)[0] & mask;
  } while (index >= length);
  return index;
};

const pick = <T>(items: readonly T[], randomIndex: RandomIndex): T =>
  items[randomIndex(items.length)];

const capitalize = (word: string) => word[0].toUpperCase() + word.slice(1);

export const avatarPath = (animal: string, color: string) =>
  `/assets/img/webchat/${animal}-${color}.png`;

export function createGuest(
  randomIndex: RandomIndex = secureRandomIndex,
): StoredGuest {
  const adjective = pick(ADJECTIVES, randomIndex);
  const animal = pick(ANIMALS, randomIndex);
  const number = 10 + randomIndex(90);
  const color = pick(AVATAR_COLORS, randomIndex);
  return { name: `${adjective}${capitalize(animal)}${number}`, animal, color };
}

function isStoredGuest(value: unknown): value is StoredGuest {
  if (typeof value !== "object" || value === null) return false;
  const { name, animal, color } = value as Record<string, unknown>;
  return (
    typeof name === "string" &&
    NAME_PATTERN.test(name) &&
    typeof animal === "string" &&
    ANIMALS.includes(animal) &&
    typeof color === "string" &&
    AVATAR_COLORS.includes(color)
  );
}

function readStoredGuest(storage?: GuestStorage): StoredGuest | undefined {
  try {
    const value: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null");
    return isStoredGuest(value) ? value : undefined;
  } catch {
    // Corrupt JSON, or the browser blocks storage.
    return undefined;
  }
}

function storeGuest(guest: StoredGuest, storage?: GuestStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(guest));
  } catch {
    // Storage is full or blocked: the name lasts until the page reloads.
  }
}

function browserSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    // Some browsers throw on access when site data is blocked.
    return undefined;
  }
}

export function loadWebchatGuest({
  origin,
  storage = browserSessionStorage(),
  randomIndex = secureRandomIndex,
}: {
  origin: string;
  storage?: GuestStorage;
  randomIndex?: RandomIndex;
}): WebchatGuest {
  let guest = readStoredGuest(storage);
  if (!guest) {
    guest = createGuest(randomIndex);
    storeGuest(guest, storage);
  }
  return {
    username: guest.name,
    // Absolute, because WidgetBot passes the avatar on to Discord.
    avatar: new URL(avatarPath(guest.animal, guest.color), origin).href,
  };
}

let current: WebchatGuest | undefined;

export function forgetWebchatGuest() {
  current = undefined;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Still drop the in-memory identity if storage is blocked.
  }
}

/**
 * This browser tab's guest. Browser only. Kept in memory too, so a re-render cannot change the
 * name (and reload the widget) when storage is blocked.
 */
export function getWebchatGuest(): WebchatGuest {
  current ??= loadWebchatGuest({ origin: window.location.origin });
  return current;
}
