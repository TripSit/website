import type { GetServerSideProps } from "next";
import TeamDocument from "@/components/team/TeamDocument";
import type { TeamDocumentProps } from "@/server/team";

const page = "/team/terms";

// The text lives in src/content/team/terms.md and is only sent to signed-in team members.
export const getServerSideProps: GetServerSideProps<TeamDocumentProps> = async (
  context,
) => {
  // Loaded here so the server-only module never reaches the page bundle.
  const { teamDocumentProps } = await import("@/server/team");
  return teamDocumentProps(context, "terms.md", page);
};

export default function TeamTermsPage(props: Readonly<TeamDocumentProps>) {
  return <TeamDocument {...props} title="Team terms of service" page={page} />;
}
