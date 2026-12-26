import { supabase } from "@/lib/supabase/client";
import { PUSH_KEY } from "./client";

/**
 * After a coach moved or cancelled something: sends the reminders about it now instead of with the
 * next hourly run. Nobody waits for it, and nothing is lost if it fails (the hourly run sends them).
 */
export function announceChanges(): void {
  if (!PUSH_KEY) return;
  void (async () => {
    try {
      const { data: { session } } = await supabase().auth.getSession();
      if (!session) return;
      await fetch("/api/reminders", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: "now" }), keepalive: true });
    } catch { /* the hourly run sends them */ }
  })();
}
