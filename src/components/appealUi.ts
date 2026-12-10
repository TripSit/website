// The ban appeal page's building blocks (#285).
//
// The page was built from Bootstrap's components in the Bootswatch Cyborg theme. Bootstrap is
// no longer loaded, so these are the same boxes, colours and spacing written as Tailwind
// classes, with Cyborg's values. Where a block comes in more than one colour or size it is a
// function, so an element never carries two classes that set the same property.
//
// The text and card colours are the --base-* variables in src/styles/tailwind.css, so they
// follow the light and dark themes (#76): Cyborg's in the dark theme, darker ones that read on
// white in the light theme. The solid colours (alerts, buttons, badges) carry white text and
// read in both, so they stay.

const BORDER_RADIUS = "rounded-[0.375rem]";
const MUTED = "text-[color:var(--base-muted)]";

export const text = {
  muted: MUTED,
  danger: "text-[color:var(--base-danger)]",
  warning: "text-[color:var(--base-warning)]",
  success: "text-[color:var(--base-success)]",
  primary: "text-[color:var(--base-link)]",
};

// What .container rendered as: Tailwind's container widths (its rules came after Bootstrap's,
// so they won from 640px up) with Bootstrap's gutter, and Bootstrap's 540px below that.
export const container =
  "container mx-auto px-3 max-sm:min-[576px]:max-w-[540px]";

// Bootstrap's .row and its columns: a 1.5rem gutter, half of it on each side of a column.
export const row = "-mx-3 flex flex-wrap";
const COLUMN = "w-full max-w-full shrink-0 px-3";
export const column = {
  full: COLUMN,
  // col-lg-8
  main: `${COLUMN} min-[992px]:w-2/3`,
  // col-xl-7 col-lg-9
  intro: `${COLUMN} min-[992px]:w-3/4 min-[1200px]:w-7/12`,
  // col-md-6
  half: `${COLUMN} md:w-1/2`,
  // col-md-4, col-md-8
  third: `${COLUMN} md:w-1/3`,
  twoThirds: `${COLUMN} md:w-2/3`,
};

// .display-6 and .lead
export const display =
  "text-[calc(1.375rem+1.5vw)] font-light leading-[1.2] min-[1200px]:text-[2.5rem]";
export const lead = "text-[1.25rem] font-light";

type Tone = "danger" | "info" | "success" | "warning";
// Exported so the tests can tell which colour an alert came out in.
export const alertColour: Record<Tone, string> = {
  danger: "bg-[#c00]",
  info: "bg-[#93c]",
  success: "bg-[#77b300]",
  warning: "bg-[#f80]",
};

const CARD_BORDER = "border-[rgba(0,0,0,0.175)]";

// .card: border is "warning" or "danger" for a coloured outline; background "light" for
// Cyborg's darker card (in the light theme, a grey one).
export function card({
  border,
  light = false,
}: { border?: "warning" | "danger"; light?: boolean } = {}) {
  let borderColour = CARD_BORDER;
  if (border === "warning") borderColour = "border-[#f80]";
  if (border === "danger") borderColour = "border-[#c00]";
  return `relative flex min-w-0 flex-col wrap-break-word ${BORDER_RADIUS} border border-solid ${borderColour} ${light ? "bg-[color:var(--base-card-alt)]" : "bg-[color:var(--base-card)]"} text-[color:var(--base-text)]`;
}

export const cardBody = "flex-[1_1_auto] p-4";

// .card-title takes the card's text colour, not the white of a heading.
export const cardTitle = "mb-2 text-inherit";

// .card-header, optionally tinted with a tone at 10% (bg-warning bg-opacity-10).
export function cardHeader(tone?: "warning" | "danger") {
  let colours = `${CARD_BORDER} bg-[rgba(173,175,174,0.03)]`;
  if (tone === "warning") colours = `${CARD_BORDER} bg-[rgba(255,136,0,0.1)]`;
  if (tone === "danger") colours = "border-[#c00] bg-[rgba(204,0,0,0.1)]";
  return `mb-0 border-b border-solid ${colours} px-4 py-2 first:rounded-t-[calc(0.375rem-1px)]`;
}

// .alert in Cyborg: white text on a solid colour, no border. spacing replaces the default
// bottom margin.
export function alert(tone: Tone, spacing = "mb-4") {
  return `relative ${spacing} ${BORDER_RADIUS} p-4 text-white [&_a]:text-white [&_a]:underline ${alertColour[tone]}`;
}

// The close button of a dismissible alert (.alert-dismissible .btn-close).
export const alertClose =
  "absolute right-0 top-0 z-[2] box-content h-[1em] w-[1em] cursor-pointer rounded-[0.375rem] border-0 bg-transparent px-4 py-5 text-white opacity-60 hover:opacity-100 focus:opacity-100 focus:shadow-[0_0_0_0.25rem_rgba(42,159,214,0.25)] focus:outline-0";

type ButtonVariant =
  | "primary"
  | "success"
  | "outline-primary"
  | "outline-secondary"
  | "outline-info"
  | "outline-light";
const BUTTON_COLOURS: Record<ButtonVariant, string> = {
  primary:
    "border-[#2a9fd6] bg-[#2a9fd6] text-white hover:border-[#227fab] hover:bg-[#2487b6] hover:text-white focus-visible:border-[#227fab] focus-visible:bg-[#2487b6] focus-visible:shadow-[0_0_0_0.25rem_rgba(74,173,220,0.5)]",
  success:
    "border-[#77b300] bg-[#77b300] text-white hover:border-[#5f8f00] hover:bg-[#659800] hover:text-white focus-visible:border-[#5f8f00] focus-visible:bg-[#659800] focus-visible:shadow-[0_0_0_0.25rem_rgba(139,190,38,0.5)]",
  "outline-primary":
    "border-[#2a9fd6] bg-transparent text-[#2a9fd6] hover:bg-[#2a9fd6] hover:text-white focus-visible:bg-[#2a9fd6] focus-visible:text-white focus-visible:shadow-[0_0_0_0.25rem_rgba(42,159,214,0.5)]",
  "outline-secondary":
    "border-[#555] bg-transparent text-[#555] hover:bg-[#555] hover:text-white focus-visible:bg-[#555] focus-visible:text-white focus-visible:shadow-[0_0_0_0.25rem_rgba(85,85,85,0.5)]",
  "outline-info":
    "border-[#93c] bg-transparent text-[#93c] hover:bg-[#93c] hover:text-white focus-visible:bg-[#93c] focus-visible:text-white focus-visible:shadow-[0_0_0_0.25rem_rgba(153,51,204,0.5)]",
  "outline-light":
    "border-[#222] bg-transparent text-[#222] hover:bg-[#222] hover:text-white focus-visible:bg-[#222] focus-visible:text-white focus-visible:shadow-[0_0_0_0.25rem_rgba(34,34,34,0.5)]",
};

// .btn sizes: the default, .btn-sm, and .btn-lg with px-4 as the appeal form's submit button
// has it.
export const buttonSize = {
  normal: "rounded-[0.375rem] px-4 py-1.5 text-[1rem]",
  small: "rounded-[0.25rem] px-2 py-1 text-[0.875rem]",
  largeWide: "rounded-[0.5rem] px-6 py-2 text-[1.25rem]",
};

export function button(variant: ButtonVariant, size = buttonSize.normal) {
  return `inline-block cursor-pointer select-none border border-solid ${size} text-center align-middle font-normal leading-normal no-underline transition-[color,background-color,border-color,box-shadow] duration-150 ease-in-out focus-visible:outline-0 disabled:pointer-events-none disabled:opacity-65 motion-reduce:transition-none ${BUTTON_COLOURS[variant]}`;
}

// .badge with .fs-6. "Under Review" was bg-warning text-dark, and Cyborg's dark is light grey.
const BADGE_COLOURS = {
  success: "bg-[#77b300] text-white",
  danger: "bg-[#c00] text-white",
  warning: "bg-[#f80] text-[#adafae]",
  secondary: "bg-[#555] text-white",
};
export function badge(tone: keyof typeof BADGE_COLOURS) {
  return `inline-block whitespace-nowrap ${BORDER_RADIUS} px-[0.65em] py-[0.35em] text-center align-baseline text-[1rem] font-bold leading-none ${BADGE_COLOURS[tone]}`;
}

// .spinner-border: large (2rem, or sized by the caller) or small (.spinner-border-sm).
export function spinner(size: "large" | "small") {
  const box =
    size === "small" ? "h-4 w-4 border-[0.2em]" : "h-8 w-8 border-[0.25em]";
  return `inline-block ${box} animate-spinner rounded-full border-solid border-current border-r-transparent align-[-0.125em] motion-reduce:animate-spinner-slow`;
}

// .form-control, .form-label and .form-text
export const formControl =
  "block min-h-[calc(1.5em+0.75rem+2px)] w-full appearance-none rounded-[0.375rem] border-0 border-solid border-white bg-white bg-clip-padding px-4 py-1.5 text-[1rem] font-normal leading-normal text-[#212529] transition-[border-color,box-shadow] duration-150 ease-in-out placeholder:text-[rgba(173,175,174,0.75)] placeholder:opacity-100 focus:border-[#95cfeb] focus:shadow-[0_0_0_0.25rem_rgba(42,159,214,0.25)] focus:outline-0 disabled:bg-[#adafae] motion-reduce:transition-none";
export const formLabel = "mb-2";
export function formText(colour = MUTED) {
  return `mt-1 text-[0.875em] ${colour}`;
}

// A submitted answer: a white box with Bootstrap's border (bg-white p-2 rounded border).
export const answerBox = `mt-1 ${BORDER_RADIUS} border border-solid border-[#dee2e6] bg-white p-2`;
