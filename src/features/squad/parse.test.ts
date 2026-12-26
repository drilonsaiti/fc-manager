import { describe, expect, it } from "vitest";
import { newInSquad, parseSquad } from "./parse";

describe("pasting a squad", () => {
  const one = (s: string) => parseSquad(s)[0];
  it.each([
    ["10 Enis Bardhi", { name: "Enis Bardhi", number: 10, phone: null }],
    ["1. Stefan Dimitrievski", { name: "Stefan Dimitrievski", number: 1, phone: null }],
    ["#5 Visar Musliu", { name: "Visar Musliu", number: 5, phone: null }],
    ["7) Ivan", { name: "Ivan", number: 7, phone: null }],
    ["Bojan Miovski, 9, 070 123 456", { name: "Bojan Miovski", number: 9, phone: "070 123 456" }],
    ["Bojan Miovski, +389 70 123 456, 9", { name: "Bojan Miovski", number: 9, phone: "+389 70 123 456" }],
    ["Luan Selimi (2)", { name: "Luan Selimi", number: 2, phone: null }],
    ["Luan Selimi - 2", { name: "Luan Selimi", number: 2, phone: null }],
    ["Ana\t7\t071/222-333", { name: "Ana", number: 7, phone: "071/222-333" }],
    ["Горан Пандев 10", { name: "Горан Пандев", number: 10, phone: null }],
    ["Ezgjan Alioski", { name: "Ezgjan Alioski", number: null, phone: null }],
    ["- Jean-Pierre O'Neil", { name: "Jean-Pierre O'Neil", number: null, phone: null }],
    ["[12/09/2026, 18:20] Goce Trener: 4 Darko Velkovski", { name: "Darko Velkovski", number: 4, phone: null }],
    ["Çağlar Söyüncü;4", { name: "Çağlar Söyüncü", number: 4, phone: null }],
    ["0 Keeper", { name: "Keeper", number: 0, phone: null }],
  ])("reads %j", (line, want) => expect(one(line)).toEqual(want));

  it("leaves out what is not a name", () => {
    expect(parseSquad("\n  \n12\n070 123 456\n---\n🙂")).toEqual([]);
    expect(parseSquad("Ana\r\n\r\nBen")).toHaveLength(2);
    expect(parseSquad(Array(200).fill("X Y").join("\n"))).toHaveLength(60);
    expect(one("x".repeat(90)).name).toHaveLength(60);
  });

  it("does not add anyone twice", () => {
    const r = newInSquad(parseSquad("Ana\nBEN  kovač\nana\nNew One"), ["Ben Kovač"]);
    expect(r.fresh.map((p) => p.name)).toEqual(["Ana", "New One"]);
    expect(r.known).toEqual(["BEN kovač", "ana"]);
  });
});
