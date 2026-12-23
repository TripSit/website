import type { GetServerSideProps } from "next";
import AppealReview from "@/components/staff/AppealReview";
import ModeratorPage from "@/components/team/ModeratorPage";
import type { TeamGate } from "@/server/team";

const page = "/team/appeals";

export const getServerSideProps: GetServerSideProps<TeamGate> = async (
  context,
) => {
  // Loaded here so the server-only module never reaches the page bundle.
  const { moderatorPageProps } = await import("@/server/team");
  return moderatorPageProps(context, page);
};

export default function TeamAppealsPage(props: Readonly<TeamGate>) {
  return (
    <ModeratorPage {...props} title="Ban appeal review" page={page}>
      <AppealReview />
    </ModeratorPage>
  );
}
