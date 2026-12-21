import type { GetServerSideProps } from "next";
import TeamPortal from "@/components/team/TeamPortal";
import styles from "@/components/staff/staff.module.css";
import type { TeamGate } from "@/server/team";

const page = "/team/pad";
const padOrigin = "https://pad.tripsit.me";
// Etherpad pad names can't hold / ? & or #; this keeps them to plain words.
const padName = /^[\w.-]{1,50}$/;

type Props = TeamGate & { pad: string };

export const getServerSideProps: GetServerSideProps<Props> = async (
  context,
) => {
  // Loaded here so the server-only module never reaches the page bundle.
  const { teamGate, teamSignIn } = await import("@/server/team");
  const gate = await teamGate(context);
  if (gate.access === "login") return teamSignIn(page);
  const { name } = context.query;
  const pad = typeof name === "string" && padName.test(name) ? name : "";
  return { props: { ...gate, pad } };
};

// pad.tripsit.me is its own service. This page frames it for the team, but it
// does not control who can reach the pad directly.
export default function TeamPadPage({
  access,
  name,
  isModerator,
  pad,
}: Readonly<Props>) {
  const src = pad ? `${padOrigin}/p/${encodeURIComponent(pad)}` : padOrigin;
  return (
    <TeamPortal
      access={access}
      name={name}
      isModerator={isModerator}
      title={pad ? `Team pad: ${pad}` : "Team pad"}
      page={page}
      wide
    >
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <form method="get" action={page} className="flex items-end gap-2">
          <label className="flex flex-col gap-1 text-sm text-mute">
            <span>Open a pad by name</span>
            <input
              name="name"
              defaultValue={pad}
              required
              pattern="[\w.\-]{1,50}"
              maxLength={50}
              placeholder="meeting-notes"
              className="rounded-lg border border-line bg-surface px-3 py-2 text-ink"
            />
          </label>
          <button type="submit" className={styles.button}>
            Open
          </button>
        </form>
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-cyan underline underline-offset-2"
        >
          Open in a new tab
        </a>
      </div>
      <iframe
        src={src}
        title={pad ? `Team pad ${pad}` : "Team pad"}
        className="h-[75vh] w-full rounded-2xl border border-line bg-white"
        allow="clipboard-read; clipboard-write"
        // Etherpad needs scripts, its own cookies, forms and export downloads;
        // the sandbox still stops it from navigating this page.
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals"
      />
    </TeamPortal>
  );
}
