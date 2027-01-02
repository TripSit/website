import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import WebchatPage, { getServerSideProps } from "@/pages/webchat";
import { webchatMode } from "@/utils/webchatMode.server";

import { getWebchatGuest } from "../webchatGuest";
import { rememberDisplayName, rememberRequestCount } from "../webchatPrivacy";

async function resumeConversation() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Resume conversation" }),
  );
}

const fetchMock = jest.fn();
const state = (status = "NEW", messages: object[] = []) => ({
  status,
  displayName: status === "NEW" ? null : "Ally",
  messages,
});
const response = (body: object, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(response(state()));
  global.fetch = fetchMock;
  Object.defineProperty(AbortSignal, "timeout", {
    configurable: true,
    value: () => new AbortController().signal,
  });
});

test("shows the guest intake without Discord navigation", async () => {
  render(<WebchatPage />);
  expect(
    await screen.findByLabelText("What should we call you?"),
  ).toBeVisible();
  expect(
    screen.getByLabelText("What substance? How much taken? How long ago?"),
  ).not.toBeRequired();
  expect(
    screen.queryByRole("navigation", { name: "Main" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "TripSit home" })).toHaveAttribute(
    "href",
    "/",
  );
});
test("creates no session when the page opens, only when the visitor asks for support", async () => {
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  expect(fetchMock.mock.calls.map((call) => call[1].method)).toEqual(["GET"]);
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValue(response(state("OPEN")));
  await submitIntake();
  await screen.findByRole("log");
  const writes = fetchMock.mock.calls.filter(
    (call) => call[1].method === "POST",
  );
  // The session (and its cookie) comes first, so a lost answer to the request can be picked up again.
  expect(writes.map((call) => call[0])).toEqual([
    "/api/v2/webchat/session",
    "/api/v2/webchat/request",
  ]);
  expect(writes[0][1]).toEqual(
    expect.objectContaining({ credentials: "same-origin" }),
  );
});
test("submits the existing intake fields and switches to one conversation", async () => {
  render(<WebchatPage />);
  fireEvent.change(await screen.findByLabelText("What should we call you?"), {
    target: { value: "Ally" },
  });
  fireEvent.change(
    screen.getByLabelText("What’s going on? Give us the details!"),
    { target: { value: "Feeling anxious" } },
  );
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValueOnce(response(state("OPEN")));
  fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
  expect(
    await screen.findByRole("log", { name: "Conversation" }),
  ).toBeVisible();
  expect(fetchMock.mock.calls[2][1].body).toBe(
    JSON.stringify({
      displayName: "Ally",
      triage: "",
      intro: "Feeling anxious",
    }),
  );
  expect(
    screen.queryByLabelText("What should we call you?"),
  ).not.toBeInTheDocument();
});
test("resumes the thread and displays helper text safely", async () => {
  fetchMock.mockResolvedValue(
    response(
      state("OWNED", [
        {
          id: "1",
          author: "Volunteer",
          text: "<img src=x onerror=alert(1)>",
          at: "2026-12-09T12:00:00Z",
          guest: false,
        },
      ]),
    ),
  );
  render(<WebchatPage />);
  await resumeConversation();
  expect(await screen.findByText("<img src=x onerror=alert(1)>")).toBeVisible();
  expect(screen.getByRole("log").querySelector("img")).toBeNull();
  expect(
    screen.getByRole("heading", { name: "A volunteer is helping" }),
  ).toBeVisible();
});
describe("the Enter key", () => {
  const sends = () =>
    fetchMock.mock.calls.filter((call) => call[0].endsWith("/messages"));
  async function typed(value: string) {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    render(<WebchatPage />);
    await resumeConversation();
    const composer = await screen.findByLabelText("Your message");
    fireEvent.change(composer, { target: { value } });
    return composer;
  }
  test("sends the message", async () => {
    const composer = await typed("Hello");
    expect(composer).toHaveAccessibleDescription(
      "Enter sends. Shift+Enter starts a new line.",
    );
    fetchMock.mockResolvedValueOnce(response({ uncertain: false }));
    // Prevented, so no new line goes into the box.
    expect(fireEvent.keyDown(composer, { key: "Enter" })).toBe(false);
    await waitFor(() => expect(composer).toHaveValue(""));
    expect(sends()).toHaveLength(1);
    expect(JSON.parse(sends()[0][1].body)).toEqual(
      expect.objectContaining({ text: "Hello" }),
    );
  });
  test("leaves Shift+Enter to start a new line", async () => {
    const composer = await typed("First line");
    expect(fireEvent.keyDown(composer, { key: "Enter", shiftKey: true })).toBe(
      true,
    );
    expect(sends()).toHaveLength(0);
    expect(composer).toHaveValue("First line");
  });
  test("leaves an input method's Enter alone while it is composing", async () => {
    const composer = await typed("にほん");
    expect(
      fireEvent.keyDown(composer, { key: "Enter", isComposing: true }),
    ).toBe(true);
    expect(sends()).toHaveLength(0);
  });
  test("sends nothing, and adds no line, when there is nothing to send", async () => {
    const composer = await typed("   ");
    expect(fireEvent.keyDown(composer, { key: "Enter" })).toBe(false);
    expect(sends()).toHaveLength(0);
    expect(composer).toHaveValue("   ");
  });
});
test("retries uncertain sends with the same request ID", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  fireEvent.change(await screen.findByLabelText("Your message"), {
    target: { value: "Hello" },
  });
  fetchMock.mockResolvedValueOnce(response({ uncertain: true }, 202));
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await screen.findByText(/couldn’t confirm your message arrived/);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Check delivery" }),
    ).toBeEnabled(),
  );
  const sent = JSON.parse(
    fetchMock.mock.calls.find((call) => call[0].endsWith("/messages"))[1].body,
  );
  fetchMock.mockResolvedValueOnce(response({ uncertain: false }));
  fireEvent.click(screen.getByRole("button", { name: "Check delivery" }));
  await waitFor(() =>
    expect(screen.getByLabelText("Your message")).toHaveValue(""),
  );
  const writes = fetchMock.mock.calls.filter((call) =>
    call[0].endsWith("/messages"),
  );
  expect(JSON.parse(writes[1][1].body)).toEqual(sent);
});
test.each([
  [
    "it wasn’t delivered",
    {
      code: "NOT_SENT",
      error: "Your message wasn’t delivered. You can send it again.",
    },
    502,
  ],
  ["the chat refused it", { error: "Please wait before trying again." }, 429],
])(
  "keeps a message in the box to send again when TripBot says %s",
  async (_case, body, status) => {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    render(<WebchatPage />);
    await resumeConversation();
    fireEvent.change(await screen.findByLabelText("Your message"), {
      target: { value: "Hello" },
    });
    fetchMock.mockResolvedValueOnce(response(body, status));
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(body.error);
    const composer = screen.getByLabelText("Your message");
    expect(composer).toHaveValue("Hello");
    expect(composer).not.toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled();
  },
);
test("asks the visitor to check delivery when TripBot doesn't answer a send", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  fireEvent.change(await screen.findByLabelText("Your message"), {
    target: { value: "Hello" },
  });
  fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /couldn’t confirm your message arrived/,
  );
  expect(
    await screen.findByRole("button", { name: "Check delivery" }),
  ).toBeEnabled();
  expect(screen.getByLabelText("Your message")).toHaveAttribute("readonly");
});
test("lets the visitor keep talking after a volunteer marks the chat resolved", async () => {
  fetchMock.mockResolvedValue(
    response({ ...state("RESOLVED"), writable: true }),
  );
  render(<WebchatPage />);
  await resumeConversation();
  expect(
    await screen.findByRole("heading", {
      name: "A volunteer marked this resolved",
    }),
  ).toBeVisible();
  expect(screen.getByLabelText("Your message")).toBeVisible();
  expect(screen.getByRole("button", { name: "I’m good now!" })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Start a new conversation" }),
  ).toBeNull();
});
test("resolution disables the composer", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  await screen.findByLabelText("Your message");
  fetchMock.mockResolvedValueOnce(response(state("CLOSED")));
  fireEvent.click(screen.getByRole("button", { name: "I’m good now!" }));
  expect(
    await screen.findByRole("heading", { name: "Conversation ended" }),
  ).toBeVisible();
  expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
});
test("requires explicit confirmation before deleting a conversation", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  await screen.findByLabelText("Your message");
  fireEvent.click(screen.getByText("Privacy and your conversation"));
  fireEvent.click(
    screen.getByRole("button", { name: "Delete my conversation" }),
  );
  expect(fetchMock.mock.calls.some((call) => call[1].method === "DELETE")).toBe(
    false,
  );
  fetchMock.mockResolvedValueOnce(response({ deleted: true }));
  fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
  await screen.findByRole("heading", { name: "Conversation deleted" });
  expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
});
test("lets the visitor turn alert sounds off, until they delete their conversation", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  const { unmount } = render(<WebchatPage />);
  await resumeConversation();
  const sound = await screen.findByRole("button", { name: "Sound" });
  expect(sound).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(sound);
  expect(sound).toHaveAttribute("aria-pressed", "false");
  expect(localStorage.getItem("tripsit.webchat.sound")).toBe("off");
  unmount();
  render(<WebchatPage />);
  await resumeConversation();
  expect(await screen.findByRole("button", { name: "Sound" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  fireEvent.click(screen.getByText("Privacy and your conversation"));
  fireEvent.click(
    screen.getByRole("button", { name: "Delete my conversation" }),
  );
  fetchMock.mockResolvedValueOnce(response({ deleted: true }));
  fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
  await screen.findByRole("heading", { name: "Conversation deleted" });
  expect(localStorage.getItem("tripsit.webchat.sound")).toBeNull();
});
test("hides the sound button once the conversation has ended", async () => {
  fetchMock.mockResolvedValue(response(state("CLOSED")));
  render(<WebchatPage />);
  await resumeConversation();
  await screen.findByRole("heading", { name: "Conversation ended" });
  expect(screen.queryByRole("button", { name: "Sound" })).toBeNull();
});
async function backupEmbed() {
  const join = await screen.findByRole("button", { name: "Join public chat" });
  expect(screen.getByText(/public Discord channel/)).toBeVisible();
  expect(screen.queryByTitle("Discord chat embed")).toBeNull();
  fireEvent.click(join);
  return screen.findByTitle("Discord chat embed");
}
const outage = /chat service isn’t responding/;
test.each([
  ["is switched off", () => response({ error: "Not available yet." }, 503)],
  ["doesn't answer", () => Promise.reject(new TypeError("Failed to fetch"))],
  [
    "answers with something other than JSON",
    () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    }),
  ],
  ["has no such route", () => response({}, 404)],
])("offers public chat with consent when TripBot %s", async (_case, answer) => {
  fetchMock.mockImplementation(answer);
  render(<WebchatPage />);
  expect(await backupEmbed()).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(outage);
  expect(screen.queryByRole("log")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("What should we call you?")).toBeNull();
  // The backup chat replaces this one for the visit: no more checks are made.
  const calls = fetchMock.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(fetchMock).toHaveBeenCalledTimes(calls);
});
test("offers public chat with consent when TripBot can't open a conversation", async () => {
  fetchMock.mockResolvedValue(response(state("UNAVAILABLE")));
  render(<WebchatPage />);
  expect(await backupEmbed()).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    /can’t open new conversations/,
  );
});

async function submitIntake() {
  fireEvent.change(await screen.findByLabelText("What should we call you?"), {
    target: { value: "Ally" },
  });
  fireEvent.change(
    screen.getByLabelText("What substance? How much taken? How long ago?"),
    { target: { value: "Tea" } },
  );
  fireEvent.change(
    screen.getByLabelText("What’s going on? Give us the details!"),
    { target: { value: "Feeling anxious" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
}
test("sends a request TripBot can't take to the backup chat", async () => {
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fetchMock.mockResolvedValue(response({ error: "Unavailable" }, 502));
  await submitIntake();
  expect(await backupEmbed()).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(outage);
});
test("sends a request to the backup chat when support stopped being available", async () => {
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValueOnce(
      response({ code: "UNAVAILABLE", error: "Unavailable" }, 503),
    );
  await submitIntake();
  expect(await backupEmbed()).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    /can’t open new conversations/,
  );
});
test("picks a request whose answer was lost back up from its session", async () => {
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue(response(state("PREPARING")));
  await submitIntake();
  expect(await screen.findByText("Opening your conversation…")).toBeVisible();
  expect(screen.queryByTitle("Discord chat embed")).toBeNull();
});
test("doesn't create a second session after starting over", async () => {
  fetchMock.mockResolvedValue(response(state("CLOSED")));
  render(<WebchatPage />);
  await resumeConversation();
  fetchMock.mockResolvedValue(response(state()));
  fireEvent.click(
    await screen.findByRole("button", { name: "I need help again" }),
  );
  await screen.findByLabelText("What should we call you?");
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValue(response(state("OPEN")));
  await submitIntake();
  await screen.findByRole("log");
  const writes = fetchMock.mock.calls
    .filter((call) => call[1].method === "POST")
    .map((call) => [call[0], call[1].body]);
  expect(writes).toEqual([
    ["/api/v2/webchat/session", JSON.stringify({ restart: true })],
    ["/api/v2/webchat/request", expect.any(String)],
  ]);
});
test("explains a rejected request without leaving for the backup chat", async () => {
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValueOnce(
      response({ error: "Enter a name (1–32 characters)." }, 400),
    );
  await submitIntake();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Enter a name (1–32 characters).",
  );
  expect(screen.getByLabelText("What should we call you?")).toBeVisible();
  expect(screen.queryByTitle("Discord chat embed")).toBeNull();
});
test("lets the visitor try a failed opening again without rewriting it, or use the backup chat", async () => {
  fetchMock.mockResolvedValue(response(state("FAILED")));
  const view = render(<WebchatPage />);
  await resumeConversation();
  await screen.findByRole("heading", {
    name: "We couldn’t open your conversation",
  });
  expect(screen.queryByText(/Don’t submit/)).toBeNull();
  view.unmount();

  fetchMock.mockResolvedValue(response(state()));
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValue(response(state("FAILED")));
  await submitIntake();
  const retry = await screen.findByRole("button", { name: "Try again" });
  fetchMock.mockResolvedValue(response(state()));
  fireEvent.click(retry);
  expect(
    await screen.findByLabelText("What’s going on? Give us the details!"),
  ).toHaveValue("Feeling anxious");
  expect(
    screen.getByLabelText("What substance? How much taken? How long ago?"),
  ).toHaveValue("Tea");
  expect(
    fetchMock.mock.calls.some(
      (call) => call[1].body === JSON.stringify({ restart: true }),
    ),
  ).toBe(true);

  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValue(response(state("FAILED")));
  fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Use the backup chat" }),
  );
  expect(await backupEmbed()).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    /can’t see your earlier conversation/,
  );
});
test("offers the backup chat when a conversation loses TripBot, and keeps trying", async () => {
  jest.useFakeTimers();
  try {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    render(<WebchatPage />);
    await resumeConversation();
    await act(async () => {});
    expect(screen.getByLabelText("Your message")).toBeVisible();
    fetchMock.mockResolvedValue(response({ error: "Bad gateway" }, 502));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000 + 10000);
    });
    expect(
      screen.queryByRole("button", { name: "Use the backup chat" }),
    ).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20000);
    });
    expect(
      screen.getByRole("button", { name: "Use the backup chat" }),
    ).toBeVisible();
    // The conversation stays, and comes back with TripBot.
    expect(screen.getByLabelText("Your message")).toBeVisible();
    fetchMock.mockResolvedValue(response(state("OPEN")));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30000);
    });
    expect(
      screen.queryByRole("button", { name: "Use the backup chat" }),
    ).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test("shows warm lines and Fireside before asking for support", async () => {
  render(<WebchatPage />);
  await screen.findByRole("button", { name: "Ask for support" });
  const resources = screen.getByRole("complementary", {
    name: "Other support options",
  });
  expect(
    within(resources).getByRole("link", { name: "Find a warm line" }),
  ).toHaveAttribute("href", "https://warmline.org/warmdir.html#directory");
  expect(
    within(resources).getByRole("link", { name: "Visit the Fireside Project" }),
  ).toHaveAttribute("href", "https://firesideproject.org/");
  expect(
    resources.compareDocumentPosition(
      screen.getByRole("button", { name: "Ask for support" }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test("keeps safety, finish guidance and intake above the conversation on resume", async () => {
  fetchMock.mockResolvedValue(
    response({
      ...state("OPEN"),
      intake: { triage: "Tea", intro: "Feeling anxious" },
    }),
  );
  render(<WebchatPage />);
  await resumeConversation();
  const log = await screen.findByRole("log");
  expect(
    screen.getByRole("complementary", { name: "Before we talk" }),
  ).toHaveTextContent("we do not call EMS on behalf of anyone");
  expect(screen.getByText(/When you’re feeling better/)).toBeVisible();
  const summary = screen.getByText("Your request, Ally");
  expect(
    summary.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(summary);
  expect(screen.getByText("Feeling anxious")).toBeVisible();
  expect(within(log).queryByText("Feeling anxious")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("complementary", { name: "Other support options" }),
  ).not.toBeInTheDocument();
});

test("prefills a remembered name after an expired session is explicitly restarted", async () => {
  rememberDisplayName("River");
  fetchMock.mockResolvedValue(response({}, 401));
  render(<WebchatPage />);
  await screen.findByRole("heading", { name: "Your session has expired" });
  expect(screen.getByRole("status")).toHaveTextContent("Session ended");
  expect(screen.queryByText("Connecting…")).not.toBeInTheDocument();
  fetchMock.mockResolvedValue(response(state()));
  fireEvent.click(
    screen.getByRole("button", { name: "Start a new conversation" }),
  );
  expect(await screen.findByLabelText("What should we call you?")).toHaveValue(
    "River",
  );
  expect(
    fetchMock.mock.calls.some(
      (call) =>
        call[0].endsWith("/session") &&
        call[1].body === JSON.stringify({ restart: true }),
    ),
  ).toBe(true);
  expect(screen.queryByRole("log")).not.toBeInTheDocument();
});

test("shows what TripBot stores on the page, with a copy to download", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  await screen.findByLabelText("Your message");
  fireEvent.click(screen.getByText("Privacy and your conversation"));
  fetchMock.mockResolvedValueOnce(
    response({
      displayName: "Ally",
      startedAt: "2026-12-09T12:00:00Z",
      expiresAt: "2026-12-15T12:00:00Z",
      conversation: state("OPEN", [{ id: "1" }, { id: "2" }]),
      note: "No support transcript is stored in the TripBot database.",
      protection: { networkRecorded: true, networkBanActive: false },
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Show what’s stored" }));
  const panel = await screen.findByRole("region", { name: "Your data" });
  expect(within(panel).getByText("Ally")).toBeVisible();
  expect(within(panel).getByText("2")).toBeVisible();
  expect(within(panel).getByText("Yes")).toBeVisible();
  expect(within(panel).getByText(/No support transcript/)).toBeVisible();
  expect(
    within(panel).getByRole("link", { name: "Download a copy" }),
  ).toHaveAttribute("href", "/api/v2/webchat/privacy");
  expect(fetchMock.mock.calls.at(-1)[0]).toBe("/api/v2/webchat/privacy");
});
test("says what deleting a conversation keeps before the visitor confirms", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  await screen.findByLabelText("Your message");
  fireEvent.click(screen.getByText("Privacy and your conversation"));
  fireEvent.click(
    screen.getByRole("button", { name: "Delete my conversation" }),
  );
  expect(
    screen.getByText(/support team keeps its own notes about the conversation/),
  ).toBeVisible();
});
test("forgets previously saved details on conversation deletion", async () => {
  rememberDisplayName("Ally");
  rememberRequestCount(4);
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  await screen.findByLabelText("Your message");
  expect(localStorage.getItem("tripsit.webchat.displayName")).toBe("Ally");
  fireEvent.click(screen.getByText("Privacy and your conversation"));
  fireEvent.click(
    screen.getByRole("button", { name: "Delete my conversation" }),
  );
  fetchMock.mockResolvedValueOnce(response({ deleted: true }));
  fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
  await screen.findByRole("heading", { name: "Conversation deleted" });
  expect(localStorage.getItem("tripsit.webchat.displayName")).toBeNull();
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBeNull();
});
test("lets the visitor start again after deleting, without creating a session until they ask", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  await screen.findByLabelText("Your message");
  fireEvent.click(screen.getByText("Privacy and your conversation"));
  fireEvent.click(
    screen.getByRole("button", { name: "Delete my conversation" }),
  );
  fetchMock.mockResolvedValueOnce(response({ deleted: true }));
  fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
  await screen.findByRole("heading", { name: "Conversation deleted" });

  fetchMock.mockClear();
  fetchMock.mockResolvedValue(response(state()));
  fireEvent.click(
    screen.getByRole("button", { name: "Start a new conversation" }),
  );
  expect(await screen.findByLabelText("What should we call you?")).toHaveValue(
    "",
  );
  await waitFor(() =>
    expect(fetchMock.mock.calls.map((call) => call[1].method)).toEqual(["GET"]),
  );

  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValue(response(state("OPEN")));
  await submitIntake();
  await screen.findByRole("log");
  expect(
    fetchMock.mock.calls
      .filter((call) => call[1].method === "POST")
      .map((call) => call[0]),
  ).toEqual(["/api/v2/webchat/session", "/api/v2/webchat/request"]);
});

test("still opens intake when browser storage is disabled", async () => {
  const read = jest
    .spyOn(Storage.prototype, "getItem")
    .mockImplementation(() => {
      throw new Error("Storage disabled");
    });
  const write = jest
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new Error("Storage disabled");
    });
  try {
    render(<WebchatPage />);
    expect(
      await screen.findByLabelText("What should we call you?"),
    ).toHaveValue("");
    fireEvent.change(screen.getByLabelText("What should we call you?"), {
      target: { value: "Ally" },
    });
    fireEvent.change(
      screen.getByLabelText("What’s going on? Give us the details!"),
      { target: { value: "Help" } },
    );
    fetchMock.mockResolvedValueOnce(response(state("OPEN")));
    fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
    await resumeConversation();
    expect(await screen.findByRole("log")).toBeVisible();
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});

test("keeps the expired screen and saved name when restart fails", async () => {
  rememberDisplayName("River");
  fetchMock.mockResolvedValue(response({}, 401));
  render(<WebchatPage />);
  await screen.findByRole("heading", { name: "Your session has expired" });
  fetchMock.mockResolvedValue(
    response({ error: "Please wait before trying again." }, 429),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start a new conversation" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Please wait before trying again.",
  );
  expect(localStorage.getItem("tripsit.webchat.displayName")).toBe("River");
  expect(
    screen.queryByLabelText("What should we call you?"),
  ).not.toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Start a new conversation" }),
    ).toBeEnabled(),
  );
});

test("counts confirmed requests locally and shares context only when selected", async () => {
  rememberRequestCount(3);
  const offset = jest
    .spyOn(Date.prototype, "getTimezoneOffset")
    .mockReturnValue(300);
  try {
    render(<WebchatPage />);
    fireEvent.change(await screen.findByLabelText("What should we call you?"), {
      target: { value: "Ally" },
    });
    fireEvent.change(
      screen.getByLabelText("What’s going on? Give us the details!"),
      { target: { value: "Help" } },
    );
    const share = screen.getByRole("checkbox", {
      name: /Share my local time and request count/,
    });
    expect(share).not.toBeChecked();
    fireEvent.click(share);
    fetchMock
      .mockResolvedValueOnce(response(state()))
      .mockResolvedValueOnce(response(state("OPEN")));
    fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
    await screen.findByRole("log");
    expect(
      JSON.parse(
        fetchMock.mock.calls.find((call) => call[0].endsWith("/request"))[1]
          .body,
      ).browserContext,
    ).toEqual({ requestNumber: 4, utcOffsetMinutes: 300 });
    expect(localStorage.getItem("tripsit.webchat.requestCount")).toBe("4");
    fireEvent.click(screen.getByText("Privacy and your conversation"));
    fireEvent.click(
      screen.getByRole("button", { name: "Reset request count" }),
    );
    expect(localStorage.getItem("tripsit.webchat.requestCount")).toBeNull();
    expect(screen.getByRole("log")).toBeVisible();
  } finally {
    offset.mockRestore();
  }
});

test("does not increment the browser counter when resuming an existing chat", async () => {
  rememberRequestCount(4);
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  await screen.findByRole("log");
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBe("4");
});

test("counts a confirmed request once after a lost submit response", async () => {
  render(<WebchatPage />);
  fireEvent.change(await screen.findByLabelText("What should we call you?"), {
    target: { value: "Ally" },
  });
  fireEvent.change(
    screen.getByLabelText("What’s going on? Give us the details!"),
    { target: { value: "Help" } },
  );
  fireEvent.click(
    screen.getByRole("checkbox", {
      name: /Share my local time and request count/,
    }),
  );
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockRejectedValueOnce(new Error("Response lost"))
    .mockResolvedValue(response(state("OPEN")));
  fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
  await screen.findByRole("log");
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBe("1");
});

test("requires resume when another tab opens a conversation during intake", async () => {
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fireEvent.click(screen.getByRole("checkbox", { name: /Remember my name/ }));
  fireEvent.click(
    screen.getByRole("checkbox", {
      name: /Share my local time and request count/,
    }),
  );
  fetchMock.mockResolvedValue(
    response({
      ...state("OPEN", [
        { id: "private", text: "Private reply", guest: false },
      ]),
      intake: { triage: "Private details", intro: "Private request" },
    }),
  );
  await submitIntake();
  await screen.findByRole("button", { name: "Resume conversation" });
  expect(screen.queryByText("Private reply")).not.toBeInTheDocument();
  expect(screen.queryByText("Private request")).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/request"))).toBe(
    false,
  );
  expect(localStorage.getItem("tripsit.webchat.displayName")).toBeNull();
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBeNull();
  await resumeConversation();
  expect(await screen.findByText("Private reply")).toBeVisible();
});

const elsewhere = () =>
  response(
    state("OPEN", [{ id: "private", text: "Private reply", guest: false }]),
  );
async function staysHidden() {
  await screen.findByRole("button", { name: "Resume conversation" });
  expect(screen.queryByText("Private reply")).not.toBeInTheDocument();
}
test("requires resume when another tab opens a conversation while starting over", async () => {
  fetchMock.mockResolvedValue(response(state("CLOSED")));
  render(<WebchatPage />);
  await resumeConversation();
  fetchMock.mockResolvedValue(response(state()));
  fireEvent.click(
    await screen.findByRole("button", { name: "I need help again" }),
  );
  await screen.findByLabelText("What should we call you?");
  fetchMock.mockResolvedValue(elsewhere());
  await submitIntake();
  await staysHidden();
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/request"))).toBe(
    false,
  );
});
test("requires resume for another tab's conversation after a refused request", async () => {
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValueOnce(response({ error: "Enter a name." }, 400))
    .mockResolvedValueOnce(response(state()));
  await submitIntake();
  await screen.findByRole("alert");
  fetchMock.mockResolvedValue(elsewhere());
  fireEvent(document, new Event("visibilitychange"));
  await staysHidden();
});
test("keeps a new conversation hidden when the visitor hides it as it opens", async () => {
  let finish!: (value: object) => void;
  const waiting = new Promise<object>((resolve) => {
    finish = resolve;
  });
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockReturnValueOnce(waiting)
    .mockResolvedValue(response(state("PREPARING")));
  await submitIntake();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  // A check made while the request is still opening shows its progress.
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText("Opening your conversation…");
  fireEvent.click(screen.getByRole("button", { name: "Hide conversation" }));
  await act(async () => {
    finish(elsewhere());
  });
  await staysHidden();
});

test("counts a request once when it finishes opening asynchronously", async () => {
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  fireEvent.click(
    screen.getByRole("checkbox", {
      name: /Share my local time and request count/,
    }),
  );
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValueOnce(response(state("PREPARING")))
    .mockResolvedValue(response(state("OPEN")));
  await submitIntake();
  await screen.findByText("Opening your conversation…");
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBeNull();
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() =>
    expect(localStorage.getItem("tripsit.webchat.requestCount")).toBe("1"),
  );
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(3));
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBe("1");
  expect(await screen.findByRole("log")).toBeVisible();
});

test.each(["PAUSED", "BLOCKED"])(
  "shows %s clearly with support resources and no guest composer",
  async (status) => {
    fetchMock.mockResolvedValue(
      response({
        status,
        displayName: "Ally",
        messages: [],
        notice: "Access restricted",
        privacyAvailable: true,
      }),
    );
    render(<WebchatPage />);
    expect(await screen.findByText("Access restricted")).toBeVisible();
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Ask for support" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Visit the Fireside Project" }),
    ).toBeVisible();
    fireEvent.click(screen.getByText("Privacy and your conversation"));
    expect(
      screen.getByRole("button", { name: "Show what’s stored" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Delete my conversation" }),
    ).toBeVisible();
  },
);
test.each([
  ["PAUSED", 503],
  ["BLOCKED", 403],
])(
  "handles anonymous %s without pretending to connect or offering unavailable privacy access",
  async (code, status) => {
    fetchMock.mockResolvedValue(
      response({ code, error: "Restricted network" }, status as number),
    );
    render(<WebchatPage />);
    expect(await screen.findByText("Restricted network")).toBeVisible();
    expect(
      screen.queryByText("Connecting to TripSit…"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("What should we call you?"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Privacy and your conversation"));
    expect(
      screen.queryByRole("button", { name: "Delete my conversation" }),
    ).not.toBeInTheDocument();
  },
);

test("recovers an anonymous paused visitor when webchat resumes", async () => {
  jest.useFakeTimers();
  try {
    fetchMock.mockResolvedValue(
      response({ code: "PAUSED", error: "Paused" }, 503),
    );
    render(<WebchatPage />);
    await act(async () => {});
    expect(screen.getByText("Paused")).toBeVisible();
    fetchMock.mockResolvedValue(response(state()));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30000);
    });
    expect(screen.getByLabelText("What should we call you?")).toBeVisible();
    expect(fetchMock.mock.calls.at(-1)[1].method).toBe("GET");
  } finally {
    jest.useRealTimers();
  }
});

test("receives live SSE state without an extra message poll, and closes the stream on unmount", async () => {
  let listener: (event: { data: string }) => void = () => {};
  const close = jest.fn();
  class Stream {
    onerror: (() => void) | null = null;
    addEventListener(_name: string, callback: typeof listener) {
      listener = callback;
    }
    close = close;
  }
  Object.defineProperty(globalThis, "EventSource", {
    configurable: true,
    value: Stream,
  });
  try {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    const view = render(<WebchatPage />);
    await resumeConversation();
    await screen.findByLabelText("Your message");
    const calls = fetchMock.mock.calls.length;
    act(() =>
      listener({
        data: JSON.stringify(
          state("OWNED", [
            {
              id: "live",
              author: "Helper",
              text: "Live reply",
              at: new Date().toISOString(),
              guest: false,
            },
          ]),
        ),
      }),
    );
    expect(await screen.findByText("Live reply")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    view.unmount();
    expect(close).toHaveBeenCalled();
  } finally {
    Object.defineProperty(globalThis, "EventSource", {
      configurable: true,
      value: undefined,
    });
  }
});

test("falls back to an authenticated state refresh when SSE disconnects", async () => {
  let disconnect = () => {};
  const close = jest.fn();
  class Stream {
    onerror: (() => void) | null = null;
    constructor() {
      disconnect = () => this.onerror?.();
    }
    addEventListener() {}
    close = close;
  }
  Object.defineProperty(globalThis, "EventSource", {
    configurable: true,
    value: Stream,
  });
  try {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    render(<WebchatPage />);
    await resumeConversation();
    await screen.findByLabelText("Your message");
    fetchMock.mockResolvedValue(
      response({
        status: "BLOCKED",
        notice: "Network blocked",
        displayName: "Ally",
        messages: [],
      }),
    );
    act(() => disconnect());
    expect(await screen.findByText("Network blocked")).toBeVisible();
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
    expect(close).toHaveBeenCalled();
  } finally {
    Object.defineProperty(globalThis, "EventSource", {
      configurable: true,
      value: undefined,
    });
  }
});

test("reopens a stream after a fatal connection error while polling remains available", async () => {
  jest.useFakeTimers();
  let disconnect = () => {};
  const opened = jest.fn();
  const closed = jest.fn();
  class Stream {
    static readonly CLOSED = 2;
    readyState = 1;
    onerror: (() => void) | null = null;
    constructor() {
      opened();
      disconnect = () => {
        this.readyState = 2;
        this.onerror?.();
      };
    }
    addEventListener() {}
    close = closed;
  }
  Object.defineProperty(globalThis, "EventSource", {
    configurable: true,
    value: Stream,
  });
  try {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    const view = render(<WebchatPage />);
    await resumeConversation();
    await act(async () => {});
    expect(opened).toHaveBeenCalledTimes(1);
    await act(async () => {
      disconnect();
    });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10000);
    });
    expect(opened).toHaveBeenCalledTimes(2);
    expect(closed).toHaveBeenCalledTimes(1);
    view.unmount();
  } finally {
    jest.useRealTimers();
    Object.defineProperty(globalThis, "EventSource", {
      configurable: true,
      value: undefined,
    });
  }
});

test("does not let an older in-flight poll replace a newer streamed reply", async () => {
  jest.useFakeTimers();
  let listener: (event: { data: string }) => void = () => {};
  class Stream {
    onerror = null;
    addEventListener(_event: string, callback: typeof listener) {
      listener = callback;
    }
    close() {}
  }
  Object.defineProperty(globalThis, "EventSource", {
    configurable: true,
    value: Stream,
  });
  try {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    const view = render(<WebchatPage />);
    await resumeConversation();
    await act(async () => {});
    let finish: (value: object) => void = () => {};
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    act(() =>
      listener({
        data: JSON.stringify(
          state("OPEN", [
            {
              id: "new",
              author: "Helper",
              text: "Newest reply",
              at: new Date().toISOString(),
              guest: false,
            },
          ]),
        ),
      }),
    );
    await act(async () => {
      finish(response(state("OPEN")));
    });
    expect(screen.getByText("Newest reply")).toBeVisible();
    view.unmount();
  } finally {
    jest.useRealTimers();
    Object.defineProperty(globalThis, "EventSource", {
      configurable: true,
      value: undefined,
    });
  }
});

test.each(["ARCHIVED", "CLOSED", "RESOLVED"])(
  "starts a fresh request after a %s conversation TripBot can't pick back up",
  async (status) => {
    fetchMock.mockResolvedValue(
      response({
        ...state(status),
        intake: { triage: "Previous substance", intro: "Previous question" },
      }),
    );
    render(<WebchatPage />);
    await resumeConversation();
    await screen.findByRole("button", { name: "I need help again" });
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
    fetchMock.mockResolvedValue(response(state()));
    fireEvent.click(screen.getByRole("button", { name: "I need help again" }));
    expect(
      await screen.findByLabelText("What should we call you?"),
    ).toHaveValue("Ally");
    expect(
      screen.getByLabelText("What substance? How much taken? How long ago?"),
    ).toHaveValue("");
    expect(
      screen.getByLabelText("What’s going on? Give us the details!"),
    ).toHaveValue("");
    expect(
      screen.getByLabelText("What’s going on? Give us the details!"),
    ).toBeRequired();
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some((call) => call[0].endsWith("/request")),
    ).toBe(false);
  },
);

test("offers the shared theme switch without losing a drafted message", async () => {
  document.documentElement.dataset.theme = "light";
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  const composer = await screen.findByLabelText("Your message");
  fireEvent.change(composer, { target: { value: "Still writing" } });
  fireEvent.click(screen.getByRole("button", { name: "Use the dark theme" }));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("theme")).toBe("dark");
  expect(composer).toHaveValue("Still writing");
  fireEvent.click(screen.getByRole("button", { name: "Use the light theme" }));
  expect(document.documentElement.dataset.theme).toBe("light");
  delete document.documentElement.dataset.theme;
});

test("does not read, save, or share optional context before opt-in", async () => {
  const key = "tripsit.webchat.requestCount";
  rememberRequestCount(7);
  const reads = jest.spyOn(Storage.prototype, "getItem");
  const writes = jest.spyOn(Storage.prototype, "setItem");
  const clock = jest.spyOn(Date.prototype, "getTimezoneOffset");
  try {
    render(<WebchatPage />);
    fireEvent.change(await screen.findByLabelText("What should we call you?"), {
      target: { value: "Ally" },
    });
    const choice = screen.getByRole("checkbox", {
      name: /Share my local time and request count/,
    });
    expect(choice).toBeVisible();
    expect(choice).not.toBeChecked();
    expect(choice.closest("details")).toBeNull();
    fireEvent.change(
      screen.getByLabelText("What’s going on? Give us the details!"),
      { target: { value: "Help" } },
    );
    fetchMock
      .mockResolvedValueOnce(response(state()))
      .mockResolvedValue(response(state("OPEN")));
    fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
    await screen.findByLabelText("Your message");
    expect(reads).not.toHaveBeenCalledWith(key);
    expect(writes.mock.calls.some(([storedKey]) => storedKey === key)).toBe(
      false,
    );
    expect(clock).not.toHaveBeenCalled();
    const body = JSON.parse(
      fetchMock.mock.calls.find((call) => call[0].endsWith("/request"))[1].body,
    );
    expect(body).not.toHaveProperty("browserContext");
  } finally {
    reads.mockRestore();
    writes.mockRestore();
    clock.mockRestore();
  }
});

test("withdrawing optional context clears the saved count", async () => {
  rememberRequestCount(3);
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  const choice = screen.getByRole("checkbox", {
    name: /Share my local time and request count/,
  });
  fireEvent.click(choice);
  expect(choice).toBeChecked();
  fireEvent.click(choice);
  expect(choice).not.toBeChecked();
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBeNull();
});

test("links volunteers' web addresses safely and dates older messages", async () => {
  fetchMock.mockResolvedValue(
    response(
      state("OWNED", [
        {
          id: "1",
          author: "Volunteer",
          text: "Read https://wiki.tripsit.me/wiki/Sertraline_(Zoloft). Or javascript:alert(1)",
          at: "2020-01-02T12:00:00Z",
          guest: false,
        },
        {
          id: "2",
          author: "Ally",
          text: "My link https://example.com stays text",
          at: new Date().toISOString(),
          guest: true,
        },
      ]),
    ),
  );
  render(<WebchatPage />);
  await resumeConversation();
  const log = await screen.findByRole("log");
  const links = within(log).getAllByRole("link");
  expect(links).toHaveLength(1);
  expect(links[0]).toHaveAttribute(
    "href",
    "https://wiki.tripsit.me/wiki/Sertraline_(Zoloft)",
  );
  expect(links[0]).toHaveAttribute("target", "_blank");
  expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");
  expect(within(log).getByText(/Or javascript:alert\(1\)/)).toBeVisible();
  const [older, today] = within(log).getAllByRole("time" as never);
  expect(older).toHaveTextContent(/Jan/);
  expect(today).not.toHaveTextContent(
    /Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec/,
  );
  expect(today).toHaveTextContent(/\d:\d\d/);
});

test("counts replies in the tab title while it is hidden, and checks at once on return", async () => {
  let listener: (event: { data: string }) => void = () => {};
  class Stream {
    onerror = null;
    addEventListener(_event: string, callback: typeof listener) {
      listener = callback;
    }
    close() {}
  }
  Object.defineProperty(globalThis, "EventSource", {
    configurable: true,
    value: Stream,
  });
  let hidden = false;
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
  document.title = "Live Chat - TripSit";
  const reply = (id: string) => ({
    id,
    author: "Helper",
    text: `Reply ${id}`,
    at: new Date().toISOString(),
    guest: false,
  });
  try {
    fetchMock.mockResolvedValue(response(state("OPEN", [reply("1")])));
    render(<WebchatPage />);
    await resumeConversation();
    await screen.findByText("Reply 1");
    hidden = true;
    act(() =>
      listener({
        data: JSON.stringify(
          state("OPEN", [reply("1"), reply("2"), reply("3")]),
        ),
      }),
    );
    expect(document.title).toBe("(2) Live Chat - TripSit");
    const calls = fetchMock.mock.calls.length;
    hidden = false;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(document.title).toBe("Live Chat - TripSit");
    await waitFor(() => expect(fetchMock.mock.calls).toHaveLength(calls + 1));
  } finally {
    Object.defineProperty(globalThis, "EventSource", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
  }
});

test("flashes the tab when a volunteer asks for the visitor's attention while they're away", async () => {
  let listener: (event: { data: string }) => void = () => {};
  class Stream {
    onerror = null;
    addEventListener(_event: string, callback: typeof listener) {
      listener = callback;
    }
    close() {}
  }
  Object.defineProperty(globalThis, "EventSource", {
    configurable: true,
    value: Stream,
  });
  let hidden = false;
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
  const focus = jest.spyOn(document, "hasFocus").mockReturnValue(true);
  document.title = "Live Chat - TripSit";
  const checkIn = {
    id: "2",
    author: "TripBot",
    text: "🔔 Helper is checking in: are you still there? Reply here when you can.",
    at: new Date().toISOString(),
    guest: false,
  };
  try {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    render(<WebchatPage />);
    await resumeConversation();
    await screen.findByLabelText("Your message");
    hidden = true;
    focus.mockReturnValue(false);
    act(() =>
      listener({
        data: JSON.stringify({
          ...state("OPEN", [checkIn]),
          attentionAt: new Date().toISOString(),
        }),
      }),
    );
    expect(document.title).toBe("🔔 Are you still there?");
    expect(screen.getByText(/is checking in/)).toBeInTheDocument();
    hidden = false;
    focus.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(document.title).toBe("Live Chat - TripSit");
  } finally {
    focus.mockRestore();
    Object.defineProperty(globalThis, "EventSource", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
  }
});

test("picks an ended conversation back up when the visitor needs help again", async () => {
  const earlier = {
    id: "1",
    author: "Volunteer",
    text: "Glad you're feeling better",
    at: "2026-12-09T12:00:00Z",
    guest: false,
  };
  fetchMock.mockResolvedValue(response(state("CLOSED", [earlier])));
  render(<WebchatPage />);
  await resumeConversation();
  expect(await screen.findByText(/we’ll pick it back up here/)).toBeVisible();
  fetchMock.mockResolvedValue(
    response({
      ...state("OPEN", [
        earlier,
        {
          id: "2",
          author: "TripBot",
          text: "Hey Ally (web guest), thanks for asking for help again.",
          at: "2026-12-09T13:00:00Z",
          guest: false,
        },
      ]),
      writable: true,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "I need help again" }));
  expect(await screen.findByLabelText("Your message")).toBeVisible();
  // The same conversation, with what was said before: no new request form.
  expect(screen.getByText("Glad you're feeling better")).toBeVisible();
  expect(screen.getByText(/thanks for asking for help again/)).toBeVisible();
  expect(screen.queryByLabelText("What should we call you?")).toBeNull();
  const writes = fetchMock.mock.calls
    .filter((call) => call[1].method === "POST")
    .map((call) => [call[0], call[1].body]);
  expect(writes).toEqual([
    ["/api/v2/webchat/session", JSON.stringify({ restart: true })],
  ]);
});
test("still offers a new conversation once a session has expired", async () => {
  fetchMock.mockResolvedValue(response({ error: "Expired" }, 401));
  render(<WebchatPage />);
  expect(
    await screen.findByRole("button", { name: "Start a new conversation" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "I need help again" }),
  ).toBeNull();
});

describe("pictures volunteers share", () => {
  const withPictures = (messages: object[]) =>
    fetchMock.mockResolvedValue(response(state("OPEN", messages)));
  test("shows them in the conversation, loaded through TripSit", async () => {
    withPictures([
      {
        id: "123456789012345678",
        author: "Volunteer",
        text: "",
        at: "2026-12-09T12:00:00Z",
        guest: false,
        media: [
          { kind: "image", name: "calm.png", width: 40, height: 30 },
          { kind: "video", name: "GIF", width: null, height: null },
        ],
      },
    ]);
    render(<WebchatPage />);
    await resumeConversation();
    const picture = await screen.findByRole("img", {
      name: "Picture shared by a volunteer: calm.png",
    });
    // From this site's own TripBot API, never from Discord.
    const source = new URL(picture.getAttribute("src") ?? "", location.href);
    expect(source.origin).toBe(location.origin);
    expect(source.pathname).toBe("/api/v2/webchat/media/123456789012345678/0");
    const gif = screen.getByLabelText("GIF shared by a volunteer");
    expect(gif).toHaveAttribute(
      "src",
      "/api/v2/webchat/media/123456789012345678/1",
    );
    expect(gif).toHaveProperty("muted", true);
    // No empty paragraph for a message that is only pictures.
    expect(screen.getByRole("log").querySelectorAll("article p")).toHaveLength(
      0,
    );
  });
  test("says so when a picture can't be shown", async () => {
    withPictures([
      {
        id: "123456789012345678",
        author: "Volunteer",
        text: "Here's a calming picture",
        at: "2026-12-09T12:00:00Z",
        guest: false,
        media: [{ kind: "image", name: "calm.png", width: 40, height: 30 }],
      },
    ]);
    render(<WebchatPage />);
    await resumeConversation();
    fireEvent.error(await screen.findByRole("img", { name: /calm.png/ }));
    expect(
      await screen.findByText("This picture couldn’t be shown."),
    ).toBeVisible();
    expect(screen.getByText("Here's a calming picture")).toBeVisible();
  });
  test("never shows pictures on the visitor's own messages", async () => {
    withPictures([
      {
        id: "123456789012345678",
        author: "Ally (web)",
        text: "hello",
        at: "2026-12-09T12:00:00Z",
        guest: true,
        media: [{ kind: "image", name: "x.png", width: 1, height: 1 }],
      },
    ]);
    render(<WebchatPage />);
    await resumeConversation();
    await screen.findByText("hello");
    expect(screen.getByRole("log").querySelector("img")).toBeNull();
  });
});

describe("only text can be sent", () => {
  test.each([
    ["pasted", "paste", "clipboardData"],
    ["dropped", "drop", "dataTransfer"],
  ])("refuses a %s picture or file, saying why", async (_how, kind, field) => {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    render(<WebchatPage />);
    await resumeConversation();
    const composer = await screen.findByLabelText("Your message");
    const fire = kind === "paste" ? fireEvent.paste : fireEvent.drop;
    expect(fire(composer, { [field]: { types: ["Files"] } })).toBe(false);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Only text can be sent here, so pictures and files can’t be added.",
    );
  });
  test("still pastes text that comes with a picture", async () => {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    render(<WebchatPage />);
    await resumeConversation();
    const composer = await screen.findByLabelText("Your message");
    expect(
      fireEvent.paste(composer, {
        clipboardData: { types: ["text/plain", "Files"] },
      }),
    ).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("emoji", () => {
  async function openPicker() {
    fetchMock.mockResolvedValue(response(state("OPEN")));
    render(<WebchatPage />);
    await resumeConversation();
    const composer = await screen.findByLabelText("Your message");
    fireEvent.change(composer, { target: { value: "Thank you " } });
    fireEvent.click(screen.getByRole("button", { name: "Add an emoji" }));
    return { composer, picker: screen.getByRole("dialog", { name: "Emoji" }) };
  }
  test("adds one to the message and goes back to typing", async () => {
    const { composer, picker } = await openPicker();
    expect(
      screen.getByRole("searchbox", { name: "Search emoji" }),
    ).toHaveFocus();
    fireEvent.click(within(picker).getByRole("button", { name: "red heart" }));
    expect(composer).toHaveValue("Thank you ❤️");
    expect(screen.queryByRole("dialog", { name: "Emoji" })).toBeNull();
  });
  test("finds them by name", async () => {
    const { picker } = await openPicker();
    fireEvent.change(within(picker).getByRole("searchbox"), {
      target: { value: "tea" },
    });
    expect(within(picker).getByRole("button", { name: "tea" })).toBeVisible();
    expect(within(picker).queryByRole("button", { name: "coffee" })).toBeNull();
    fireEvent.change(within(picker).getByRole("searchbox"), {
      target: { value: "zzz" },
    });
    expect(within(picker).getByText("No emoji match “zzz”.")).toBeVisible();
  });
  test("closes with Escape, back on its button", async () => {
    await openPicker();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Emoji" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add an emoji" })).toHaveFocus();
  });
  test("adds nothing past the message limit", async () => {
    const { composer, picker } = await openPicker();
    fireEvent.change(composer, { target: { value: "a".repeat(1999) } });
    fireEvent.click(within(picker).getByRole("button", { name: "red heart" }));
    expect(composer).toHaveValue("a".repeat(1999));
  });
});

describe("resources", () => {
  async function openResources(status = "NEW") {
    fetchMock.mockResolvedValue(response(state(status)));
    render(<WebchatPage />);
    if (status !== "NEW") await resumeConversation();
    fireEvent.click(await screen.findByRole("button", { name: "Resources" }));
    return screen.getByRole("region", { name: "Things that might help" });
  }
  test("offers music, trip toys and harm reduction in new tabs, keeping the chat", async () => {
    const panel = await openResources("OPEN");
    expect(screen.getByLabelText("Your message")).toBeVisible();
    for (const title of [
      "Breathe",
      "Ground yourself",
      "Music",
      "Trip toys",
      "Harm reduction",
      "Other places to talk",
    ])
      expect(
        within(panel).getByText(title, { selector: "summary" }),
      ).toBeVisible();
    const links = within(panel).getAllByRole("link");
    expect(links.length).toBeGreaterThan(20);
    for (const link of links) expect(link).toHaveAttribute("target", "_blank");
    expect(
      within(panel).getByRole("link", { name: /Peaceful Piano/ }),
    ).toHaveAttribute("rel", "noopener noreferrer");
    expect(
      within(panel).getByRole("link", { name: /TripSit factsheets/ }),
    ).toHaveAttribute("href", "/factsheets");
    for (const link of links)
      expect(link.getAttribute("href")).toMatch(/^(https:\/\/|\/)/);
  });
  test("closes with Escape or its button, back on Resources", async () => {
    await openResources();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.queryByRole("region", { name: "Things that might help" }),
    ).toBeNull();
    const toggle = screen.getByRole("button", { name: "Resources" });
    expect(toggle).toHaveFocus();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(
      screen.queryByRole("region", { name: "Things that might help" }),
    ).toBeNull();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
  test("breathes along, four seconds at a time", async () => {
    const panel = await openResources();
    jest.useFakeTimers();
    try {
      fireEvent.click(
        within(panel).getByRole("button", { name: "Start breathing together" }),
      );
      expect(within(panel).getByRole("status")).toHaveTextContent("Breathe in");
      act(() => {
        jest.advanceTimersByTime(4000);
      });
      expect(within(panel).getByRole("status")).toHaveTextContent("Hold");
      act(() => {
        jest.advanceTimersByTime(4000);
      });
      expect(within(panel).getByRole("status")).toHaveTextContent(
        "Breathe out",
      );
      fireEvent.click(within(panel).getByRole("button", { name: "Stop" }));
      expect(within(panel).queryByRole("status")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
  test("are there in the backup chat too", async () => {
    fetchMock.mockResolvedValue(response(state("UNAVAILABLE")));
    render(<WebchatPage />);
    expect(await backupEmbed()).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Resources" }));
    expect(
      screen.getByRole("region", { name: "Things that might help" }),
    ).toBeVisible();
  });
});

describe("WEBCHAT_MODE, the way back to WidgetBot", () => {
  afterEach(() => {
    delete process.env.WEBCHAT_MODE;
  });
  test.each([
    [undefined, "tripbot"],
    ["", "tripbot"],
    ["tripbot", "tripbot"],
    ["widgetbot", "widgetbot"],
    [" WidgetBot\n", "widgetbot"],
    ["widget-bot", "tripbot"],
  ])("reads %j as %s", (value, mode) => {
    expect(webchatMode(value)).toBe(mode);
  });
  test("is read on each request, so a restart is enough to switch", async () => {
    expect(await getServerSideProps()).toEqual({
      props: { mode: "tripbot" },
    });
    process.env.WEBCHAT_MODE = "widgetbot";
    expect(await getServerSideProps()).toEqual({
      props: { mode: "widgetbot" },
    });
  });
  test("asks before opening WidgetBot and never starts a private session", async () => {
    render(<WebchatPage mode="widgetbot" />);
    const newTab = { name: "Open chat in a new tab" };
    expect(screen.queryByRole("link", newTab)).toBeNull();
    expect(await backupEmbed()).toBeVisible();
    // The way in when the browser blocks the embed's third-party storage, as the same guest.
    const link = screen.getByRole("link", newTab);
    expect(link).toHaveAttribute("target", "_blank");
    const url = new URL(link.getAttribute("href") ?? "");
    expect(url.origin + url.pathname).toBe(
      "https://e.widgetbot.io/channels/960606557622657026/1052634176161054782/",
    );
    const guest = getWebchatGuest();
    expect(url.searchParams.get("username")).toBe(guest.username);
    expect(url.searchParams.get("avatar")).toBe(guest.avatar);
    expect(
      screen.getByRole("heading", { name: "TripSit live chat" }),
    ).toBeInTheDocument();
    // The site header and footer, as before TripBot's guest chat.
    expect(screen.getByRole("navigation", { name: "Main" })).toBeVisible();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(screen.queryByLabelText("What should we call you?")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

test("removes expired and legacy details, leaving the site theme alone", async () => {
  localStorage.setItem("tripsit.webchat.displayName", "Old name");
  localStorage.setItem("tripsit.webchat.requestCount", "3");
  localStorage.setItem(
    "tripsit.webchat.requestCount.expires",
    String(Date.now() - 1),
  );
  localStorage.setItem("theme", "light");
  render(<WebchatPage />);
  expect(await screen.findByLabelText("What should we call you?")).toHaveValue(
    "",
  );
  expect(localStorage.getItem("tripsit.webchat.displayName")).toBeNull();
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBeNull();
  expect(localStorage.getItem("theme")).toBe("light");
});
test("saves the confirmed nickname for 30 days only by choice", async () => {
  render(<WebchatPage />);
  const opt = await screen.findByRole("checkbox", { name: /Remember my name/ });
  expect(opt).not.toBeChecked();
  fireEvent.click(opt);
  const before = Date.now();
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockResolvedValue(
      response({ ...state("OPEN"), displayName: "Confirmed" }),
    );
  await submitIntake();
  await screen.findByRole("log");
  expect(localStorage.getItem("tripsit.webchat.displayName")).toBe("Confirmed");
  const expires = Number(
    localStorage.getItem("tripsit.webchat.displayName.expires"),
  );
  expect(expires).toBeGreaterThanOrEqual(before + 30 * 86400000);
  expect(expires).toBeLessThanOrEqual(Date.now() + 30 * 86400000);
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBeNull();
});
test("does not reveal an existing thread before resume, and keeps a hidden draft in memory", async () => {
  fetchMock.mockResolvedValue(
    response({
      ...state("OPEN"),
      intake: { triage: "Tea", intro: "Private intake" },
    }),
  );
  render(<WebchatPage />);
  await screen.findByRole("button", { name: "Resume conversation" });
  expect(screen.queryByRole("log")).toBeNull();
  expect(screen.queryByText("Private intake")).toBeNull();
  expect(screen.queryByText(/Ally/)).toBeNull();
  await resumeConversation();
  const draft = screen.getByLabelText("Your message");
  fireEvent.change(draft, { target: { value: "Unsent" } });
  fireEvent.click(screen.getByRole("button", { name: "Hide conversation" }));
  expect(screen.queryByDisplayValue("Unsent")).toBeNull();
  expect(screen.queryByRole("log")).toBeNull();
  await resumeConversation();
  expect(screen.getByLabelText("Your message")).toHaveValue("Unsent");
  expect(localStorage.getItem("tripsit.webchat.displayName")).toBeNull();
});
test("clearing details during a pending request cancels both storage choices", async () => {
  localStorage.setItem("theme", "dark");
  sessionStorage.setItem("tripsit:webchat-guest", "old");
  sessionStorage.setItem("tripsit.webchat.attention", "old");
  sessionStorage.setItem("other-session", "untouched");
  render(<WebchatPage />);
  fireEvent.click(
    await screen.findByRole("checkbox", { name: /Remember my name/ }),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Share my local time/ }),
  );
  let finish: (value: object) => void = () => {};
  const waiting = new Promise((resolve) => {
    finish = resolve;
  });
  fetchMock
    .mockResolvedValueOnce(response(state()))
    .mockReturnValueOnce(waiting);
  await submitIntake();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  fireEvent.click(screen.getByRole("button", { name: "Forget saved details" }));
  await act(async () => {
    finish(response(state("OPEN")));
  });
  expect(await screen.findByRole("log")).toBeVisible();
  expect(localStorage.getItem("tripsit.webchat.displayName")).toBeNull();
  expect(localStorage.getItem("tripsit.webchat.requestCount")).toBeNull();
  expect(localStorage.getItem("theme")).toBe("dark");
  expect(sessionStorage.getItem("other-session")).toBe("untouched");
  expect(sessionStorage.getItem("tripsit:webchat-guest")).toBeNull();
  expect(sessionStorage.getItem("tripsit.webchat.attention")).toBeNull();
  expect(fetchMock.mock.calls.some((call) => call[1].method === "DELETE")).toBe(
    false,
  );
});
test("can retry private chat without opening public chat", async () => {
  fetchMock.mockResolvedValueOnce(response(state("UNAVAILABLE")));
  render(<WebchatPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Retry private chat" }),
  );
  expect(
    await screen.findByLabelText("What should we call you?"),
  ).toBeVisible();
  expect(screen.queryByTitle("Discord chat embed")).toBeNull();
  expect(fetchMock.mock.calls.every((call) => call[1].method === "GET")).toBe(
    true,
  );
});
test("public chat requires fresh consent after leaving the page", async () => {
  const first = render(<WebchatPage mode="widgetbot" />);
  await backupEmbed();
  first.unmount();
  render(<WebchatPage mode="widgetbot" />);
  expect(screen.queryByTitle("Discord chat embed")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Join public chat" }),
  ).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
});
test("discreet mode uses a neutral title and turns off sound without overriding the stored choice", async () => {
  document.title = "Live Chat - TripSit";
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await resumeConversation();
  fireEvent.click(screen.getByRole("button", { name: "Discreet mode off" }));
  expect(document.title).toBe("TripSit");
  expect(screen.getByRole("button", { name: "Sound" })).toBeDisabled();
  expect(localStorage.getItem("tripsit.webchat.sound")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Discreet mode on" }));
  expect(document.title).toBe("Live Chat - TripSit");
  expect(screen.getByRole("button", { name: "Sound" })).toBeEnabled();
});
