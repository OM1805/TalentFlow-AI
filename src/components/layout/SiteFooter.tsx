import { Link } from "@tanstack/react-router";

export function SiteFooter() {
  return (
    <footer className="border-t border-border/70 bg-secondary/40">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>© 2026 ProofRead.career — career preparation for every profession.</p>
        <nav className="flex flex-wrap gap-4">
          <Link to="/resume-analyzer" className="hover:text-foreground">
            Resume Analyzer
          </Link>
          <Link to="/interview" className="hover:text-foreground">
            Interview Prep
          </Link>
          <Link to="/history" className="hover:text-foreground">
            History
          </Link>
        </nav>
      </div>
    </footer>
  );
}
