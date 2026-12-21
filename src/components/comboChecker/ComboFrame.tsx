import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";
import logo from "../../../public/assets/img/logo.png";
import { comboFontVariables } from "../fonts";
import styles from "./comboChecker.module.css";
import Header from "../Header";

// The combination pages' top bar and footer, around the page's own <main>.
function ComboFrame({
  accent = "#2487ce",
  children,
}: Readonly<{
  /** Accent color. Design options: #2487ce, #683394, #47aeff, #11dbcf. */
  accent?: string;
  children: ReactNode;
}>) {
  return (
    <div
      className={`${styles.root} ${comboFontVariables}`}
      style={{ "--cc-accent": accent } as CSSProperties}
    >
      <Header />
      <div className="pt-20">{children}</div>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          {/* 22px tall is about 63px wide. */}
          <Image
            src={logo}
            alt="TripSit"
            className={styles.footerLogo}
            sizes="63px"
          />
          <span className={styles.footerCopy}>
            © Copyright TripSit. All Rights Reserved.
          </span>
        </div>
      </footer>
    </div>
  );
}

export default ComboFrame;
