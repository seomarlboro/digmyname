import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import VerdictLab from "@/components/VerdictLab";
import { baseVerdict } from "@/lib/verdict";

describe("the verdict diagram on How it works", () => {
  it("says Available only when both sources agree", () => {
    const table = (["registered", "free", "silent"] as const).map((r) => (["records", "none", "silent"] as const).map((d) => baseVerdict(r, d)));
    expect(table).toEqual([
      ["taken", "taken", "taken"],
      ["taken", "available", "unverified"],
      ["taken", "unverified", "unverified"],
    ]);
  });

  it("follows the rule the edge applies", () => {
    const pipeline = readFileSync("supabase/functions/_shared/pipeline.ts", "utf8");
    expect(pipeline).toContain('if (rdap.state === "available" && dns === "no_records")');
  });

  it("changes the answer when a source changes", () => {
    render(<VerdictLab />);
    expect(screen.getByRole("status")).toHaveTextContent("Unverified");
    fireEvent.click(screen.getByRole("button", { name: "No such name" }));
    expect(screen.getByRole("status")).toHaveTextContent("Available");
    fireEvent.click(screen.getByRole("button", { name: "Registered" }));
    expect(screen.getByRole("status")).toHaveTextContent("Taken");
  });
});
