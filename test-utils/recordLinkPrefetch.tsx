import type { ComponentProps } from "react";

// The real next/link, with its prefetch setting written onto the anchor as data-prefetch.
// Next.js only prefetches in production builds, so a test can't watch it happen; this lets
// it check which links opt out. Use it from a test with:
//   jest.mock("next/link", () => jest.requireActual("<path>/test-utils/recordLinkPrefetch"));
const { default: Link } =
  jest.requireActual<typeof import("next/link")>("next/link");

export default function RecordLinkPrefetch(
  props: Readonly<ComponentProps<typeof Link>>,
) {
  return (
    <Link {...props} data-prefetch={String(props.prefetch ?? "default")} />
  );
}
