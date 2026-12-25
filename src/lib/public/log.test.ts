import { describe, expect, it } from "vitest";
import { scrub } from "./log";

describe("scrub", () => {
  it("removes everything private a database message can repeat back", () => {
    const token = "0123456789abcdef0123456789abcdef", code = "abcdef0123456789abcd";
    const id = "3f2b8c1e-1111-4222-8333-444455556666";
    const out = scrub(`Key (share_token)=(${token}) code ${code} for ${id} by coach@example.com with eyJhbGciOi.eyJzdWIi.sig-_1`);
    for (const secret of [token, code, id, "coach@example.com", "eyJ"]) expect(out).not.toContain(secret);
  });
  it("keeps what is needed to find the fault, and is never long", () => {
    expect(scrub("function public.open_challenge_inbox(uuid, uuid) does not exist")).toContain("open_challenge_inbox");
    expect(scrub("x ".repeat(500)).length).toBeLessThanOrEqual(300);
  });
});
