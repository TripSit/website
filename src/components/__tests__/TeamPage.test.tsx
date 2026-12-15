import { render, screen } from "@testing-library/react";
import TeamPage from "@/pages/team";
import { checkTeamAccess } from "@/utils/team";

jest.mock("@/components/PageShell", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock("@/utils/team", () => ({ checkTeamAccess: jest.fn() }));
beforeEach(() => {
  sessionStorage.clear();
  jest.mocked(checkTeamAccess).mockReset();
});
afterEach(() => sessionStorage.clear());

test("asks visitors to sign in", async () => {
  render(<TeamPage />);
  expect(
    await screen.findByRole("link", { name: "Sign in with Discord" }),
  ).toHaveAttribute("href", "/login");
  expect(checkTeamAccess).not.toHaveBeenCalled();
});

test.each([true, false])(
  "rechecks Discord access when visiting /team: %s",
  async (allowed) => {
    sessionStorage.setItem("kc_token", "token");
    jest.mocked(checkTeamAccess).mockResolvedValue(allowed);
    render(<TeamPage />);
    if (allowed)
      expect(
        await screen.findByText("Welcome to the team area."),
      ).toBeVisible();
    else {
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "needs the TeamTripSit role",
      );
      expect(screen.queryByText("Welcome to the team area.")).toBeNull();
    }
    expect(checkTeamAccess).toHaveBeenCalledWith("token");
  },
);

test("keeps the team area closed when verification fails", async () => {
  sessionStorage.setItem("kc_token", "expired");
  jest.mocked(checkTeamAccess).mockRejectedValue(new Error("Unavailable"));
  render(<TeamPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t verify");
  expect(screen.queryByText("Welcome to the team area.")).toBeNull();
});
