import { AppProps } from "next/app";
import React, { useEffect, useState } from "react";
// The base font (src/styles/base.css, from the Bootswatch Cyborg theme the site used to load)
// and MUI both use Roboto. It used to be @imported from Google Fonts, which sent every
// visitor's address to Google on every page. It's served from this site now, in two weights.
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/700.css";
// Main CSS file
import "../../public/assets/css/style.css";
// Tailwind utilities (after style.css so utilities win the cascade)
import "../styles/tailwind.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"; // note: this is TanStack React Query V5
import { startScrollReveal } from "../utils/scrollReveal";
import { followDeviceTheme } from "../utils/theme";

export default function App({ Component, pageProps }: AppProps) {
  // One client for the whole session. Creating it during render would replace it (and empty
  // its cache) on every navigation, so drugs.json would be downloaded again on every page.
  const [queryClient] = useState(() => new QueryClient());

  // Fades sections in as they scroll into view (data-reveal; see src/utils/scrollReveal.ts).
  useEffect(() => startScrollReveal(), []);

  // Until someone picks a theme with the header's switch, follow the device's setting when it
  // changes (#76; src/utils/theme.ts).
  useEffect(() => followDeviceTheme(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <Component {...pageProps} />
    </QueryClientProvider>
  );
}
