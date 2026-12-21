import type { GetServerSideProps } from "next";
import AppealReview from "@/components/staff/AppealReview";
import TeamPortal from "@/components/team/TeamPortal";
import type { TeamGate } from "@/server/team";

const page = "/team/appeals";

export const getServerSideProps: GetServerSideProps<TeamGate> = async (
  context,
) => {
  // Loaded here so the server-only module never reaches the page bundle.
  const { teamGate, teamSignIn } = await import("@/server/team");
  const gate = await teamGate(context);
  if (gate.access === "login") return teamSignIn(page);
  if (gate.access === "authorized" && !gate.isModerator) {
    context.res.statusCode = 403;
  }
  return { props: gate };
};

// The moderator section. TripBot checks the Moderator role again on every
// appeals request, so this page only decides what to show.
export default function TeamAppealsPage({
  access,
  name,
  isModerator,
}: Readonly<TeamGate>) {
  return (
    <TeamPortal
      access={access}
      name={name}
      isModerator={isModerator}
      title="Ban appeal review"
      page={page}
      wide
    >
      {isModerator ? (
        <AppealReview />
      ) : (
        <p
          role="alert"
          className="rounded-2xl border border-line bg-surface p-6"
        >
          Appeal review is for moderators. Your linked Discord account does not
          have the Moderator role.
        </p>
      )}
    </TeamPortal>
  );
}
