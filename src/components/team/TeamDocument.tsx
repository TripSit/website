import { proseClass } from "@/components/LegalPage";
import TeamPortal from "@/components/team/TeamPortal";
import type { TeamDocumentProps } from "@/server/team";

// A team document page. The html is rendered on the server from markdown in
// src/content/team, with raw HTML turned off, and only for a signed-in member.
export default function TeamDocument({
  access,
  name,
  isModerator,
  html,
  title,
  page,
}: Readonly<TeamDocumentProps & { title: string; page: string }>) {
  return (
    <TeamPortal
      access={access}
      name={name}
      isModerator={isModerator}
      title={title}
      page={page}
    >
      <div className={proseClass} dangerouslySetInnerHTML={{ __html: html }} />
    </TeamPortal>
  );
}
