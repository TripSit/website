import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import logo from "../../public/assets/img/logo.png";
import logoLight from "../../public/assets/img/logo-light.png";
import ProfileButton from "./ProfileButton";
import ThemeSwitch from "./ThemeSwitch";
import { solidButton } from "./buttonClasses";
import { envOrDefault } from "../utils/envOrDefault";
import { BiChevronDown, BiList, BiXLg } from "./icons";
import { fontVariables } from "./fonts";

const domain = envOrDefault(process.env.NEXT_PUBLIC_DNS_DOMAIN, "tripsit.me");

type NavLink = { label: string; href: string; note?: string };
type NavGroup = { label: string; links: NavLink[] };

const directLinks: NavLink[] = [
  { label: "Home", href: "/" },
  { label: "About", href: "/#about" },
  { label: "Reflect", href: "/reflect" },
];

const menus: { label: string; groups: NavGroup[] }[] = [
  {
    label: "Resources",
    groups: [
      {
        label: "Drug Info",
        links: [
          { label: "Wiki", href: `https://wiki.${domain}/wiki/Main_Page` },
          { label: "Factsheets", href: "/factsheets" },
          { label: "Comboapp", href: "/combo" },
          { label: "Printing Information", href: "/#faq" },
          {
            label: "Drug User's Handbook",
            href: "https://www.reddit.com/r/Drugs/comments/131q1yb/the_drug_users_bible_download_it_free_of_charge/",
          },
        ],
      },
      {
        label: "Calculators",
        links: [
          { label: "DXM Dosage", href: "/dxm" },
          { label: "Volumetric", href: "/volume" },
          { label: "Benzo Conversion", href: "/benzos" },
          { label: "Discord Levels", href: "/levels" },
        ],
      },
      {
        label: "Test Kits",
        links: [
          {
            label: "DanceSafe (Worldwide)",
            href: "https://dancesafe.org/product-category/testing-strips/",
          },
          {
            label: "ProTest (Europe)",
            href: "https://protestkit.eu/shop/?coupon_code=tripsit",
            note: "10% off with 'TripSit'",
          },
          {
            label: "ReagentTests (UK)",
            href: "https://www.reagent-tests.uk/shop/",
            note: "10% off with 'tripsitwiki'",
          },
          { label: "EZ Test (Australia)", href: "https://ez-test.com.au/" },
          { label: "Test Drogue (France)", href: "https://www.testdrogue.fr/" },
          {
            label: "Test Kit Instructions",
            href: "https://dancesafe.org/testing-kit-instructions/",
          },
          {
            label: "Fentanyl strip guide",
            href: "https://dancesafe.org/fentanyl",
          },
        ],
      },
      {
        label: "More",
        links: [
          { label: "Learning Platform", href: `https://learn.${domain}` },
          { label: "Reflect App", href: "/reflect" },
          { label: "TripBot", href: "/tripbot" },
          {
            label: "Service Status",
            href: `https://uptime.${domain}/status/default`,
          },
        ],
      },
    ],
  },
  {
    label: "Guides",
    groups: [
      {
        label: "Harm Reduction",
        links: [
          {
            label: "Psychedelic Myths",
            href: `https://wiki.${domain}/wiki/Common_Misconceptions_About_Psychedelics`,
          },
          { label: "Test Kits", href: `https://wiki.${domain}/wiki/Test_Kits` },
          { label: "Scales", href: `https://wiki.${domain}/wiki/Scales` },
          { label: "Storage", href: `https://wiki.${domain}/wiki/Storage` },
          {
            label: "Laboratory Analysis",
            href: `https://wiki.${domain}/wiki/Sources_for_Laboratory_Analysis`,
          },
        ],
      },
      {
        label: "TripSitting",
        links: [
          { label: "Intro to TripSitting", href: "https://learn.tripsit.me" },
          {
            label: "Hallucinogens",
            href: `https://wiki.${domain}/wiki/Hallucinogens`,
          },
          {
            label: "TripSit in real life",
            href: `https://wiki.${domain}/wiki/How_To_Tripsit_In_Real_Life`,
          },
          {
            label: "TripSit online",
            href: `https://wiki.${domain}/wiki/How_To_Tripsit_Online`,
          },
          {
            label: "Deal with a bad trip",
            href: `https://wiki.${domain}/wiki/How_To_Deal_With_A_Bad_Trip`,
          },
        ],
      },
      {
        label: "Recovery",
        links: [
          {
            label: "Stimulant Comedowns",
            href: `https://wiki.${domain}/wiki/Quick_Guide_to_Stimulant_Comedowns`,
          },
          { label: "HPPD", href: `https://wiki.${domain}/wiki/HPPD` },
          {
            label: "Guide to Withdrawals",
            href: `https://wiki.${domain}/wiki/Guide_to_Withdrawals`,
          },
          {
            label: "Addiction",
            href: `https://wiki.${domain}/wiki/Addiction`,
          },
          {
            label: "Professional Help Resources",
            href: `https://wiki.${domain}/wiki/Professional_Help_Resources`,
          },
        ],
      },
      {
        label: "Dosing",
        links: [
          {
            label: "Volumetric Dosing",
            href: `https://wiki.${domain}/wiki/Quick_Guide_to_Volumetric_Dosing`,
          },
          {
            label: "Rectal Administration (Plugging)",
            href: `https://wiki.${domain}/wiki/Quick_Guide_to_Plugging`,
          },
          {
            label: "Reducing Snorting Pain",
            href: `https://wiki.${domain}/wiki/Reducing_Pain_Caused_by_Insufflation`,
          },
          {
            label: "Cannabinoid Eliquid",
            href: `https://wiki.${domain}/wiki/Cannabinoid_Eliquid`,
          },
          {
            label: "Cold Water Extraction",
            href: `https://wiki.${domain}/wiki/Cold_Water_Extraction`,
          },
          {
            label: "Acid-to-base Reduction",
            href: `https://wiki.${domain}/wiki/Zim%27s_Clarified_ATB_Hybrid_Salt_Tek`,
          },
        ],
      },
    ],
  },
];

const trailingLinks: NavLink[] = [
  { label: "Volunteer", href: "/#cta" },
  { label: "FAQ", href: "/#faq" },
  { label: "Updates", href: `https://updates.${domain}` },
  { label: "Ban Appeal", href: "/appeal" },
];

const isInternal = (href: string) => href.startsWith("/");

function NavAnchor({
  link,
  className,
  onNavigate,
}: Readonly<{
  link: NavLink;
  className: string;
  onNavigate?: () => void;
}>) {
  const Comp = isInternal(link.href) ? Link : "a";
  return (
    <Comp href={link.href} className={className} onClick={onNavigate}>
      {link.label}
      {link.note && (
        <span className="mt-0.5 block text-xs text-mute">{link.note}</span>
      )}
    </Comp>
  );
}

// The desktop row has to fit nine links, two buttons, the theme switch and the profile button
// in 1280px (max-w-7xl), so the links are close together and the nav only shows from xl.
const topLinkClass =
  "whitespace-nowrap rounded-lg px-2 py-2 text-sm text-mute transition hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";
const panelLinkClass =
  "block rounded-md px-2 py-1.5 text-sm text-ink transition hover:text-cyan focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

// Use the same header on every page. Private chat uses the minimal variant to
// keep external navigation and account controls out of the intake flow. Staff pages
// hide the account button: they sign in through /api/staff/auth, not its Keycloak tokens.
function Header({
  minimal = false,
  hideAccount = false,
}: Readonly<{ minimal?: boolean; hideAccount?: boolean }>) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Whether the open menu was opened by hovering rather than by a click.
  const openedByHover = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Element && !e.target.closest("header")) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  // Grace period so the pointer can travel from trigger to panel without
  // the menu snapping shut the moment it leaves the trigger box
  const openNow = (label: string) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (openMenu !== label) openedByHover.current = true;
    setOpenMenu(label);
  };
  // Hovering opens a menu, and people then usually click the trigger too; a tablet tap can
  // also send both at once. So a click keeps a menu that hover opened, and only a click on a
  // menu that a click opened closes it.
  const toggleMenu = (label: string) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (openMenu === label && !openedByHover.current) {
      setOpenMenu(null);
    } else {
      openedByHover.current = false;
      setOpenMenu(label);
    }
  };
  const closeSoon = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpenMenu(null), 250);
  };

  const closeAll = () => {
    setOpenMenu(null);
    setMobileOpen(false);
  };

  return (
    <>
      <header
        data-site-header
        className={`${fontVariables} fixed inset-x-0 top-0 z-50 border-b border-line/60 bg-night/85 font-body text-ink backdrop-blur print:hidden`}
      >
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-3 px-4 sm:gap-6 sm:px-8 xl:px-6">
          <Link
            href="/"
            aria-label="TripSit home"
            className="shrink-0"
            onClick={closeAll}
          >
            {/* 36px tall is about 102px wide. Without sizes, Next serves its 3840px
                variant (109 KB) for this; it's at the top of every page, so load it
                eagerly too. The light theme's copy has a dark fill (#76); it's lazy, so it
                isn't fetched while it's hidden. */}
            <Image
              src={logo}
              alt=""
              className="h-9 w-auto light:hidden"
              sizes="102px"
              loading="eager"
            />
            <Image
              src={logoLight}
              alt=""
              className="hidden h-9 w-auto light:inline"
              sizes="102px"
            />
          </Link>

          {/* Desktop nav */}
          {!minimal && (
            <nav
              className="relative hidden items-center xl:flex"
              aria-label="Main"
            >
              {directLinks.map((link) => (
                <NavAnchor
                  key={link.label}
                  link={link}
                  className={topLinkClass}
                />
              ))}

              {menus.map((menu) => (
                // Only tracks the pointer over the trigger and its panel (hover opens the menu).
                // Keyboard users open it with the button and close it with Escape, so this
                // wrapper is presentational.
                <div
                  key={menu.label}
                  role="none"
                  className="relative"
                  onMouseEnter={() => openNow(menu.label)}
                  onMouseLeave={closeSoon}
                >
                  <button
                    type="button"
                    className={`${topLinkClass} inline-flex cursor-pointer items-center gap-1.5`}
                    aria-expanded={openMenu === menu.label}
                    onClick={() => toggleMenu(menu.label)}
                  >
                    {menu.label}
                    <BiChevronDown
                      className={`text-xs transition-transform ${
                        openMenu === menu.label ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {openMenu === menu.label && (
                    <div className="absolute left-1/2 top-full w-max -translate-x-1/2 pt-4">
                      <div className="grid grid-cols-2 gap-x-10 gap-y-6 rounded-2xl border-[1px] border-solid border-line bg-surface p-6 shadow-2xl shadow-night/60">
                        {menu.groups.map((group) => (
                          <div key={group.label} className="min-w-40">
                            <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-widest text-mute">
                              {group.label}
                            </p>
                            <ul className="list-none pl-0">
                              {group.links.map((link) => (
                                <li key={link.label}>
                                  <NavAnchor
                                    link={link}
                                    className={panelLinkClass}
                                    onNavigate={closeAll}
                                  />
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {trailingLinks.map((link) => (
                <NavAnchor
                  key={link.label}
                  link={link}
                  className={topLinkClass}
                />
              ))}
            </nav>
          )}

          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            {!minimal && (
              <a
                href="https://discord.gg/tripsit"
                className="hidden rounded-full border-[1px] border-solid border-cyan px-6 py-2 text-sm text-cyan transition hover:bg-cyan/10 hover:text-cyan focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan md:block"
              >
                Join Discord
              </a>
            )}
            {!minimal && (
              <Link
                href="/webchat"
                className={`${solidButton} hidden bg-violet px-6 py-2 text-sm md:block`}
                onClick={closeAll}
              >
                Get Help Now
              </Link>
            )}
            <ThemeSwitch />
            {!minimal && !hideAccount && <ProfileButton />}
            {!minimal && (
              <button
                type="button"
                className={`cursor-pointer rounded-lg p-2 text-2xl leading-none text-ink transition hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan xl:hidden`}
                aria-expanded={mobileOpen}
                aria-label={mobileOpen ? "Close menu" : "Open menu"}
                onClick={() => setMobileOpen(!mobileOpen)}
              >
                {mobileOpen ? <BiXLg /> : <BiList />}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile menu is a sibling of the header: its backdrop-blur creates a
          containing block that would trap a fixed child at header height */}
      {!minimal && mobileOpen && (
        <nav
          aria-label="Mobile"
          className={`${fontVariables} fixed inset-x-0 bottom-0 top-20 z-40 overflow-y-auto border-t border-line/60 bg-night px-5 pb-16 pt-6 font-body text-ink sm:px-12 xl:hidden print:hidden`}
        >
          <div className="mb-6 flex gap-4 md:hidden">
            <Link
              href="/webchat"
              className={`${solidButton} flex-1 bg-violet px-6 py-2.5 text-center text-sm`}
              onClick={closeAll}
            >
              Get Help Now
            </Link>
            <a
              href="https://discord.gg/tripsit"
              className="flex-1 rounded-full border-[1px] border-solid border-line px-6 py-2.5 text-center text-sm text-ink transition hover:text-cyan"
            >
              Join Discord
            </a>
          </div>

          <ul className="mb-8 list-none space-y-1 pl-0">
            {[...directLinks, ...trailingLinks].map((link) => (
              <li key={link.label}>
                <NavAnchor
                  link={link}
                  className="block rounded-lg px-2 py-2.5 font-display text-lg text-ink"
                  onNavigate={closeAll}
                />
              </li>
            ))}
          </ul>

          {menus.map((menu) => (
            <div key={menu.label} className="mb-8">
              <p className="mb-2 px-2 font-display text-lg font-semibold text-violet">
                {menu.label}
              </p>
              <div className="grid gap-6 sm:grid-cols-2">
                {menu.groups.map((group) => (
                  <div key={group.label}>
                    <p className="mb-1 px-2 text-xs font-semibold uppercase tracking-widest text-mute">
                      {group.label}
                    </p>
                    <ul className="list-none pl-0">
                      {group.links.map((link) => (
                        <li key={link.label}>
                          <NavAnchor
                            link={link}
                            className="block rounded-md px-2 py-2 text-sm text-ink"
                            onNavigate={closeAll}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </nav>
      )}
    </>
  );
}

export default Header;
