import { expect, it } from "vitest";
import { csvRow } from "./csv";

it("keeps asset names and metadata with CSV delimiters in their own fields", () => {
  expect(csvRow(['node "A", east', "a\nb", "c\rd", "1.2500"])).toBe(
    '"node ""A"", east","a\nb","c\rd",1.2500',
  );
});

it("preserves empty fields and formatted costs", () => {
  expect(csvRow(["node", "", "", "0.0000"])).toBe("node,,,0.0000");
});
