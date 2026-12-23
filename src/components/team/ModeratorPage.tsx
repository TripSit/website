import type { ReactNode } from "react";
import TeamPortal from "@/components/team/TeamPortal";
import type { TeamGate } from "@/server/team";

// A page in the moderator section. TripBot checks the Moderator role again on
// every request the content makes, so this only decides what to show.
export default function ModeratorPage({
  access,
  name,
  isModerator,
  title,
  page,
  children,
}: Readonly<TeamGate & { title: string; page: string; children: ReactNode }>) {
  return (
    <TeamPortal
      access={access}
      name={name}
      isModerator={isModerator}
      title={title}
      page={page}
      wide
    >
      {isModerator ? (
        children
      ) : (
        <p
          role="alert"
          className="rounded-2xl border border-line bg-surface p-6"
        >
          This page is for moderators. Your linked Discord account does not have
          the Moderator role.
        </p>
      )}
    </TeamPortal>
  );
}
