import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Mcp from "./Mcp";

const renderPage = () => {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <HelmetProvider>
        <MemoryRouter initialEntries={["/mcp"]}>
          <Mcp />
        </MemoryRouter>
      </HelmetProvider>
    </QueryClientProvider>
  );
};

describe("Mcp page", () => {
  it("renders hero heading", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: /Domain availability/i })).toBeInTheDocument();
  });

  it("links to GitHub repo", () => {
    renderPage();
    const links = screen.getAllByRole("link", { name: /View on GitHub|Star on GitHub/i });
    expect(links.length).toBeGreaterThan(0);
    links.forEach((l) => {
      expect(l).toHaveAttribute("href", "https://github.com/seomarlboro/digmyname");
    });
  });

  it("shows MCP config with correct package name", () => {
    renderPage();
    expect(screen.getAllByText(/domain-check-skills-mcp/).length).toBeGreaterThan(0);
  });

  it("shows all four tools", () => {
    renderPage();
    expect(screen.getByText("check_domain")).toBeInTheDocument();
    expect(screen.getByText("search_domains")).toBeInTheDocument();
    expect(screen.getByText("compare_registrars")).toBeInTheDocument();
    expect(screen.getByText("get_domain_age")).toBeInTheDocument();
  });
});

describe("the hosted server on /mcp", () => {
  afterEach(() => {
    vi.doUnmock("@/generated/remote-mcp");
    vi.resetModules();
  });

  const pageWith = async (url: string | null) => {
    vi.resetModules();
    vi.doMock("@/generated/remote-mcp", () => ({ REMOTE_MCP_URL: url }));
    const [{ default: Page }, { MemoryRouter: Router }, { HelmetProvider: Helmet }, query] = await Promise.all([
      import("./Mcp"),
      import("react-router-dom"),
      import("react-helmet-async"),
      import("@tanstack/react-query"),
    ]);
    const { container } = render(
      <query.QueryClientProvider client={new query.QueryClient()}>
        <Helmet>
          <Router initialEntries={["/mcp"]}>
            <Page />
          </Router>
        </Helmet>
      </query.QueryClientProvider>,
    );
    return container.textContent ?? "";
  };

  it("is not mentioned while it does not answer", async () => {
    const text = await pageWith(null);
    expect(text).toContain("inside every LLM");
    expect(text).not.toMatch(/mcp\.digmyname\.com|connect by URL/i);
  });

  it("is offered by its address once it does", async () => {
    const text = await pageWith("https://mcp.digmyname.com/mcp");
    expect(text).toContain("Or connect by URL");
    expect(text).toContain("https://mcp.digmyname.com/mcp");
  });
});
