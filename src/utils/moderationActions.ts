// TripBot's user_action_type values, with the names moderators see.
export const actionLabels = {
  NOTE: "Note",
  WARNING: "Warning",
  TIMEOUT: "Timeout",
  KICK: "Kick",
  FULL_BAN: "Ban",
  UNDERBAN: "Underage ban",
  BAN_EVASION: "Ban evasion",
  TICKET_BAN: "Ticket ban",
  DISCORD_BOT_BAN: "Bot ban",
  HELPER_BAN: "Helper ban",
  CONTRIBUTOR_BAN: "Contributor ban",
  REPORT: "Report",
  ACKN_REPORT: "Report acknowledged",
  APPEAL_ACCEPT: "Appeal accepted",
  APPEAL_REJECT: "Appeal denied",
} as const;

export type ActionType = keyof typeof actionLabels;
