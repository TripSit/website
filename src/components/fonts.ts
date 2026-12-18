import {
  DM_Mono,
  Inter,
  Jost,
  Poppins,
  Quicksand,
  Space_Grotesk,
} from "next/font/google";

// tailwind.css maps font-body / font-display to these CSS variables, so any
// page using those utilities needs fontVariables on an ancestor element
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const grotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
});

export const fontVariables = `${inter.variable} ${grotesk.variable}`;

// The combo checker's text font. comboChecker.module.css reads it as var(--font-poppins).
// next/font serves it from this site, so visitors don't load it from Google.
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
});

// The combo checker's heading and label fonts, read as var(--font-jost) and var(--font-dm-mono).
// Both are under the SIL Open Font License. They replace Futura Std and Letter Gothic,
// whose licenses don't allow serving the font files from a website.
const jost = Jost({
  subsets: ["latin"],
  weight: ["700"],
  variable: "--font-jost",
});
const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-dm-mono",
});

export const comboFontVariables = `${poppins.variable} ${jost.variable} ${dmMono.variable}`;

// The donate buttons' font. donateButtons.module.css reads it as var(--font-quicksand). It
// used to come from Google Fonts, linked by the kofi-button package.
const quicksand = Quicksand({
  subsets: ["latin"],
  weight: ["700"],
  variable: "--font-quicksand",
});

export const quicksandVariable = quicksand.variable;
