import { fireEvent, render, screen } from "@testing-library/react";
import ComboFrame from "../ComboFrame";
import { THEME_KEY } from "../../../utils/theme";

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test("the combo navigation switches and remembers the site theme", () => {
  document.documentElement.dataset.theme = "dark";
  render(<ComboFrame>Combo content</ComboFrame>);
  fireEvent.click(screen.getByRole("button", { name: "Use the light theme" }));
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  expect(localStorage.getItem(THEME_KEY)).toBe("light");
  fireEvent.click(screen.getByRole("button", { name: "Use the dark theme" }));
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
});
