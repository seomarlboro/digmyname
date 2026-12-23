import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newerVersion } from "../../scripts/newer-version";

describe("the MCP version shown on the site", () => {
  it("never goes back when the registry still answers with the previous release", () => {
    expect(newerVersion("1.2.12", "1.3.0")).toBe("1.3.0");
    expect(newerVersion("1.3.1", "1.3.0")).toBe("1.3.1");
    expect(newerVersion("1.10.0", "1.9.9")).toBe("1.10.0");
    expect(newerVersion("1.3.0", "1.3.0")).toBe("1.3.0");
  });

  it("stands in llms.txt in the form the build script updates", () => {
    expect(readFileSync("public/llms.txt", "utf8")).toMatch(/`domain-check-skills-mcp` \(npm, v\d+\.\d+\.\d+/);
  });
});
