import { readFile } from "node:fs/promises";
import path from "node:path";
import type { GetServerSidePropsContext } from "next";
import { renderMarkdown } from "@/utils/markdown";
import { StaffError, staffToken, teamSession } from "./staff";

export type TeamAccess =
  "authorized" | "login" | "denied" | "unavailable" | "expired";

type GateContext = Pick<GetServerSidePropsContext, "req" | "res" | "query">;

// isModerator is set only for an authorized member.
export type TeamGate = {
  access: TeamAccess;
  name: string;
  isModerator?: boolean;
};

// Set by /api/staff/auth/callback when sign-in does not finish.
const signinResults = new Set<string>(["denied", "expired", "unavailable"]);

function accessFor(status: number): TeamAccess {
  if (status === 401) return "login";
  if (status === 403) return "denied";
  return "unavailable";
}

// Every team page load asks TripBot for the member's current Discord roles, so
// someone who loses the team role loses the portal on their next click.
export async function teamGate({
  req,
  res,
  query,
}: GateContext): Promise<TeamGate> {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  const signin = String(query.signin);
  if (signinResults.has(signin)) {
    return { access: signin as TeamAccess, name: "" };
  }
  try {
    const team = await teamSession(staffToken(req));
    if (team?.isTeamMember !== true) return { access: "denied", name: "" };
    const name =
      typeof team.displayName === "string" ? team.displayName : "Team member";
    // Opens the moderator section; TripBot checks the role again on every appeals request.
    return {
      access: "authorized",
      name,
      isModerator: team.isModerator === true,
    };
  } catch (error) {
    const status = error instanceof StaffError ? error.status : 503;
    res.statusCode = status === 401 ? 200 : status;
    return { access: accessFor(status), name: "" };
  }
}

// Someone without a session goes straight to Discord sign-in and comes back to
// the page they asked for. A failed sign-in returns with ?signin=, which the
// gate reports instead of redirecting again, so this cannot loop.
export function teamSignIn(page: string) {
  const query = new URLSearchParams({ to: "team", page });
  return {
    redirect: {
      destination: `/api/staff/auth/login?${query}`,
      permanent: false,
    },
  } as const;
}

// getServerSideProps for a page in the moderator section.
export async function moderatorPageProps(context: GateContext, page: string) {
  const gate = await teamGate(context);
  if (gate.access === "login") return teamSignIn(page);
  if (gate.access === "authorized" && !gate.isModerator) {
    context.res.statusCode = 403;
  }
  return { props: gate };
}

export type TeamDocumentFile = "agreement.md" | "terms.md";

// The team documents live in src/content/team and are read per request, only
// after the gate passes, so their text never reaches a static page or bundle.
// next.config.js traces the folder into the standalone server build.
async function teamDocument(file: TeamDocumentFile): Promise<string> {
  const source = await readFile(
    path.join(process.cwd(), "src", "content", "team", file),
    "utf8",
  );
  return renderMarkdown(source);
}

export type TeamDocumentProps = TeamGate & { html: string };

// getServerSideProps for a page that shows one team document.
export async function teamDocumentProps(
  context: GateContext,
  file: TeamDocumentFile,
  page: string,
) {
  const gate = await teamGate(context);
  if (gate.access === "login") return teamSignIn(page);
  const html = gate.access === "authorized" ? await teamDocument(file) : "";
  return { props: { ...gate, html } satisfies TeamDocumentProps };
}
