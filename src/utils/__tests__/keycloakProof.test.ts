/** @jest-environment node */
import { createHash } from "node:crypto";
import { prepareLoginUrl, consumeLoginProof, getLoginUrl } from "../keycloak";

const storage = new Map<string, string>();
beforeEach(() => {
  jest.replaceProperty(process, "env", {
    ...process.env,
    NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: "appeals",
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { origin: "https://tripsit.me" } },
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
});
afterEach(() => {
  storage.clear();
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "sessionStorage");
  jest.restoreAllMocks();
});

test("starts sign-in with state and S256 proof and consumes it only once", async () => {
  expect(getLoginUrl()).toBe("/login");
  const url = new URL(await prepareLoginUrl());
  const state = url.searchParams.get("state");
  const verifier = consumeLoginProof(state);
  expect(verifier).toHaveLength(43);
  expect(url.searchParams.get("redirect_uri")).toBe(
    "https://tripsit.me/appeal",
  );
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).toBe(
    createHash("sha256").update(verifier).digest("base64url"),
  );
  expect(() => consumeLoginProof(state)).toThrow("expired");
});

test("rejects mismatched and expired callbacks", async () => {
  await prepareLoginUrl();
  expect(() => consumeLoginProof("forged")).toThrow("expired");
  expect(storage.size).toBe(0);
  const url = new URL(await prepareLoginUrl());
  jest.spyOn(Date, "now").mockReturnValue(Date.now() + 601000);
  expect(() => consumeLoginProof(url.searchParams.get("state"))).toThrow(
    "expired",
  );
});
