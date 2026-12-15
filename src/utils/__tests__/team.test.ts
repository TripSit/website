import { checkTeamAccess } from "../team";

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

test.each([true, false])(
  "checks the authenticated user's current role: %s",
  async (isTeamMember) => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ isTeamMember }) });
    await expect(checkTeamAccess("token")).resolves.toBe(isTeamMember);
    expect(fetch).toHaveBeenCalledWith("/api/v2/users/team", {
      headers: { Authorization: "Bearer token" },
      cache: "no-store",
    });
  },
);

test.each([
  { ok: false },
  { ok: true, json: async () => ({ isTeamMember: "true" }) },
  { ok: true, json: async () => ({}) },
])("rejects failed or malformed role checks", async (response) => {
  global.fetch = jest.fn().mockResolvedValue(response);
  await expect(checkTeamAccess("token")).rejects.toThrow();
});
