import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "My matches",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  // Without a start address, so "Add to Home Screen" keeps the page as it is open (with the player's code).
  manifest: "/me.webmanifest",
};

export default function PlayerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
