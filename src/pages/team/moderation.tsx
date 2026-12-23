import type { GetServerSideProps } from "next";
import ModerationLog from "@/components/staff/ModerationLog";
import ModeratorPage from "@/components/team/ModeratorPage";
import type { TeamGate } from "@/server/team";

const page = "/team/moderation";

export const getServerSideProps: GetServerSideProps<TeamGate> = async (
  context,
) => {
  // Loaded here so the server-only module never reaches the page bundle.
  const { moderatorPageProps } = await import("@/server/team");
  return moderatorPageProps(context, page);
};

export default function TeamModerationPage(props: Readonly<TeamGate>) {
  return (
    <ModeratorPage {...props} title="Moderation log" page={page}>
      <ModerationLog />
    </ModeratorPage>
  );
}
