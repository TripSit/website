import { render, screen } from "@testing-library/react";
import Home, { getStaticProps } from "@/pages";
import { getDiscordStats } from "@/utils/discordStats";
import drugs from "tripsit_drug_db/drugs.json";
import { useCountUp } from "react-countup";

jest.mock("@/utils/discordStats");
jest.mock("next/dynamic", () => () => () => null);
jest.mock("react-countup", () => ({
  useCountUp: jest.fn(() => ({ start: jest.fn() })),
}));

const discord = { memberCount: 4000, presenceCount: 1234 };

test.each([
  { stats: discord, seconds: 300 },
  { stats: null, seconds: 30 },
])(
  "uses a $seconds second revalidation interval",
  async ({ stats, seconds }) => {
    jest.mocked(getDiscordStats).mockResolvedValue(stats);
    await expect(getStaticProps()).resolves.toEqual({
      props: { discord: stats, drugCount: Object.keys(drugs).length },
      revalidate: seconds,
    });
  },
);

test("links to trip sitting and shows online counts when available", () => {
  const { rerender } = render(<Home discord={discord} drugCount={555} />);
  expect(
    screen.getByRole("link", { name: /i want to talk to a trip sitter/i }),
  ).toHaveAttribute("href", "/webchat");
  expect(screen.getByText("1,234")).toBeVisible();
  expect(screen.getByRole("heading", { name: "About Us" })).toBeVisible();
  expect(
    screen.getByRole("heading", { level: 3, name: "Reflect App" }).closest("a"),
  ).toHaveAttribute("href", "/reflect");
  rerender(<Home discord={null} drugCount={555} />);
  expect(screen.queryByText(/people are here right now/i)).toBeNull();
});

test("counts the drug database instead of showing fixed numbers", async () => {
  jest.mocked(getDiscordStats).mockResolvedValue(discord);
  const { props } = await getStaticProps();
  expect(props.drugCount).toBeGreaterThan(500);

  render(<Home discord={discord} drugCount={props.drugCount} />);
  expect(screen.getByText("Drugs in our Database")).toBeVisible();
  expect(useCountUp).toHaveBeenCalledWith(
    expect.objectContaining({ end: props.drugCount }),
  );
  // Reddit doesn't answer without OAuth, so the old hard-coded count is gone.
  expect(screen.queryByText("Subreddit Subscribers")).toBeNull();
});

test("sends every combo link to /combo, not the old combo.tripsit.me page", () => {
  const { container } = render(<Home discord={discord} drugCount={555} />);
  const hrefs = [...container.querySelectorAll("a")].map((a) =>
    a.getAttribute("href"),
  );
  expect(hrefs.filter((href) => href?.includes("combo.tripsit.me"))).toEqual(
    [],
  );
  for (const name of [
    /compare drug combos/i,
    /check drug combinations/i,
    /drug combination chart/i,
  ]) {
    expect(screen.getByRole("link", { name })).toHaveAttribute(
      "href",
      "/combo",
    );
  }
  // The footer's "Combo App" link and the Resources card both point there too.
  expect(
    screen
      .getAllByRole("link", { name: /combo app/i })
      .map((link) => link.getAttribute("href")),
  ).toEqual(["/combo", "/combo"]);
});

test("links nowhere that is gone or private (#296)", () => {
  const { container } = render(<Home discord={discord} drugCount={555} />);
  const hrefs = [...container.querySelectorAll("a")].map(
    (a) => a.getAttribute("href") ?? "",
  );
  // Checked 2026-11-08 and 2026-11-16: these return 404 or are private repositories.
  const dead = [
    "tripbot.info",
    "element.tripsit.me",
    "github.com/TripSit/tripbot-website",
    "github.com/TripSit/webchat",
    "github.com/TripSit/tripsit-mobile",
  ];
  expect(
    hrefs.filter((href) => dead.some((url) => href.includes(url))),
  ).toEqual([]);
  // These sit inside FAQ sections, which are collapsed until opened, so they are queried
  // from the markup rather than the accessibility tree.
  const linkNamed = (text: string | RegExp) =>
    [...container.querySelectorAll("a")].find((a) =>
      typeof text === "string"
        ? a.textContent?.trim() === text
        : text.test(a.textContent ?? ""),
    );
  expect(linkNamed(/TripSit Discord Bot/i)).toHaveAttribute(
    "href",
    "https://github.com/TripSit/TripBot",
  );
  expect(linkNamed("Webchat")).toHaveAttribute(
    "href",
    "https://github.com/TripSit/website/blob/main/src/components/Webchat.tsx",
  );
  const phoneApp = [
    ...container.querySelectorAll("h3, h4, h5, strong, b"),
  ].find((el) => el.textContent?.trim() === "Phone App");
  expect(phoneApp?.nextElementSibling?.querySelector("a")).toHaveAttribute(
    "href",
    "/reflect",
  );
});

test("footer links go straight to the site's pages, with no staff-only portal (#296)", () => {
  const { container } = render(<Home discord={discord} drugCount={555} />);
  const footer = container.querySelector("footer");
  if (!footer) {
    throw new Error("The homepage has no footer");
  }
  const hrefs = [...footer.querySelectorAll("a")].map(
    (a) => a.getAttribute("href") ?? "",
  );
  // drugs.tripsit.me and chat.tripsit.me only redirect to these pages, and home.tripsit.me
  // is the team's Google sign-in.
  expect(
    hrefs.filter((href) =>
      ["drugs.tripsit.me", "chat.tripsit.me", "home.tripsit.me"].some((host) =>
        href.includes(host),
      ),
    ),
  ).toEqual([]);
  const link = (name: string) =>
    [...footer.querySelectorAll("a")].find((a) => a.textContent === name);
  expect(link("Factsheets")).toHaveAttribute("href", "/factsheets");
  expect(link("Live Chat")).toHaveAttribute("href", "/webchat");
  expect(link("Team Portal")).toBeUndefined();
});

test("draws its icons as inline SVG, with no icon font left (#285)", () => {
  const { container } = render(<Home discord={discord} drugCount={555} />);
  expect(
    container.querySelector('[class*="ri-"], i.bi, i.bx, [class*="bx-"]'),
  ).toBeNull();
  expect(
    container.querySelectorAll('svg[data-icon="bx-check-double"]').length,
  ).toBeGreaterThan(3);
});

test("offers Discord and email as the contact methods the FAQ points to, with no form", () => {
  const { container } = render(<Home discord={discord} drugCount={555} />);
  expect(screen.getByRole("heading", { name: "Contact us" })).toBeVisible();
  expect(
    screen
      .getByRole("heading", { level: 3, name: "Join our Discord" })
      .closest("a"),
  ).toHaveAttribute("href", "https://discord.gg/tripsit");
  expect(
    screen
      .getByRole("heading", { level: 3, name: "Email contact@tripsit.me" })
      .closest("a"),
  ).toHaveAttribute("href", "mailto:contact@tripsit.me");
  expect(screen.getByRole("link", { name: "ban appeal form" })).toHaveAttribute(
    "href",
    "/appeal",
  );
  expect(container.querySelector("#contact form")).toBeNull();
});

test("shows the testimonials and scroll-in sections without AOS or Swiper (#285)", () => {
  const { container } = render(<Home discord={discord} drugCount={555} />);
  const quotes = screen.getByRole("list", { name: "Testimonials" });
  expect(quotes.querySelectorAll("li").length).toBeGreaterThan(1);
  expect(container.querySelector("[data-aos], .swiper")).toBeNull();
  // Every section fades up; the combo chart and its text come in from either side.
  const reveals = [...container.querySelectorAll("[data-reveal]")].map(
    (element) => element.getAttribute("data-reveal"),
  );
  expect(reveals.filter((way) => way === "up").length).toBeGreaterThan(5);
  expect(reveals.filter((way) => way !== "up")).toEqual(["right", "left"]);
});
