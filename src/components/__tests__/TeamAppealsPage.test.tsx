import { render, screen } from "@testing-library/react";
import type { GetServerSidePropsContext } from "next";
import TeamAppealsPage, { getServerSideProps } from "@/pages/team/appeals";
import TeamHome from "@/pages/team";
import Dashboard, {
  getServerSideProps as dashboardProps,
} from "@/pages/dashboard";
import DashboardAppeals, {
  getServerSideProps as dashboardAppealsProps,
} from "@/pages/dashboard/appeals";
import { writeStaffCookie } from "@/server/staff";

jest.mock("@/components/staff/AppealReview", () => ({
  __esModule: true,
  default: () => <div>Review queue</div>,
}));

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

async function load(body?: object) {
  if (body)
    jest
      .mocked(fetch)
      .mockResolvedValue({ ok: true, json: async () => body } as Response);
  const res = { setHeader: jest.fn(), statusCode: 200 };
  const result = (await getServerSideProps({
    req: { cookies: body ? sessionCookies() : {} },
    res,
    query: {},
  } as unknown as GetServerSidePropsContext)) as {
    props?: Record<string, unknown>;
    redirect?: { destination: string };
  };
  return { res, ...result };
}

describe("moderator section", () => {
  it("sends someone without a session to Discord sign-in and back", async () => {
    const { redirect } = await load();
    expect(redirect?.destination).toBe(
      "/api/staff/auth/login?to=team&page=%2Fteam%2Fappeals",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("admits a team member TripBot reports as a moderator", async () => {
    const { props, res } = await load({
      isTeamMember: true,
      isModerator: true,
      displayName: "Moonbear",
    });
    expect(props).toEqual({
      access: "authorized",
      name: "Moonbear",
      isModerator: true,
    });
    expect(res.statusCode).toBe(200);
  });

  it("refuses a team member without the Moderator role", async () => {
    const { props, res } = await load({ isTeamMember: true });
    expect(props).toEqual({
      access: "authorized",
      name: "Team member",
      isModerator: false,
    });
    expect(res.statusCode).toBe(403);
  });

  it("shows the queue to a moderator", () => {
    render(<TeamAppealsPage access="authorized" name="Moonbear" isModerator />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Ban appeal review" }),
    ).toBeVisible();
    expect(screen.getByText("Review queue")).toBeVisible();
    expect(screen.getByRole("link", { name: "Appeal review" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("shows no queue to a team member who isn't a moderator", () => {
    render(<TeamAppealsPage access="authorized" name="Moonbear" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Moderator role");
    expect(screen.queryByText("Review queue")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Appeal review" }),
    ).not.toBeInTheDocument();
  });

  it("lists the section on the portal home only for moderators", () => {
    const { rerender } = render(
      <TeamHome access="authorized" name="Moonbear" isModerator />,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Moderators" }),
    ).toBeVisible();
    expect(screen.getAllByRole("link", { name: /Appeal review/ })).toHaveLength(
      2,
    );
    rerender(<TeamHome access="authorized" name="Moonbear" />);
    expect(
      screen.queryByRole("heading", { name: "Moderators" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Appeal review/ }),
    ).not.toBeInTheDocument();
  });
});

describe("old staff dashboard", () => {
  it.each([
    ["/dashboard", dashboardProps, Dashboard],
    ["/dashboard/appeals", dashboardAppealsProps, DashboardAppeals],
  ] as const)(
    "redirects %s to the moderator section",
    async (_path, props, Page) => {
      await expect(props({} as GetServerSidePropsContext)).resolves.toEqual({
        redirect: { destination: "/team/appeals", permanent: false },
      });
      expect(render(<Page />).container).toBeEmptyDOMElement();
    },
  );
});
