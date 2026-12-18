import type { Metadata, Viewport } from "next";
// Fonts are bundled and served from this site (no request to Google: faster first paint, and
// visitors' IP addresses are not sent to a third party). Only the weights the UI uses.
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/oswald/500.css";
import "@fontsource/oswald/600.css";
import "@fontsource/bebas-neue/400.css";
import "./globals.css";
import { AppProviders } from "@/components/AppProviders";

export const metadata: Metadata = {
  title: { default: "FC Manager", template: "%s · FC Manager" },
  description: "Squad, availability, lineup and matchday for amateur football teams.",
  applicationName: "FC Manager",
  appleWebApp: { capable: true, title: "FC Manager", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#050505",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
