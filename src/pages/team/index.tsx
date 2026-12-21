import type { GetServerSideProps } from "next";
import Link from "next/link";
import TeamPortal, {
  moderatorPages,
  teamPages,
} from "@/components/team/TeamPortal";
import type { TeamGate } from "@/server/team";

const page = "/team";

export const getServerSideProps: GetServerSideProps<TeamGate> = async (
  context,
) => {
  // Loaded here so the server-only module never reaches the page bundle.
  const { teamGate, teamSignIn } = await import("@/server/team");
  const gate = await teamGate(context);
  if (gate.access === "login") return teamSignIn(page);
  return { props: gate };
};

function PortalCards({ pages }: Readonly<{ pages: typeof teamPages }>) {
  return (
    <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-3">
      {pages.map((link) => (
        <li key={link.href}>
          <Link
            href={link.href}
            className="block h-full rounded-2xl border border-line bg-surface p-5 text-ink transition hover:border-cyan hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          >
            <span className="block font-display text-lg font-semibold text-cyan">
              {link.label}
            </span>
            <span className="mt-2 block text-sm text-mute">{link.blurb}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function TeamHome({
  access,
  name,
  isModerator,
}: Readonly<TeamGate>) {
  return (
    <TeamPortal
      access={access}
      name={name}
      isModerator={isModerator}
      title="Welcome, team"
      page={page}
    >
      <PortalCards pages={teamPages} />
      {isModerator && (
        <div className="mt-10">
          <h2 className="mt-0 mb-4 font-display text-xl">Moderators</h2>
          <PortalCards pages={moderatorPages} />
        </div>
      )}
    </TeamPortal>
  );
}
