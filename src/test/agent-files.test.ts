import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The Skill and the GPT are the two ways to use DigMyName without npm. Until
 * December 2026 both called three edge functions that no longer existed, so
 * every question ended in a 404.
 */
const api = readFileSync("supabase/functions/public-api/index.ts", "utf8");
const skill = readFileSync("skill/SKILL.md", "utf8");
const gpt = readFileSync("gpt/openapi.yaml", "utf8");
const page = readFileSync("src/pages/Mcp.tsx", "utf8");
const BASE = "https://api.digmyname.com/functions/v1/public-api";

describe("Claude Skill and Custom GPT", () => {
  it("call only routes the public API answers", () => {
    const routes = [
      ...[...skill.matchAll(/GET (\/[a-z]+)/g)].map((m) => m[1]),
      ...[...gpt.matchAll(/^ {2}(\/[a-z-]+):/gm)].map((m) => m[1]),
    ];
    expect(new Set(routes)).toEqual(new Set(["/check", "/search", "/registrars", "/age"]));
    for (const route of routes) expect(api).toContain(`path === "${route}"`);
    expect(skill).toContain(BASE);
    expect(gpt).toContain(`url: ${BASE}`);
  });

  it("only name fields the API really returns", () => {
    const fields = [...skill.matchAll(/`([a-z]+(?:_[a-z]+)+)/g)].map((m) => m[1]);
    expect(fields.length).toBeGreaterThan(8);
    for (const field of fields) expect(api).toMatch(new RegExp(`\\b${field}\\b`));
  });

  it("the skill has the header Claude needs to load it", () => {
    expect(skill).toMatch(/^---\nname: domain-check\ndescription: .{40,}\n---\n/);
  });

  it("the MCP page links to folders that exist in this repository", () => {
    expect(page).toContain('const GITHUB_URL = "https://github.com/seomarlboro/digmyname"');
    const folders = [...page.matchAll(/GITHUB_URL\}\/tree\/main\/([a-z]+)/g)].map((m) => m[1]);
    expect(folders).toEqual(["mcp", "skill", "gpt"]);
    for (const folder of folders) expect(existsSync(`${folder}/README.md`)).toBe(true);
  });
});
