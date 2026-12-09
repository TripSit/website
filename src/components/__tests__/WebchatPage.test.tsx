import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import WebchatPage from "@/pages/webchat";

const fetchMock = jest.fn();
const state = (status = "NEW", messages: object[] = []) => ({
  status,
  displayName: "Ally",
  messages,
});
const response = (body: object, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
beforeEach(() => {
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
test("bootstraps an HttpOnly session through the backend after a missing cookie", async () => {
  fetchMock.mockResolvedValueOnce(response({}, 401));
  render(<WebchatPage />);
  await screen.findByLabelText("What should we call you?");
  expect(fetchMock.mock.calls[1][0]).toBe("/api/v2/webchat/session");
  expect(fetchMock.mock.calls[1][1]).toEqual(
    expect.objectContaining({ method: "POST", credentials: "same-origin" }),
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
  fetchMock.mockResolvedValueOnce(response(state("OPEN")));
  fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
  expect(
    await screen.findByRole("log", { name: "Conversation" }),
  ).toBeVisible();
  expect(fetchMock.mock.calls[1][1].body).toBe(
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
  expect(await screen.findByText("<img src=x onerror=alert(1)>")).toBeVisible();
  expect(screen.getByRole("log").querySelector("img")).toBeNull();
  expect(
    screen.getByRole("heading", { name: "A volunteer is helping" }),
  ).toBeVisible();
});
test("retries uncertain sends with the same request ID", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  fireEvent.change(await screen.findByLabelText("Your message"), {
    target: { value: "Hello" },
  });
  fetchMock.mockResolvedValueOnce(response({ uncertain: true }, 202));
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await screen.findByText(/Delivery is unconfirmed/);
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
test("resolution disables the composer", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
  await screen.findByLabelText("Your message");
  fetchMock.mockResolvedValueOnce(response(state("CLOSED")));
  fireEvent.click(screen.getByRole("button", { name: "I’m good now!" }));
  await screen.findByRole("heading", { name: "Conversation ended" });
  expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
});
test("requires explicit confirmation before deleting a conversation", async () => {
  fetchMock.mockResolvedValue(response(state("OPEN")));
  render(<WebchatPage />);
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
test("shows connection failure without inventing successful chat", async () => {
  fetchMock.mockResolvedValue(
    response({ error: "Guest chat is not available yet." }, 503),
  );
  render(<WebchatPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Guest chat is not available yet.",
  );
  expect(screen.queryByRole("log")).not.toBeInTheDocument();
});
