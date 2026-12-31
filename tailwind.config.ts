import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  // index.html carries the pre-hydration hero shell, so its classes must be generated too.
  content: ["./index.html", "./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    screens: {
      xs: "390px",      // modern phones (iPhone 15/16)
      sm: "640px",      // large phones / small tablets
      md: "768px",      // tablets portrait
      lg: "1024px",     // tablets landscape / small laptops
      xl: "1280px",     // laptops
      "2xl": "1536px",  // desktops
      "3xl": "1920px",  // full HD
      "4xl": "2560px",  // QHD / ultrawide
      "5xl": "3840px",  // 4K
    },
    extend: {

      // `text-mint` reads the contrast-safe text token; bg-/border-mint and gradients keep the brand mint.
      textColor: {
        mint: "hsl(var(--mint-text))",
      },
      fontFamily: {
        sans: ["Manrope", "system-ui", "sans-serif"],
        display: ["Sora", "system-ui", "sans-serif"],
        mono: ["Geist Mono", "ui-monospace", "monospace"],
      },
      transitionTimingFunction: {
        // Material "standard" curve for the AI toggle knob. Named here because
        // the arbitrary form `ease-[cubic-bezier(…)]` is ambiguous to Tailwind
        // and was being dropped at build time.
        toggle: "cubic-bezier(0.4, 0, 0.2, 1)",
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        available: {
          DEFAULT: "hsl(var(--available))",
          foreground: "hsl(var(--available-foreground))",
        },
        taken: {
          DEFAULT: "hsl(var(--taken))",
          foreground: "hsl(var(--taken-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        aurora: {
          DEFAULT: "hsl(var(--aurora))",
          mint: "hsl(var(--aurora-mint))",
          violet: "hsl(var(--aurora-violet))",
        },
        registrar: {
          cloudflare: "hsl(var(--registrar-cloudflare))",
          godaddy: "hsl(var(--registrar-godaddy))",
          ovhcloud: "hsl(var(--registrar-ovhcloud))",
          "ovhcloud-surface": "hsl(var(--registrar-ovhcloud-surface))",
          porkbun: "hsl(var(--registrar-porkbun))",
          spaceship: "hsl(var(--registrar-spaceship))",
          namecheap: "hsl(var(--registrar-namecheap))",
        },
        mint: "hsl(var(--aurora-mint))",
        violet: "hsl(var(--aurora-violet))",
        hero: "hsl(var(--hero-bg))",
        "search-bg": "hsl(var(--search-bg))",
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      borderRadius: {
        sm: "calc(var(--radius) - 4px)",
        md: "calc(var(--radius) - 2px)",
        lg: "var(--radius)",
        xl: "0.875rem",     // small chips/icon badges — keep tight
        "2xl": "1.5rem",    // cards
        "3xl": "2rem",      // hero blocks
        "4xl": "2.75rem",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        spotlight: {
          "0%": { opacity: "0", transform: "translate(-72%, -62%) scale(0.5)" },
          "100%": { opacity: "1", transform: "translate(-50%, -40%) scale(1)" },
        },
        marquee: {
          to: { transform: "translateX(-50%)" },
        },
        meteor: {
          "0%": { transform: "rotate(var(--angle)) translateX(0)", opacity: "1" },
          "70%": { opacity: "1" },
          "100%": { transform: "rotate(var(--angle)) translateX(-500px)", opacity: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        spotlight: "spotlight 2s ease 0.4s 1 forwards",
        meteor: "meteor 5s linear infinite",
        marquee: "marquee 40s linear infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
