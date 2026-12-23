# Claude Skill: domain check

Lets Claude check domain availability and registrar prices through the free DigMyName API.

## Install

1. Download [`SKILL.md`](./SKILL.md), put it in a folder named `domain-check` and zip the folder.
2. In Claude, open the Skills settings and upload the zip.
3. The skill calls `api.digmyname.com`: if network access is restricted in your Claude settings, allow that domain.

Claude Code: copy the folder to `~/.claude/skills/domain-check/`.

In Claude Desktop, Claude Code, Cursor and other MCP clients the [MCP server](../mcp) is the simpler choice.

## Try it

- "Is nimbus-labs.com available? If not, try .io, .ai and .co."
- "Which registrar is cheapest for .dev over three years?"

MIT licensed.
