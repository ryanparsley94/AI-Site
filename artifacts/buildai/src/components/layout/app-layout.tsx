import { useState } from "react";
import { Menu, Plus, Search } from "lucide-react";
import { BriefcaseBusiness, CalendarDays, LayoutDashboard, MoreHorizontal, Users } from "lucide-react";
import { Link, useLocation } from "wouter";
import { BrandLogo } from "@/components/brand-logo";
import Sidebar from "@/components/layout/sidebar";
import { AuthGate } from "@/components/auth-gate";
import VoiceAssistant from "@/components/layout/voice-assistant";
import { QuickActions } from "@/components/layout/quick-actions";

function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [location] = useLocation();
  const mobileLinks = [
    { href: "/dashboard", label: "Home", icon: LayoutDashboard },
    { href: "/jobs", label: "Jobs", icon: BriefcaseBusiness },
    { href: "/schedule", label: "Scheduler", icon: CalendarDays },
    { href: "/contacts", label: "Customers", icon: Users },
  ];

  return (
    <div className="flex min-h-[100dvh] w-full bg-background">
      {/* Sidebar (desktop: static, mobile: overlay) */}
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* Main content */}
        <div className="flex-1 flex flex-col min-w-0 h-[100dvh] overflow-hidden">
        {/* Mobile top bar */}
        <header className="md:hidden flex items-center gap-3 px-4 py-3 bg-sidebar border-b border-sidebar-border shrink-0">
          <button
            onClick={() => setSidebarOpen(true)}
            className="flex min-h-12 min-w-12 items-center justify-center rounded-xl text-sidebar-foreground hover:bg-sidebar-accent/50 transition-colors"
            aria-label="Open menu"
          >
            <Menu size={22} className="text-sidebar-foreground" />
          </button>
          <BrandLogo className="h-10 w-auto" />
          <button
            type="button"
            onClick={() => setQuickActionsOpen(true)}
            aria-label="Open quick actions"
            data-testid="button-mobile-quick-actions"
            className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-lg bg-sidebar-primary px-3 text-xs font-semibold text-sidebar-primary-foreground"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Create
          </button>
        </header>

        <div className="hidden min-h-12 items-center justify-end gap-3 border-b border-border bg-card px-5 md:flex">
          <button
            type="button"
            onClick={() => setQuickActionsOpen(true)}
            data-testid="button-desktop-quick-actions"
            aria-label="Open quick actions"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Search className="h-4 w-4 text-primary" aria-hidden="true" />
            Jump to or create…
            <kbd className="ml-2 rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">⌘/Ctrl K</kbd>
          </button>
        </div>

        <main className="flex-1 overflow-auto pb-36 md:pb-0">
          {children}
        </main>
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-sidebar-border bg-sidebar/95 pb-[max(env(safe-area-inset-bottom),8px)] backdrop-blur md:hidden" aria-label="Quick navigation">
          <div className="grid grid-cols-5">
            {mobileLinks.map(({ href, label, icon: Icon }) => {
              const active = location === href || location.startsWith(`${href}/`);
              return <Link key={href} href={href} aria-current={active ? "page" : undefined}
                data-testid={`mobile-nav-${label.toLowerCase()}`}
                className={`flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 text-xs font-semibold transition-colors ${active ? "text-sidebar-primary" : "text-sidebar-foreground/70 hover:text-sidebar-foreground"}`}>
                <Icon size={22} strokeWidth={active ? 2.3 : 1.8} aria-hidden="true" />
                <span>{label}</span>
              </Link>;
            })}
            <button type="button" onClick={() => setSidebarOpen(true)} aria-label="More navigation" aria-expanded={sidebarOpen}
              data-testid="mobile-nav-more" className="flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 text-xs font-semibold text-sidebar-foreground/70 hover:text-sidebar-foreground">
              <MoreHorizontal size={22} aria-hidden="true" /><span>More</span>
            </button>
          </div>
        </nav>
      </div>
      <QuickActions open={quickActionsOpen} onOpenChange={setQuickActionsOpen} />
      <VoiceAssistant />
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate><AuthenticatedLayout>{children}</AuthenticatedLayout></AuthGate>;
}
