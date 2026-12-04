import { fireEvent, render, screen, within } from "@testing-library/react";
import Testimonials from "../Testimonials";

const quotes = [
  { name: "First", text: "One." },
  { name: "Second", text: "Two." },
  { name: "Third", text: "Three." },
];

// jsdom has no layout: give the row the sizes a browser would, and record scrollBy.
function layOut(
  row: HTMLElement,
  { width, total, left }: { width: number; total: number; left: number },
) {
  Object.defineProperty(row, "clientWidth", {
    configurable: true,
    value: width,
  });
  Object.defineProperty(row, "scrollWidth", {
    configurable: true,
    value: total,
  });
  row.scrollLeft = left;
  const scrollBy = jest.fn();
  row.scrollBy = scrollBy as typeof row.scrollBy;
  return scrollBy;
}

test("lists every quote with its author in a row people can scroll and focus (#285)", () => {
  render(<Testimonials quotes={quotes} />);
  const row = screen.getByRole("list", { name: "Testimonials" });
  expect(row).toHaveAttribute("tabindex", "0");
  const items = within(row).getAllByRole("listitem");
  expect(items).toHaveLength(3);
  expect(within(items[1]).getByText("Two.")).toBeVisible();
  expect(within(items[1]).getByText("Second")).toBeVisible();
});

test("pages a view at a time and marks the buttons at each end", () => {
  render(<Testimonials quotes={quotes} />);
  const row = screen.getByRole("list", { name: "Testimonials" });
  const previous = screen.getByRole("button", {
    name: "Previous testimonials",
  });
  const next = screen.getByRole("button", { name: "Next testimonials" });

  // At the start: nothing before, more after.
  const scrollBy = layOut(row, { width: 600, total: 1848, left: 0 });
  fireEvent.scroll(row);
  expect(previous).toHaveAttribute("aria-disabled", "true");
  expect(next).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(next);
  expect(scrollBy).toHaveBeenLastCalledWith({ left: 600 });

  // In the middle, both ways are open.
  row.scrollLeft = 624;
  fireEvent.scroll(row);
  expect(previous).toHaveAttribute("aria-disabled", "false");
  expect(next).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(previous);
  expect(scrollBy).toHaveBeenLastCalledWith({ left: -600 });

  // At the end (allowing for a fractional scroll position).
  row.scrollLeft = 1247.5;
  fireEvent.scroll(row);
  expect(next).toHaveAttribute("aria-disabled", "true");
});

test("measures again when the window is resized", () => {
  render(<Testimonials quotes={quotes} />);
  const row = screen.getByRole("list", { name: "Testimonials" });
  // Everything fits: there's nowhere to go either way.
  layOut(row, { width: 1200, total: 1200, left: 0 });
  fireEvent(window, new Event("resize"));
  expect(
    screen.getByRole("button", { name: "Next testimonials" }),
  ).toHaveAttribute("aria-disabled", "true");
});
