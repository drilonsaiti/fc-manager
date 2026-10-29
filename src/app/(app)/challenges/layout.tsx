import { notFound } from "next/navigation";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";

export default function ChallengesLayout({ children }: { children: React.ReactNode }) {
  if (!PUBLIC_DISCOVERY_ENABLED) notFound();
  return children;
}
