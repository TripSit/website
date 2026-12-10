import Document, { Html, Head, Main, NextScript } from "next/document";
import { themeScript } from "../utils/theme";

class MyDocument extends Document {
  render() {
    return (
      <Html lang="en">
        <Head>
          {/* Paths start with "/" so they also load under /factsheets/<drug>. */}
          <link href="/assets/img/favicon.png" rel="icon" />
          {/* Sets the light or dark theme before the page draws (#76). It has to run here,
              inline and blocking: any later and a light page would flash dark first. */}
          <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        </Head>
        <body>
          <Main />
          <NextScript />
        </body>
      </Html>
    );
  }
}

export default MyDocument;
