import { describe, expect, it } from "vitest";
import { decodeSharePayload, encodeSharePayload } from "./share-encoding";

// Intent: DB-13, DB-14, RP-14, RP-15 UTF-8 share payload round-trip
// and malformed input rejection.
describe("share-encoding", () => {
  it("round-trips Unicode titles, tags, and nested dashboard/report objects", () => {
    const payload = {
      name: "FinOps 日本語 — € Costs 🚀",
      description: 'Includes "quotes", commas, and\nnewlines',
      tags: ["prod", "café", "α/β"],
      widgets: [{ id: "w-1", type: "cost-allocation", colSpan: 4 }],
    };

    const encoded = encodeSharePayload(payload);
    expect(encoded).not.toContain("{");
    expect(encoded).not.toContain(" ");
    expect(decodeSharePayload(encoded)).toEqual(payload);
  });

  it("throws on invalid base64 or truncated JSON payloads", () => {
    expect(() => decodeSharePayload("%%%invalid%%%")).toThrow();
    expect(() => decodeSharePayload(encodeURIComponent("bm90LWpzb24="))).toThrow();
  });
});
