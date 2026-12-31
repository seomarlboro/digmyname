/**
 * Directories that list DigMyName and ask for their badge on the site.
 *
 * One list feeds both places a badge has to be: the moving row in the footer
 * (src/components/BadgeMarquee.tsx) and the static copy the build writes
 * into every page (src/seo/prerender.ts), because the directories check the raw
 * HTML and do not run React. A badge that disappears takes the listing with it.
 */
export interface DirectoryBadge {
  name: string;
  href: string;
  light: string;
  dark: string;
  /** Size of the image the directory serves; it is scaled to BADGE_HEIGHT. */
  width: number;
  height: number;
  /** The directory accepts the listing only with a followed link. */
  follow?: boolean;
  /** Dark text on a transparent image: needs a light plate to be read on the dark theme. */
  plate?: boolean;
}

export const BADGE_HEIGHT = 36;
export const BADGE_GAP = 24;

export const DIRECTORY_BADGES: DirectoryBadge[] = [
  {
    name: "CodeTrendy (codetrendy.com)",
    href: "https://codetrendy.com/?utm_source=digmyname.com&utm_medium=badge",
    light: "https://codetrendy.com/api/badge?style=classic",
    dark: "https://codetrendy.com/api/badge?style=dark",
    width: 220,
    height: 56,
  },
  {
    name: "Featured on neeed.directory",
    href: "https://neeed.directory/products/digmyname?utm_source=digmyname",
    light: "https://neeed.directory/badges/neeed-badge-light.svg",
    dark: "https://neeed.directory/badges/neeed-badge-dark.svg",
    width: 139,
    height: 44,
    follow: true,
  },
  {
    // badge0 is their neutral one; badge1-3 say "#1 Product", "Best Product", "Top Startup", which nobody awarded us.
    name: "Featured on Twelve Tools",
    href: "https://twelve.tools",
    light: "https://twelve.tools/badge0-light.svg",
    dark: "https://twelve.tools/badge0-dark.svg",
    width: 200,
    height: 54,
    follow: true,
  },
  {
    name: "Listed on Sell With Boost",
    href: "https://sellwithboost.com",
    light: "https://sellwithboost.com/badge/listing.svg",
    dark: "https://sellwithboost.com/badge/listing-dark.svg",
    width: 160,
    height: 40,
  },
  {
    name: "Featured on DailyPings",
    href: "https://dailypings.com/p/digmyname",
    light: "https://dailypings.com/badge-light.svg",
    dark: "https://dailypings.com/badge.svg",
    width: 179,
    height: 32,
    follow: true,
  },
  {
    name: "Featured on Findly.tools",
    href: "https://findly.tools/digmyname?utm_source=digmyname&utm_medium=badge",
    light: "https://findly.tools/badges/findly-tools-badge-light.svg",
    dark: "https://findly.tools/badges/findly-tools-badge-dark.svg",
    width: 175,
    height: 55,
    follow: true,
  },
  {
    name: "Featured on ScrollLaunch",
    href: "https://www.scrolllaunch.com/products/digmyname?ref=badge",
    light: "https://www.scrolllaunch.com/api/badge/digmyname",
    dark: "https://www.scrolllaunch.com/api/badge/digmyname",
    width: 188,
    height: 48,
    follow: true,
  },
  {
    name: "Featured on Startup Fame",
    href: "https://startupfa.me/s/digmyname?utm_source=digmyname.com",
    light: "https://startupfa.me/badge?t=classic&theme=default",
    dark: "https://startupfa.me/badge?t=classic&theme=dark",
    width: 171,
    height: 54,
    follow: true,
  },
  {
    name: "Featured on Nick Launches",
    href: "https://nicklaunches.com/products/digmyname/",
    light: "https://nicklaunches.com/badges/featured.png",
    dark: "https://nicklaunches.com/badges/featured-dark.png",
    width: 480,
    height: 112,
    follow: true,
  },
  {
    name: "Featured on Product Launchify",
    href: "https://www.productlaunchify.com/projects/digmyname",
    light: "https://www.productlaunchify.com/images/badges/powered-by-light.svg",
    dark: "https://www.productlaunchify.com/images/badges/powered-by-dark.svg",
    width: 231,
    height: 55,
    follow: true,
  },
  {
    name: "Listed on Kick Product",
    href: "https://kickproduct.com/products/digmyname",
    light: "https://kickproduct.com/listedbadge.png",
    dark: "https://kickproduct.com/listedbadge.png",
    width: 300,
    height: 80,
    follow: true,
    plate: true,
  },
  {
    name: "Featured on Toolcurio",
    href: "https://toolcurio.com",
    light: "https://toolcurio.com/badge-light.png",
    dark: "https://toolcurio.com/badge-dark.png",
    width: 400,
    height: 108,
    follow: true,
  },
  {
    name: "Featured on AI Agents Directory",
    href: "https://aiagentsdirectory.com/agent/digmyname-domain-check-mcp",
    light: "https://aiagentsdirectory.com/featured-badge.svg?v=2024",
    dark: "https://aiagentsdirectory.com/featured-badge.svg?v=2024",
    width: 200,
    height: 50,
    follow: true,
  },
  {
    name: "Featured on IndieTool",
    href: "https://www.indietool.io",
    light: "https://www.indietool.io/badge.svg",
    dark: "https://www.indietool.io/badge.svg",
    width: 236,
    height: 54,
    follow: true,
  },
  {
    name: "Listed on TheDailyWorkflow",
    href: "https://thedailyworkflow.com",
    light: "https://thedailyworkflow.com/badge/DigMyName.svg",
    dark: "https://thedailyworkflow.com/badge/DigMyName.svg",
    width: 330,
    height: 72,
    follow: true,
  },
  {
    name: "Featured on AiHubs",
    href: "https://aihubs.ai",
    light: "https://aihubs.ai/badge/featured-on-aihubs.svg",
    dark: "https://aihubs.ai/badge/featured-on-aihubs.svg",
    width: 220,
    height: 56,
    follow: true,
  },
  {
    name: "Featured on AI Hunt List",
    href: "https://aihuntlist.com",
    light: "https://aihuntlist.com/badge-light.svg",
    dark: "https://aihuntlist.com/badge-dark.svg",
    width: 200,
    height: 54,
    follow: true,
  },
  {
    name: "Featured on Dofollow.Tools",
    href: "https://dofollow.tools",
    light: "https://dofollow.tools/badge/badge_light.svg",
    dark: "https://dofollow.tools/badge/badge_dark.svg",
    width: 153,
    height: 44,
    follow: true,
  },
  {
    name: "Featured on LaunchVault",
    href: "https://www.launchvault.dev",
    light: "https://www.launchvault.dev/images/badges/launch-vault-badge.svg",
    dark: "https://www.launchvault.dev/images/badges/launch-vault-badge.svg",
    width: 139,
    height: 44,
    follow: true,
  },
  {
    name: "OpenHunts",
    href: "https://openhunts.com",
    light: "https://cdn.openhunts.com/badges/club.webp",
    dark: "https://cdn.openhunts.com/badges/club.webp",
    width: 486,
    height: 105,
    follow: true,
  },
  {
    name: "Featured on SaaSCity",
    href: "https://saascity.io",
    light: "https://saascity.io/badges/featured-light.svg",
    dark: "https://saascity.io/badges/featured-dark.svg",
    width: 210,
    height: 80,
    follow: true,
  },
];

/** One owner runs these sites; the images follow one address pattern, the listing path does not. */
const network = (listing: string, name: string, width: number): DirectoryBadge => {
  const site = listing.split("/")[0];
  return {
    name: `Listed on ${name}`,
    href: `https://${listing}/digmyname`,
    light: `https://${site}/assets/images/badge.png`,
    dark: `https://${site}/assets/images/badge-dark.png`,
    width,
    height: 54,
    follow: true,
  };
};

/**
 * The SubmitSaaS network. Its rule is "homepage or footer", so these stay on the
 * home page only: fifty followed links repeated on every page would look like a link scheme.
 */
export const HOME_BADGES: DirectoryBadge[] = [
  network("acidtools.com/ai", "Acid Tools", 175),
  network("aitechviral.com/ai", "AI Tech Viral", 192),
  network("aitoolgrove.com/ai", "AI Tool Grove", 175),
  network("aitoolzs.com/ai", "AI Toolz", 158),
  network("aixcollection.com/ai", "AI X Collection", 213),
  network("appalist.com/ai", "Appa List", 167),
  network("apphublist.com/products", "App Hub List", 198),
  network("appsytools.com/tool", "Appsy Tools", 192),
  network("ashlist.com/product", "Ash List", 158),
  network("beamtools.com/tool", "Beam Tools", 185),
  network("besttoolvault.com/tool", "Best Tool Vault", 215),
  network("goodaitools.com/ai", "Good AI Tools", 207),
  network("huntfortools.com/tool", "Hunt for Tools", 207),
  network("launchclash.com/product", "LaunchClash", 197),
  network("launchscroll.com/product", "Launch Scroll", 204),
  network("mylaunchstash.com/product", "My Launch Stash", 234),
  network("mystarttools.com/tool", "My Start Tools", 208),
  network("poweruptools.com/ai", "Power Up Tools", 221),
  network("productlistdir.com/product", "Product List Dir", 222),
  network("productwing.com/product", "Product Wing", 202),
  network("saasfield.com/ai", "SaaS Field", 175),
  network("saasroots.com/product", "SaaS Roots", 185),
  network("saastoolsdir.com/product", "SaaS Tools Dir", 213),
  network("saaswheel.com/product", "SaaS Wheel", 187),
  network("shinylaunch.com/product", "ShinyLaunch", 198),
  network("smartkithub.com/product", "Smart Kit Hub", 206),
  network("softwarebolt.com/product", "Software Bolt", 203),
  network("solvertools.com/tool", "Solver Tools", 192),
  network("sourcedir.com/product", "Source Dir", 176),
  network("stackdirectory.com/product", "Stack Directory", 219),
  network("startupbenchmarks.com/product", "Startup Benchmarks", 265),
  network("startupvessel.com/product", "Startup Vessel", 210),
  network("superaiboom.com/ai", "Super AI Boom", 216),
  network("thatappshow.com/product", "That App Show", 218),
  network("theapptools.com/ai", "The App Tools", 209),
  network("thecoretools.com/tool", "The Core Tools", 216),
  network("thekeytools.com/ai", "The Key Tools", 208),
  network("themegatools.com/tool", "The Mega Tools", 222),
  network("tinytoolhub.com/tool", "Tiny Tool Hub", 205),
  network("toolcosmos.com/tool", "Tool Cosmos", 198),
  network("toolfinddir.com/ai", "Tool Find Dir", 196),
  network("tooljourney.com/tool", "Tool Journey", 198),
  network("toolprism.com/ai", "Tool Prism", 176),
  network("toolsignal.com/tool", "Tool Signal", 180),
  network("toolslisthq.com/tool", "Tools List HQ", 202),
  network("toptrendtools.com/tool", "Top Trend Tools", 224),
  network("toshilist.com/product", "Toshi List", 168),
  network("trustiner.com/product", "Trustiner", 162),
  network("unitelist.com/product", "Unite List", 166),
  network("weliketools.com/tool", "We Like Tools", 205),
];

/** The badges a page carries, in the footer and in its raw HTML. */
export const badgesFor = (path: string) => (path === "/" ? [...DIRECTORY_BADGES, ...HOME_BADGES] : DIRECTORY_BADGES);

export const badgeRel = (b: DirectoryBadge) => (b.follow ? "noopener" : "nofollow noopener noreferrer");
export const badgeWidth = (b: DirectoryBadge) => Math.round((b.width / b.height) * BADGE_HEIGHT);

/** How many times the list repeats so that one lap is wider than the row it runs in. */
export const lapRepeats = (badges: DirectoryBadge[], rowWidth = 1280) =>
  Math.max(1, Math.ceil(rowWidth / badges.reduce((sum, b) => sum + badgeWidth(b) + BADGE_GAP, 0)));

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The same badges in the raw HTML. The links are plain (hidden from view, screen
 * readers and the tab order) because some HTML parsers read <noscript> as text;
 * the images sit in <noscript> so a browser running the app requests none of them.
 */
export const renderBadgesHtml = (badges: DirectoryBadge[] = DIRECTORY_BADGES) =>
  [
    `<div aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;">`,
    ...badges.map((b) => `<a href="${esc(b.href)}" target="_blank" rel="${badgeRel(b)}" tabindex="-1">${esc(b.name)}</a>`),
    `</div>`,
    `<noscript>`,
    `<p>Featured on</p>`,
    ...badges.map(
      (b) =>
        `<a href="${esc(b.href)}" target="_blank" rel="${badgeRel(b)}" title="${esc(b.name)}"><img src="${esc(b.dark)}" alt="${esc(b.name)}" width="${b.width}" height="${b.height}" /></a>`,
    ),
    `</noscript>`,
  ].join("\n");
