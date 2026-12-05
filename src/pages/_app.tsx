import { AppProps } from "next/app";
import React, { useEffect, useState } from "react";
// Bootstrap's theme (Bootswatch Cyborg) and MUI both use Roboto. The theme used to @import it
// from Google Fonts, which sent every visitor's address to Google on every page. It's served
// from this site now, in the two weights the theme loaded.
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/700.css";
import "../../public/assets/vendor/bootstrap/css/bootstrap.min.css";
// Main CSS file
import "../../public/assets/css/style.css";
// Tailwind utilities (after style.css so utilities win the cascade)
import "../styles/tailwind.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"; // note: this is TanStack React Query V5
import { startScrollReveal } from "../utils/scrollReveal";

export default function App({ Component, pageProps }: AppProps) {
  // One client for the whole session. Creating it during render would replace it (and empty
  // its cache) on every navigation, so drugs.json would be downloaded again on every page.
  const [queryClient] = useState(() => new QueryClient());

  // Fades sections in as they scroll into view (data-reveal; see src/utils/scrollReveal.ts).
  useEffect(() => startScrollReveal(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <Component {...pageProps} />
    </QueryClientProvider>
  );
}
