export interface NavItem {
  to: string;
  label: string;
  aliases?: string[];
}

export const navItems: NavItem[] = [
  { to: "/", label: "Domains" },
  { to: "/pricing", label: "Pricing" },
  { to: "/how-it-works", label: "How it works", aliases: ["/about"] },
  { to: "/speed", label: "Speed" },
  { to: "/mcp", label: "MCP", aliases: ["/skill", "/gpt"] },
  { to: "/api", label: "API" },
];

export const isActive = (item: NavItem, pathname: string) => pathname === item.to || item.aliases?.includes(pathname) === true;
