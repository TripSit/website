import { useState } from "react";
import Image from "next/image";
import styles from "./webchat.module.css";

export type ChatMedia = {
  kind: "image" | "video";
  name: string;
  width: number | null;
  height: number | null;
};

const prefersStill = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A picture or GIF a volunteer shared. TripBot passes it on from Discord, so the visitor's browser only
 * ever talks to TripSit. Shown at most at its own size.
 */
export default function WebchatPicture({
  src,
  media,
}: Readonly<{ src: string; media: ChatMedia }>) {
  const [failed, setFailed] = useState(false);
  const [still] = useState(prefersStill);
  if (failed)
    return <p className={styles.hint}>This picture couldn’t be shown.</p>;
  const width = media.width ?? 480;
  const height = media.height ?? 360;
  if (media.kind === "video")
    return (
      <video
        className={styles.picture}
        src={src}
        width={width}
        height={height}
        aria-label="GIF shared by a volunteer"
        autoPlay={!still}
        controls={still}
        loop
        muted
        playsInline
        onError={() => setFailed(true)}
      />
    );
  return (
    <Image
      className={styles.picture}
      src={src}
      alt={`Picture shared by a volunteer: ${media.name}`}
      width={width}
      height={height}
      // Served by TripBot for this visitor's session; Next can't fetch or resize it.
      unoptimized
      onError={() => setFailed(true)}
    />
  );
}
