import { fireEvent, render, screen } from "@testing-library/react";
import TeamPortal from "../team/TeamPortal";
import AppealReviewPage from "../../pages/dashboard/appeals";

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test.each(["team portal", "appeal review"])(
  "%s uses the shared header and theme switch",
  (page) => {
    document.documentElement.dataset.theme = "dark";
    render(
      page === "team portal" ? (
        <TeamPortal access="login" name="" title="Team" page="/team">
          {null}
        </TeamPortal>
      ) : (
        <AppealReviewPage access="login" name="" />
      ),
    );
    expect(document.querySelector("[data-site-header]")).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Main" }),
    ).toBeInTheDocument();
    // Staff sign in through /api/staff/auth, so the public account button stays out.
    expect(
      screen.queryByRole("button", { name: "Login" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Use the light theme" }),
    );
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
  },
);
