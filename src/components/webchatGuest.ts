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

/** Returns a number in [0, 1), like Math.random. */
export type RandomSource = () => number;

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

export const secureRandom: RandomSource = () =>
  crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

const pick = <T>(items: readonly T[], random: RandomSource): T =>
  items[Math.floor(random() * items.length)];

const capitalize = (word: string) => word[0].toUpperCase() + word.slice(1);

export const avatarPath = (animal: string, color: string) =>
  `/assets/img/webchat/${animal}-${color}.png`;

export function createGuest(random: RandomSource = secureRandom): StoredGuest {
  const adjective = pick(ADJECTIVES, random);
  const animal = pick(ANIMALS, random);
  const number = 10 + Math.floor(random() * 90);
  const color = pick(AVATAR_COLORS, random);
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
  random = secureRandom,
}: {
  origin: string;
  storage?: GuestStorage;
  random?: RandomSource;
}): WebchatGuest {
  let guest = readStoredGuest(storage);
  if (!guest) {
    guest = createGuest(random);
    storeGuest(guest, storage);
  }
  return {
    username: guest.name,
    // Absolute, because WidgetBot passes the avatar on to Discord.
    avatar: new URL(avatarPath(guest.animal, guest.color), origin).href,
  };
}

let current: WebchatGuest | undefined;

/**
 * This browser tab's guest. Browser only. Kept in memory too, so a re-render cannot change the
 * name (and reload the widget) when storage is blocked.
 */
export function getWebchatGuest(): WebchatGuest {
  current ??= loadWebchatGuest({ origin: window.location.origin });
  return current;
}
