import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Drug } from "tripsit_drug_db";
import type { GetStaticPropsContext } from "next";
import FactsheetsPage, { getStaticProps } from "@/pages/factsheets";
import { fetchDrugs } from "@/utils/drugs";

jest.mock("@/utils/drugs", () => ({ fetchDrugs: jest.fn() }));
jest.mock("../Header", () => () => null);
jest.mock("../Head", () => () => null);
jest.mock("../Factsheets", () => () => null);
jest.mock("next/link", () =>
  jest.requireActual("../../../test-utils/recordLinkPrefetch"),
);

test("includes canonical factsheet links in server-rendered HTML", async () => {
  jest.mocked(fetchDrugs).mockResolvedValue([
    {
      name: "α-pbp",
      pretty_name: "Alpha-PBP",
      aliases: ["duplicate"],
    } as Drug,
  ]);
  const result = await getStaticProps({} as GetStaticPropsContext);
  expect(result).toHaveProperty("revalidate", 3600);
  if (!("props" in result)) throw new Error("Expected directory props");
  const props = await result.props;
  expect(props.directory).toEqual([
    { name: "α-pbp", pretty_name: "Alpha-PBP" },
  ]);
  const html = renderToStaticMarkup(<FactsheetsPage {...props} />);
  expect(html).toContain('href="/factsheets/%CE%B1-pbp"');
  render(<FactsheetsPage {...props} />);
  const directory = screen.getByRole("navigation", {
    name: "Factsheet directory",
  });
  expect(
    within(directory).getByRole("link", { name: "Alpha-PBP" }),
  ).toHaveAttribute("href", "/factsheets/%CE%B1-pbp");
});

test("keeps the directory out of the one-screen-tall table section", () => {
  render(<FactsheetsPage directory={[{ name: "lsd", pretty_name: "LSD" }]} />);
  const directory = screen.getByRole("navigation", {
    name: "Factsheet directory",
  });
  // style.css makes #factsheets exactly 100vh tall with overflow: hidden, so anything
  // inside it below the table is cut off where no one can scroll to it.
  expect(directory.closest("#factsheets")).toBeNull();
  expect(directory.closest("main")).not.toBeNull();
});

test("does not prefetch every factsheet in the directory as it scrolls into view", () => {
  render(
    <FactsheetsPage
      directory={[
        { name: "lsd", pretty_name: "LSD" },
        { name: "dipt", pretty_name: "DiPT" },
      ]}
    />,
  );
  const directory = screen.getByRole("navigation", {
    name: "Factsheet directory",
  });
  const links = within(directory).getAllByRole("link");
  expect(links).toHaveLength(2);
  links.forEach((link) =>
    expect(link).toHaveAttribute("data-prefetch", "false"),
  );
});

test("does not publish an empty directory when the upstream database fails", async () => {
  jest.mocked(fetchDrugs).mockRejectedValue(new Error("HTTP 503"));
  await expect(getStaticProps({} as GetStaticPropsContext)).rejects.toThrow(
    "HTTP 503",
  );
});
