import type { GetServerSideProps } from "next";
import TeamDocument from "@/components/team/TeamDocument";
import type { TeamDocumentProps } from "@/server/team";

const page = "/team/agreement";

// The text lives in src/content/team/agreement.md and is only sent to signed-in team members.
export const getServerSideProps: GetServerSideProps<TeamDocumentProps> = async (
  context,
) => {
  // Loaded here so the server-only module never reaches the page bundle.
  const { teamDocumentProps } = await import("@/server/team");
  return teamDocumentProps(context, "agreement.md", page);
};

export default function TeamAgreementPage(props: Readonly<TeamDocumentProps>) {
  return <TeamDocument {...props} title="Team agreement" page={page} />;
}
