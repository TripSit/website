import Image from "next/image";
import Link from "next/link";
import logo from "../../public/assets/img/logo.png";
import logoLight from "../../public/assets/img/logo-light.png";
import {
  BxLogoDiscord,
  BxLogoFacebook,
  BxLogoGithub,
  BxLogoLinkedin,
  BxLogoReddit,
  BxLogoTwitter,
  BxSolidHeart,
} from "./icons";

const columns = [
  {
    title: "Useful Links",
    links: [
      { label: "Home", href: "/" },
      { label: "About us", href: "/#about" },
      { label: "Rules", href: "/rules" },
      { label: "Terms of service", href: "/terms" },
      { label: "Contact us", href: "/#contact" },
      {
        label: "TripBot privacy policy",
        href: "/tripbot/privacy",
      },
    ],
  },
  {
    title: "Our Services",
    links: [
      { label: "Combo App", href: "/combo" },
      { label: "Factsheets", href: "/factsheets" },
      { label: "Live Chat", href: "/webchat" },
      { label: "Reflect App", href: "/reflect" },
      { label: "TripBot", href: "/tripbot" },
      { label: "Learning Portal", href: "https://learn.tripsit.me/" },
    ],
  },
  {
    title: "Community",
    links: [
      {
        label: "Discord",
        href: "https://discord.gg/tripsit",
        icon: BxLogoDiscord,
      },
      {
        label: "GitHub",
        href: "https://github.com/TripSit",
        icon: BxLogoGithub,
      },
      {
        label: "Twitter",
        href: "https://twitter.com/teamtripsit",
        icon: BxLogoTwitter,
      },
      {
        label: "Facebook",
        href: "https://www.facebook.com/TripSitme",
        icon: BxLogoFacebook,
      },
      {
        label: "Reddit",
        href: "https://reddit.com/r/TripSit",
        icon: BxLogoReddit,
      },
      {
        label: "LinkedIn",
        href: "https://www.linkedin.com/company/tripsit",
        icon: BxLogoLinkedin,
      },
    ],
  },
];

const footerLinkClass =
  "text-sm text-mute transition hover:text-cyan focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

const credits = [
  { name: "Moonbear", href: "https://github.com/LunaUrsa" },
  { name: "Sympact06", href: "https://github.com/Sympact06" },
  { name: "Team TripSit" },
];

export default function Footer() {
  return (
    <footer className="border-t border-line/60 bg-night px-12 text-ink">
      <div className="mx-auto grid max-w-6xl gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Link href="/" className="inline-block">
            {/* 40px tall is about 113px wide; see the header's logo. */}
            <Image
              src={logo}
              alt="TripSit"
              className="h-10 w-auto light:hidden"
              sizes="113px"
            />
            <Image
              src={logoLight}
              alt="TripSit"
              className="hidden h-10 w-auto light:inline"
              sizes="113px"
            />
          </Link>
          <p className="mt-6 max-w-xs text-sm leading-relaxed text-mute">
            Harm Reduction Through Education. A volunteer-run community since
            2011.
          </p>
        </div>

        {columns.map((column) => (
          <div key={column.title}>
            <p className="mb-6 text-xs font-semibold uppercase tracking-widest text-mute">
              {column.title}
            </p>
            <ul className="list-none space-y-2.5 pl-0">
              {column.links.map((link) => {
                const Comp = link.href.startsWith("/") ? Link : "a";
                return (
                  <li key={link.label}>
                    <Comp href={link.href} className={footerLinkClass}>
                      {"icon" in link && (
                        <link.icon className="mr-2 align-middle text-base text-violet" />
                      )}
                      {link.label}
                    </Comp>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-line/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-1.5 py-6 text-center text-xs text-mute sm:flex-row sm:justify-between sm:text-left">
          <p>&copy; {new Date().getFullYear()} TripSit. All Rights Reserved.</p>
          <p>
            Made with <BxSolidHeart className="align-middle text-violet" />
            <span className="sr-only">love</span> by{" "}
            {credits.map((c, i) => (
              <span key={c.name}>
                {i > 0 && (i === credits.length - 1 ? " and " : ", ")}
                {c.href ? (
                  <a
                    href={c.href}
                    className="text-ink underline underline-offset-2 transition hover:text-cyan"
                  >
                    {c.name}
                  </a>
                ) : (
                  c.name
                )}
              </span>
            ))}
          </p>
        </div>
      </div>
    </footer>
  );
}
