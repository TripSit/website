import { render, screen } from "@testing-library/react";
import type { GetServerSidePropsContext } from "next";
import TeamHome, { getServerSideProps as homeProps } from "@/pages/team";
import TeamAgreementPage, {
  getServerSideProps as agreementProps,
} from "@/pages/team/agreement";
import TeamTermsPage, {
  getServerSideProps as termsProps,
} from "@/pages/team/terms";
import TeamPadPage, { getServerSideProps as padProps } from "@/pages/team/pad";
import { getServerSideProps as appealsProps } from "@/pages/team/appeals";
import { writeStaffCookie } from "@/server/staff";

const environment = { ...process.env };

beforeEach(() => {
  Object.assign(process.env, {
    STAFF_SITE_ORIGIN: "https://site.example",
    STAFF_KEYCLOAK_ISSUER: "https://auth.example/realms/TripSit",
    STAFF_KEYCLOAK_CLIENT_ID: "staff",
    STAFF_KEYCLOAK_CLIENT_SECRET: "secret",
    STAFF_COOKIE_SECRET: "ab".repeat(32),
    TRIPBOT_API_URL: "https://bot.example",
  });
  global.fetch = jest.fn();
});
afterEach(() => {
  process.env = { ...environment };
});

function sessionCookies() {
  const headers: Record<string, unknown> = {};
  writeStaffCookie(
    { setHeader: (k: string, v: unknown) => (headers[k] = v) } as never,
    "session",
    { accessToken: "token" },
    300,
  );
  const cookie = String(headers["Set-Cookie"]).split(";")[0];
  const split = cookie.indexOf("=");
  return { [cookie.slice(0, split)]: cookie.slice(split + 1) };
}

type Loader = (
  context: GetServerSidePropsContext,
) => Promise<unknown> | unknown;

async function load(
  loader: Loader,
  query: Record<string, string> = {},
  cookies: Record<string, string> = {},
) {
  const res = { setHeader: jest.fn(), statusCode: 200 };
  const result = (await loader({
    req: { cookies },
    res,
    query,
  } as unknown as GetServerSidePropsContext)) as {
    props?: Record<string, unknown>;
    redirect?: { destination: string; permanent: boolean };
  };
  return { res, ...result };
}

function teamMember(
  body: object = { isTeamMember: true, displayName: "Moonbear" },
) {
  jest.mocked(fetch).mockResolvedValue({
    ok: true,
    json: async () => body,
  } as Response);
}

describe("team portal access", () => {
  it.each([
    ["/team", homeProps],
    ["/team/agreement", agreementProps],
    ["/team/terms", termsProps],
    ["/team/pad", padProps],
    ["/team/appeals", appealsProps],
  ] as const)(
    "sends someone without a session from %s to Discord sign-in",
    async (page, loader) => {
      const { redirect, res } = await load(loader as Loader);
      expect(redirect).toEqual({
        destination: `/api/staff/auth/login?to=team&page=${encodeURIComponent(page)}`,
        permanent: false,
      });
      expect(res.setHeader).toHaveBeenCalledWith(
        "Cache-Control",
        "private, no-store",
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        "X-Robots-Tag",
        "noindex, nofollow",
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("reports a failed sign-in instead of redirecting again", async () => {
    const { props, redirect } = await load(homeProps as Loader, {
      signin: "denied",
    });
    expect(redirect).toBeUndefined();
    expect(props).toEqual({ access: "denied", name: "" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("checks the team role live with TripBot on every load", async () => {
    teamMember();
    const { props } = await load(homeProps as Loader, {}, sessionCookies());
    expect(props).toEqual({
      access: "authorized",
      name: "Moonbear",
      isModerator: false,
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://bot.example/api/v2/team/session",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("uses a generic name when TripBot sends none", async () => {
    teamMember({ isTeamMember: true });
    const { props } = await load(homeProps as Loader, {}, sessionCookies());
    expect(props).toEqual({
      access: "authorized",
      name: "Team member",
      isModerator: false,
    });
  });

  it("denies someone who has lost the team role", async () => {
    teamMember({ isTeamMember: false });
    expect(
      (await load(homeProps as Loader, {}, sessionCookies())).props,
    ).toEqual({ access: "denied", name: "" });
    jest
      .mocked(fetch)
      .mockResolvedValue({ ok: false, status: 403 } as Response);
    const denied = await load(homeProps as Loader, {}, sessionCookies());
    expect(denied.props).toEqual({ access: "denied", name: "" });
    expect(denied.res.statusCode).toBe(403);
  });

  it("signs in again when the session has expired at TripBot", async () => {
    jest
      .mocked(fetch)
      .mockResolvedValue({ ok: false, status: 401 } as Response);
    const { redirect } = await load(homeProps as Loader, {}, sessionCookies());
    expect(redirect?.destination).toBe(
      "/api/staff/auth/login?to=team&page=%2Fteam",
    );
  });

  it("reports an unconfigured or failing service as unavailable", async () => {
    jest.mocked(fetch).mockRejectedValue(new Error("network"));
    const failing = await load(homeProps as Loader, {}, sessionCookies());
    expect(failing.props).toEqual({ access: "unavailable", name: "" });
    expect(failing.res.statusCode).toBe(503);
    const cookies = sessionCookies();
    delete process.env.TRIPBOT_API_URL;
    const unconfigured = await load(homeProps as Loader, {}, cookies);
    expect(unconfigured.props).toEqual({ access: "unavailable", name: "" });
  });
});

describe("team documents", () => {
  it.each([
    ["agreement", agreementProps],
    ["terms", termsProps],
  ] as const)(
    "sends the %s text only to a signed-in team member",
    async (_name, loader) => {
      const denied = await load(loader as Loader, { signin: "denied" });
      expect(denied.props).toEqual({ access: "denied", name: "", html: "" });
      teamMember();
      const allowed = await load(loader as Loader, {}, sessionCookies());
      expect(allowed.props?.access).toBe("authorized");
      expect(allowed.props?.html).toMatch(/^<p>/);
    },
  );

  it("renders the agreement for a member", () => {
    render(
      <TeamAgreementPage
        access="authorized"
        name="Moonbear"
        html="<h2>Our promise</h2>"
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Team agreement" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Our promise" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Team agreement" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("shows no document to someone who was denied", () => {
    render(<TeamTermsPage access="denied" name="" html="" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Team TripSit role");
    expect(
      screen.getByRole("button", { name: "Sign in with Discord" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Team portal" }),
    ).not.toBeInTheDocument();
  });
});

describe("team portal pages", () => {
  it("links the portal's pages and offers sign-out", () => {
    render(<TeamHome access="authorized" name="Moonbear" />);
    expect(screen.getByText("Signed in as Moonbear.")).toBeInTheDocument();
    for (const name of [
      "Team agreement",
      "Team terms of service",
      "Team pad",
    ]) {
      expect(
        screen.getAllByRole("link", { name: new RegExp(name) })[0],
      ).toBeInTheDocument();
    }
    const signOut = screen.getByRole("button", { name: "Sign out" });
    expect(signOut.closest("form")).toHaveAttribute(
      "action",
      "/api/staff/auth/logout?to=team",
    );
  });

  it("returns a sign-in to the page it started from", () => {
    render(<TeamHome access="expired" name="" />);
    expect(screen.getByRole("alert")).toHaveTextContent("expired");
    const form = screen
      .getByRole("button", { name: "Sign in with Discord" })
      .closest("form") as HTMLFormElement;
    expect(form).toHaveFormValues({ to: "team", page: "/team" });
  });

  it("offers no sign-in while the service is unavailable", () => {
    render(<TeamHome access="unavailable" name="" />);
    expect(screen.getByRole("alert")).toHaveTextContent("unavailable");
    expect(
      screen.queryByRole("button", { name: /sign in|login/i }),
    ).not.toBeInTheDocument();
  });

  it("asks for sign-in without an alert", () => {
    render(<TeamHome access="login" name="" />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByText(/Sign in with Discord to open/),
    ).toBeInTheDocument();
  });
});

describe("team pad", () => {
  it("opens a named pad and ignores names Etherpad can't use", async () => {
    teamMember();
    const named = await load(
      padProps as Loader,
      { name: "meeting-notes" },
      sessionCookies(),
    );
    expect(named.props).toMatchObject({
      access: "authorized",
      pad: "meeting-notes",
    });
    const unsafe = await load(
      padProps as Loader,
      { name: "../admin" },
      sessionCookies(),
    );
    expect(unsafe.props).toMatchObject({ pad: "" });
    const none = await load(padProps as Loader, {}, sessionCookies());
    expect(none.props).toMatchObject({ pad: "" });
  });

  it("frames the pad home, or a named pad", () => {
    const { rerender } = render(
      <TeamPadPage access="authorized" name="Moonbear" pad="" />,
    );
    expect(screen.getByTitle("Team pad")).toHaveAttribute(
      "src",
      "https://pad.tripsit.me",
    );
    rerender(<TeamPadPage access="authorized" name="Moonbear" pad="notes" />);
    expect(screen.getByTitle("Team pad notes")).toHaveAttribute(
      "src",
      "https://pad.tripsit.me/p/notes",
    );
    expect(
      screen.getByRole("link", { name: "Open in a new tab" }),
    ).toHaveAttribute("href", "https://pad.tripsit.me/p/notes");
    expect(
      screen.getByRole("heading", { level: 1, name: "Team pad: notes" }),
    ).toBeInTheDocument();
  });

  it("does not frame the pad for someone who was denied", () => {
    render(<TeamPadPage access="denied" name="" pad="" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Team TripSit role");
    expect(screen.queryByTitle("Team pad")).not.toBeInTheDocument();
  });
});
