import type { GetServerSideProps } from "next";

// Appeal review moved into the team portal's moderator section.
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/team/appeals", permanent: false },
});
export default function DashboardAppeals() {
  return null;
}
