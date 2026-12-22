// The combo feedback form's limits, shared by the page (maxLength, messages) and the server
// (validation). Kept apart from comboFeedback.server.ts so the page's browser code doesn't
// pull in the combination database that the server module uses.
export const LIMITS = {
  name: 80,
  contact: 200,
  messageMin: 10,
  message: 4000,
  // The urlencoded form body, with room for the encoding of non-ASCII text.
  bodyBytes: 48 * 1024,
} as const;

// The Turnstile widget's action, checked again on the server so a token solved for another
// page (the webchat, say) can't be spent here.
export const HUMAN_CHECK_ACTION = "combo-feedback";
