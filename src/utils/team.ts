export async function checkTeamAccess(token: string): Promise<boolean> {
  const response = await fetch("/api/v2/users/team", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Unable to check TeamTripSit membership.");
  const data = await response.json();
  if (typeof data.isTeamMember !== "boolean")
    throw new Error("Invalid TeamTripSit membership response.");
  return data.isTeamMember;
}
