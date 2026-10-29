import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Landing } from "@/components/landing/Landing";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";

export const metadata: Metadata = {
  title: { absolute: "FC Manager — team manager for amateur football" },
  description: "Availability by link, a drag-and-drop lineup, matchday stats and match reports. Built for amateur football teams. English, Shqip, Македонски.",
};

export default function Home() {
  if (!PUBLIC_DISCOVERY_ENABLED) redirect("/login");
  return <Landing />;
}
