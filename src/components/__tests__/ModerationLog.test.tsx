import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ModerationLog from "../staff/ModerationLog";
import TeamModerationPage from "@/pages/team/moderation";

const action = {
  id: "1",
  type: "TIMEOUT",
  description: "Take a break",
  internal_note: "Spamming the lounge",
  created_at: "2026-01-01T00:00:00.000Z",
  expires_at: "2026-01-02T00:00:00.000Z",
  repealed_at: "2026-01-01T12:00:00.000Z",
  member: { discord_id: "123", username: "Example member" },
  created_by: { discord_id: "456", username: "Moonbear" },
  repealed_by: null,
};

function reply(body: object, ok = true) {
  jest
    .mocked(fetch)
    .mockResolvedValue({ ok, json: async () => body } as Response);
}

function mount(ui = <ModerationLog />) {
  return render(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
}

beforeEach(() => {
  global.fetch = jest.fn();
  reply({ actions: [action], hasMore: true });
});

it("shows what happened, to whom, by whom and why", async () => {
  mount();
  const card = await screen.findByRole("article", {
    name: "Timeout: Example member",
  });
  for (const text of [
    "by Moonbear",
    "Spamming the lounge",
    "Take a break",
    "Expires",
    "by Unknown",
  ]) {
    expect(card).toHaveTextContent(text);
  }
});

it("leaves out empty details and names a member without a user record by ID", async () => {
  reply({
    actions: [
      {
        ...action,
        description: null,
        expires_at: null,
        repealed_at: null,
        member: { discord_id: "123", username: null },
        created_by: null,
      },
    ],
    hasMore: false,
  });
  mount();
  const card = await screen.findByRole("article", { name: "Timeout: 123" });
  expect(card).not.toHaveTextContent("Message sent");
  expect(card).not.toHaveTextContent("Expires");
  expect(card).not.toHaveTextContent("Repealed");
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
});

it("pages, and returns to the first page when the filter changes", async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole("article");
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Page 2")).toBeVisible();
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/staff/moderation?page=1",
    expect.anything(),
  );
  await user.selectOptions(screen.getByLabelText("Action type"), "Ban");
  expect(screen.getByText("Page 1")).toBeVisible();
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/staff/moderation?type=FULL_BAN&page=0",
    expect.anything(),
  );
});

it("says when a page is empty", async () => {
  reply({ actions: [], hasMore: false });
  mount();
  expect(await screen.findByText("No actions on this page.")).toBeVisible();
});

it("shows an error with a sign-in that returns to the log", async () => {
  reply({ error: "Your staff session expired. Sign in again." }, false);
  const { container } = mount();
  expect(await screen.findByRole("alert")).toHaveTextContent("expired");
  expect(container.querySelector('input[name="page"]')).toHaveValue(
    "/team/moderation",
  );
});

it("requests no records for a team member who isn't a moderator", () => {
  mount(<TeamModerationPage access="authorized" name="Moonbear" />);
  expect(screen.getByRole("alert")).toHaveTextContent("Moderator role");
  expect(fetch).not.toHaveBeenCalled();
});

it("shows the log on the moderator page", async () => {
  mount(<TeamModerationPage access="authorized" name="Moonbear" isModerator />);
  expect(
    screen.getByRole("heading", { level: 1, name: "Moderation log" }),
  ).toBeVisible();
  expect(await screen.findByRole("article")).toBeVisible();
});
