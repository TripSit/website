import { render, screen, within } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import ComboFeedbackPage from "@/pages/combo/feedback";

jest.mock("next/head", () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

type Props = ComponentProps<typeof ComboFeedbackPage>;

const props = (overrides: Partial<Props> = {}): Props => ({
  status: "form",
  error: null,
  issueNumber: null,
  values: {
    name: "",
    contact: "",
    message: "",
    first: "mdma",
    second: "ssris",
  },
  options: [
    { slug: "mdma", name: "MDMA" },
    { slug: "ssris", name: "SSRIs" },
  ],
  started: 1_800_000_000_000,
  fallbackUrl: null,
  ...overrides,
});

test("posts a form that needs no account and says everything sent is public (#196)", () => {
  const { container } = render(<ComboFeedbackPage {...props()} />);
  expect(
    screen.getByRole("heading", { level: 1, name: "Combo chart feedback" }),
  ).toBeVisible();
  const form = container.querySelector("form");
  expect(form).toHaveAttribute("method", "post");
  expect(form).toHaveAttribute("action", "/combo/feedback");

  expect(screen.getByLabelText("First substance")).toHaveValue("mdma");
  expect(screen.getByLabelText("Second substance")).toHaveValue("ssris");
  expect(screen.getByLabelText("Your feedback")).toBeRequired();
  expect(screen.getByLabelText("Your name (optional)")).not.toBeRequired();
  expect(screen.getByText("Everything you send is public.")).toBeVisible();
  expect(
    screen.getByText(/shared with the content team on Discord/),
  ).toBeVisible();
  expect(
    screen.getByRole("link", { name: "TripSit's drug database on GitHub" }),
  ).toHaveAttribute("href", "https://github.com/TripSit/drugs/issues");
  expect(screen.getByRole("button", { name: "Send feedback" })).toHaveAttribute(
    "type",
    "submit",
  );

  // The bot trap is in the form, but not for people or screen readers.
  const trap = container.querySelector('input[name="website"]');
  expect(trap).toHaveAttribute("tabindex", "-1");
  expect(trap?.closest('[aria-hidden="true"]')).not.toBeNull();
  expect(container.querySelector('input[name="started"]')).toHaveValue(
    "1800000000000",
  );
  expect(screen.queryByRole("alert")).toBeNull();
});

test("explains what went wrong and offers GitHub instead", () => {
  render(
    <ComboFeedbackPage
      {...props({
        status: "error",
        error: "send-failed",
        values: {
          name: "Sam",
          contact: "",
          message: "Keep my words",
          first: "",
          second: "",
        },
        fallbackUrl: "https://github.com/TripSit/drugs/issues/new?title=x",
      })}
    />,
  );
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent(
    "Something went wrong sending your feedback.",
  );
  expect(
    within(alert).getByRole("link", { name: "post it on GitHub yourself" }),
  ).toHaveAttribute(
    "href",
    "https://github.com/TripSit/drugs/issues/new?title=x",
  );
  expect(screen.getByLabelText("Your feedback")).toHaveValue("Keep my words");
  expect(screen.getByLabelText("Your name (optional)")).toHaveValue("Sam");
});

test("a problem the person can fix has no GitHub link", () => {
  render(
    <ComboFeedbackPage
      {...props({ status: "error", error: "same-substance" })}
    />,
  );
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("Pick two different substances");
  expect(within(alert).queryByRole("link")).toBeNull();
});

test("thanks the sender and links the new issue", () => {
  const { container } = render(
    <ComboFeedbackPage {...props({ status: "sent", issueNumber: 42 })} />,
  );
  expect(
    screen.getByText("Thank you, your feedback has been sent."),
  ).toBeVisible();
  expect(
    screen.getByRole("link", {
      name: "issue #42 in TripSit's drug database",
    }),
  ).toHaveAttribute("href", "https://github.com/TripSit/drugs/issues/42");
  expect(container.querySelector("form")).toBeNull();
});

test("thanks the sender without a link when there's no issue number", () => {
  render(<ComboFeedbackPage {...props({ status: "sent" })} />);
  expect(screen.getByText(/drug team will review it/)).toBeVisible();
  expect(screen.queryByRole("link", { name: /^issue #/ })).toBeNull();
});
