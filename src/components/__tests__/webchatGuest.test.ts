import { readdirSync } from "node:fs";
import path from "node:path";
import {
  ANIMALS,
  AVATAR_COLORS,
  avatarPath,
  createGuest,
  loadWebchatGuest,
  secureRandomIndex,
} from "@/components/webchatGuest";

const ORIGIN = "https://tripsit.me";
const first = () => 0;

// A storage whose saved guest the test controls.
function fakeStorage(saved: string | null) {
  return { getItem: jest.fn(() => saved), setItem: jest.fn() };
}

test("every avatar a guest can get is a file the site serves", () => {
  // Compares exact names: the server is case-sensitive even where a laptop's disk is not.
  const served = readdirSync(
    path.join(process.cwd(), "public/assets/img/webchat"),
  );
  const offered = ANIMALS.flatMap((animal) =>
    AVATAR_COLORS.map((color) => path.basename(avatarPath(animal, color))),
  );
  expect([...served].sort()).toEqual([...offered].sort());
});

test("names a guest with an adjective, an animal and a two-digit number", () => {
  expect(createGuest(first)).toEqual({
    name: "AgileBee10",
    animal: "bee",
    color: "red",
  });
  expect(createGuest((length) => length - 1)).toEqual({
    name: "WittyWhale99",
    animal: "whale",
    color: "pink",
  });
});

test.each([1, 7, 8, 21, 39, 90])(
  "picks every index below %i, and nothing else, from the secure generator",
  (length) => {
    const seen = new Set<number>();
    for (let i = 0; i < length * 50; i += 1) {
      seen.add(secureRandomIndex(length));
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([...Array(length).keys()]);
  },
);

test("draws again instead of folding a value past the end onto the start", () => {
  // 5 items need 3 bits (0-7). The high bits are dropped, and 6 and 7 are redrawn.
  const draws = [0xfffffffe, 7, 12];
  const getRandomValues = jest
    .spyOn(crypto, "getRandomValues")
    .mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
      (array as unknown as Uint32Array)[0] = draws.shift() ?? 0;
      return array;
    });
  try {
    expect(secureRandomIndex(5)).toBe(4);
    expect(getRandomValues).toHaveBeenCalledTimes(3);
  } finally {
    getRandomValues.mockRestore();
  }
});

test("names a guest with the secure generator by default", () => {
  expect(createGuest().name).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+\d{2}$/);
});

test("creates and saves a guest on the first visit", () => {
  const storage = fakeStorage(null);
  expect(
    loadWebchatGuest({ origin: ORIGIN, storage, randomIndex: first }),
  ).toEqual({
    username: "AgileBee10",
    avatar: "https://tripsit.me/assets/img/webchat/bee-red.png",
  });
  expect(JSON.parse(storage.setItem.mock.calls[0][1])).toEqual({
    name: "AgileBee10",
    animal: "bee",
    color: "red",
  });
});

test("keeps the saved guest after a reload", () => {
  const storage = fakeStorage(
    JSON.stringify({ name: "CalmWhale42", animal: "whale", color: "teal" }),
  );
  expect(
    loadWebchatGuest({ origin: ORIGIN, storage, randomIndex: first }),
  ).toEqual({
    username: "CalmWhale42",
    avatar: "https://tripsit.me/assets/img/webchat/whale-teal.png",
  });
  expect(storage.setItem).not.toHaveBeenCalled();
});

test.each([
  ["corrupt JSON", "{"],
  ["null", "null"],
  ["a bare string", '"CalmWhale42"'],
  ["a name that is not a string", { name: 42, animal: "whale", color: "teal" }],
  ["a made-up name", { name: "<b>hi</b>", animal: "whale", color: "teal" }],
  ["an animal that is not a string", { name: "CalmWhale42", animal: 7 }],
  ["an animal with no avatar", { name: "CalmWolf42", animal: "wolf" }],
  ["a colour that is not a string", { name: "CalmWhale42", animal: "whale" }],
  [
    "a colour with no avatar",
    { name: "CalmWhale42", animal: "whale", color: "yellow" },
  ],
])("replaces a saved guest with %s", (_, saved) => {
  const storage = fakeStorage(
    typeof saved === "string" ? saved : JSON.stringify(saved),
  );
  expect(
    loadWebchatGuest({ origin: ORIGIN, storage, randomIndex: first }).username,
  ).toBe("AgileBee10");
  expect(storage.setItem).toHaveBeenCalledTimes(1);
});

test("saves the guest in this tab's session storage by default", () => {
  try {
    const { username } = loadWebchatGuest({ origin: ORIGIN });
    expect(loadWebchatGuest({ origin: ORIGIN }).username).toBe(username);
    expect(sessionStorage.getItem("tripsit:webchat-guest")).toContain(username);
  } finally {
    sessionStorage.clear();
  }
});

test("still names a guest when the browser blocks storage", () => {
  const blocked = () => {
    throw new DOMException("Blocked", "SecurityError");
  };
  const storage = { getItem: blocked, setItem: blocked };
  expect(
    loadWebchatGuest({ origin: ORIGIN, storage, randomIndex: first }).username,
  ).toBe("AgileBee10");

  const noStorage = jest
    .spyOn(window, "sessionStorage", "get")
    .mockImplementation(blocked);
  try {
    expect(
      loadWebchatGuest({ origin: ORIGIN, randomIndex: first }).username,
    ).toBe("AgileBee10");
  } finally {
    noStorage.mockRestore();
  }
});
