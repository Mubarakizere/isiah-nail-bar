"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowSquareOut,
  CalendarBlank,
  CalendarCheck,
  CalendarPlus,
  Car,
  CaretDown,
  CaretLeft,
  CaretRight,
  ChartBar,
  ChartLineUp,
  Clock,
  EnvelopeOpen,
  EnvelopeSimple,
  Folder,
  Gift,
  Hourglass,
  House,
  InstagramLogo,
  MagnifyingGlass,
  PaperPlaneTilt,
  PhoneCall,
  Scissors,
  SignOut,
  Sliders,
  Slideshow,
  Star,
  Tag,
  UserPlus,
  Users,
  UsersThree,
  Wallet,
  WebhooksLogo,
  X,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { useAuth } from "@/lib/auth-context";

type BadgeKey = "pendingBookings" | "pendingServices" | "unreadMessages" | "dueRecalls";

interface NavItem {
  label: string;
  href: string;
  icon: PhosphorIcon;
  badge?: BadgeKey;
  children?: NavItem[];
}

interface NavGroup {
  id: string;
  heading: string;
  items: NavItem[];
}

interface CompactTooltipState {
  label: string;
  badgeText?: string;
  top: number;
  left: number;
}

const GROUPS: NavGroup[] = [
  {
    id: "work",
    heading: "Work",
    items: [
      { label: "Overview", href: "/admin", icon: House },
      {
        label: "Calendar",
        href: "/admin/calendar",
        icon: CalendarBlank,
        children: [
          { label: "Time Slots", href: "/admin/slots", icon: Clock },
        ],
      },
      {
        label: "Bookings",
        href: "/admin/bookings",
        icon: CalendarCheck,
        badge: "pendingBookings",
        children: [
          { label: "Manual Booking", href: "/admin/bookings/manual", icon: CalendarPlus },
          { label: "Record Walk-in", href: "/admin/bookings?action=walk-in", icon: UserPlus },
        ],
      },
    ],
  },
  {
    id: "salon",
    heading: "Salon",
    items: [
      {
        label: "Services",
        href: "/admin/services",
        icon: Scissors,
        children: [
          { label: "Pending Services", href: "/admin/services/pending", icon: Hourglass, badge: "pendingServices" },
        ],
      },
      { label: "Categories", href: "/admin/categories", icon: Folder },
      { label: "Tags", href: "/admin/tags", icon: Tag },
    ],
  },
  {
    id: "team",
    heading: "Team",
    items: [
      { label: "Providers", href: "/admin/providers", icon: UsersThree },
      { label: "Team Members", href: "/admin/team-members", icon: Users },
    ],
  },
  {
    id: "customer-care",
    heading: "Customer Care",
    items: [
      { label: "Messages", href: "/admin/messages", icon: EnvelopeSimple, badge: "unreadMessages" },
      { label: "Loyalty & Rewards", href: "/admin/loyalty", icon: Gift },
      { label: "Client Call List", href: "/admin/recalls", icon: PhoneCall, badge: "dueRecalls" },
      { label: "Webmail", href: "/admin/webmail", icon: EnvelopeOpen },
      { label: "Reviews", href: "/admin/reviews", icon: Star },
    ],
  },
  {
    id: "website",
    heading: "Website",
    items: [
      { label: "Hero Slides", href: "/admin/hero-slides", icon: Slideshow },
      { label: "Gallery", href: "/admin/gallery", icon: InstagramLogo },
      { label: "Pickup Locations", href: "/admin/pickup-locations", icon: Car },
    ],
  },
  {
    id: "insights",
    heading: "Insights",
    items: [
      { label: "Reports", href: "/admin/reports", icon: ChartLineUp },
      { label: "Performance", href: "/admin/performance", icon: ChartBar },
      { label: "Withdrawals", href: "/admin/withdrawals", icon: Wallet },
    ],
  },
  {
    id: "system",
    heading: "System",
    items: [
      { label: "Email Logs", href: "/admin/email-logs", icon: PaperPlaneTilt },
      { label: "Webhooks", href: "/admin/webhooks", icon: WebhooksLogo },
      { label: "Site Settings", href: "/admin/settings", icon: Sliders },
    ],
  },
];

const DEFAULT_COLLAPSED: Record<string, boolean> = {
  website: true,
  system: true,
};
const PREFERENCES_KEY = "isaiah-admin-sidebar-preferences";

interface Props {
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
}

interface SidebarCounts {
  pendingBookings?: number;
  pendingServices?: number;
  unreadMessages?: number;
  dueRecalls?: number;
}

function BrandEmblem() {
  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#B8975A]/40 bg-gradient-to-br from-[#27211E] to-[#171413] text-[#E5C687] shadow-[0_2px_10px_-2px_rgba(184,151,90,0.28)]"
    >
      <svg viewBox="0 0 40 40" fill="none" className="h-5 w-5">
        <path
          d="M10.5 11.5C14.5 5.8 25 4.8 30.5 11.5C35 17.5 32.5 27.5 24.5 30.8"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <path d="M14.5 12V22.2" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" />
        <path
          d="M22.2 12.6C19.8 10.6 16.6 12.4 17.5 15.2C18.5 18.1 24.2 19.1 23.3 24.2C22.4 28.9 14.3 30.9 11.8 27.6C9.9 25 13.7 22.6 18.5 24.2C21.8 25.3 26.2 28.2 30.2 29.8"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="M26.2 13.7Q26.2 16.5 29 16.5Q26.2 16.5 26.2 19.3Q26.2 16.5 23.4 16.5Q26.2 16.5 26.2 13.7Z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

export default function AdminSidebar({ mobileOpen, setMobileOpen }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const scrollRef = useRef<HTMLElement | null>(null);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const activeDesktopLinkRef = useRef<HTMLAnchorElement | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(DEFAULT_COLLAPSED);
  const [compact, setCompact] = useState(false);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [counts, setCounts] = useState<SidebarCounts>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [tooltip, setTooltip] = useState<CompactTooltipState | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(PREFERENCES_KEY);
      if (saved) {
        const preferences = JSON.parse(saved) as { collapsed?: Record<string, boolean>; compact?: boolean };
        if (preferences.collapsed && typeof preferences.collapsed === "object") {
          setCollapsed({ ...DEFAULT_COLLAPSED, ...preferences.collapsed });
        }
        if (typeof preferences.compact === "boolean") setCompact(preferences.compact);
      }
    } catch {
      // Ignore stale or unavailable browser preferences.
    } finally {
      setPreferencesLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!preferencesLoaded) return;
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ collapsed, compact }));
    } catch {
      // Navigation remains usable if storage is disabled.
    }
  }, [collapsed, compact, preferencesLoaded]);

  useEffect(() => {
    if (compact) setSearchQuery("");
    setTooltip(null);
  }, [compact]);

  // Close the mobile/tablet drawer automatically on navigation or breakpoint change.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const desktopQuery = window.matchMedia("(min-width: 1024px)");
    const handleViewportChange = (event: MediaQueryListEvent | MediaQueryList) => {
      if (event.matches) setMobileOpen(false);
    };
    handleViewportChange(desktopQuery);
    desktopQuery.addEventListener("change", handleViewportChange);
    return () => desktopQuery.removeEventListener("change", handleViewportChange);
  }, [setMobileOpen]);

  const isPathActive = useCallback(
    (href: string) => {
      const [path, query] = href.split("?");
      // Query-action links (such as ?action=walk-in) trigger actions rather than stealing route state.
      if (query) return false;
      if (path === "/admin") return pathname === "/admin";
      return pathname === path || pathname.startsWith(`${path}/`);
    },
    [pathname],
  );

  const isItemActive = useCallback(
    (item: NavItem) => {
      const childIsActive = item.children?.some((child) => isPathActive(child.href)) ?? false;
      return !childIsActive && isPathActive(item.href);
    },
    [isPathActive],
  );

  const groupIsActive = useCallback(
    (group: NavGroup) =>
      group.items.some(
        (item) => isPathActive(item.href) || item.children?.some((child) => isPathActive(child.href)),
      ),
    [isPathActive],
  );

  useEffect(() => {
    const activeGroup = GROUPS.find(groupIsActive);
    if (activeGroup) {
      setCollapsed((current) => (current[activeGroup.id] ? { ...current, [activeGroup.id]: false } : current));
    }
  }, [groupIsActive]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      activeDesktopLinkRef.current?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  const refreshCounts = useCallback(async () => {
    try {
      const [bookingsResponse, pendingServicesResponse, messagesResponse, recallsResponse] = await Promise.all([
        fetch("/api/v1/admin/bookings?per_page=1", { cache: "no-store" }),
        fetch("/api/v1/admin/pending-services?page=1", { cache: "no-store" }),
        fetch("/api/v1/admin/messages?unread=1&page=1", { cache: "no-store" }),
        fetch("/api/v1/admin/recalls?bracket=all&status=pending", { cache: "no-store" }),
      ]);
      const [bookings, pendingServices, messages, recalls] = await Promise.all([
        bookingsResponse.ok ? bookingsResponse.json() : Promise.resolve(null),
        pendingServicesResponse.ok ? pendingServicesResponse.json() : Promise.resolve(null),
        messagesResponse.ok ? messagesResponse.json() : Promise.resolve(null),
        recallsResponse.ok ? recallsResponse.json() : Promise.resolve(null),
      ]);

      setCounts((current) => ({
        ...current,
        ...(Number.isFinite(Number(bookings?.status_counts?.pending))
          ? { pendingBookings: Number(bookings.status_counts.pending) }
          : {}),
        ...(Number.isFinite(Number(pendingServices?.meta?.total))
          ? { pendingServices: Number(pendingServices.meta.total) }
          : {}),
        ...(Number.isFinite(Number(messages?.meta?.unread_count))
          ? { unreadMessages: Number(messages.meta.unread_count) }
          : {}),
        ...(Number.isFinite(Number(recalls?.metrics?.due_3w_count))
          ? { dueRecalls: Number(recalls.metrics.due_3w_count) }
          : {}),
      }));
    } catch {
      // Counts are helpful, but a failed request must not affect navigation.
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadCounts = async () => {
      if (mounted) await refreshCounts();
    };
    void loadCounts();
    const interval = window.setInterval(() => void loadCounts(), 60_000);
    window.addEventListener("focus", loadCounts);
    window.addEventListener("admin-sidebar-refresh", loadCounts);
    return () => {
      mounted = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", loadCounts);
      window.removeEventListener("admin-sidebar-refresh", loadCounts);
    };
  }, [refreshCounts]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [mobileOpen, setMobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const frame = window.requestAnimationFrame(() => {
      mobileDrawerRef.current?.querySelector<HTMLButtonElement>('[aria-label="Close navigation"]')?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mobileOpen]);

  const toggleGroup = (id: string) => setCollapsed((current) => ({ ...current, [id]: !current[id] }));

  const handleLogout = () => {
    setMobileOpen(false);
    logout();
    router.push("/login");
  };

  const getBadgeCount = useCallback((key?: BadgeKey) => (key ? counts[key] ?? 0 : 0), [counts]);

  const getGroupBadgeTotal = useCallback(
    (group: NavGroup) =>
      group.items.reduce((sum, item) => {
        const selfCount = getBadgeCount(item.badge);
        const childCount = (item.children ?? []).reduce((cSum, child) => cSum + getBadgeCount(child.badge), 0);
        return sum + selfCount + childCount;
      }, 0),
    [getBadgeCount],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    if (!normalizedQuery) return GROUPS;
    return GROUPS.map((group) => {
      if (group.heading.toLowerCase().includes(normalizedQuery)) {
        return group;
      }
      const matchedItems = group.items.reduce<NavItem[]>((acc, item) => {
        const parentMatches = item.label.toLowerCase().includes(normalizedQuery);
        const matchedChildren = (item.children ?? []).filter((child) =>
          child.label.toLowerCase().includes(normalizedQuery),
        );
        if (parentMatches) {
          acc.push(item);
        } else if (matchedChildren.length > 0) {
          acc.push({ ...item, children: matchedChildren });
        }
        return acc;
      }, []);
      return matchedItems.length > 0 ? { ...group, items: matchedItems } : null;
    }).filter((group): group is NavGroup => group !== null);
  }, [normalizedQuery]);

  const showFloatingTooltip = (element: HTMLElement, label: string, badgeText?: string) => {
    const rect = element.getBoundingClientRect();
    setTooltip({
      label,
      badgeText,
      top: rect.top + rect.height / 2,
      left: rect.right + 10,
    });
  };

  const trapMobileFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const focusable = mobileDrawerRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled])',
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleNavClick = (event: ReactMouseEvent<HTMLAnchorElement>, href: string, isDrawer: boolean) => {
    if (isDrawer) setMobileOpen(false);
    setTooltip(null);
    if (href === "/admin/bookings?action=walk-in" && pathname === "/admin/bookings") {
      event.preventDefault();
      window.dispatchEvent(new Event("admin-open-walkin"));
    }
  };

  const renderItem = (item: NavItem, { isCompact, isDrawer, nested = false }: { isCompact: boolean; isDrawer: boolean; nested?: boolean }) => {
    const active = isItemActive(item);
    const Icon = item.icon;
    const badgeCount = getBadgeCount(item.badge);
    const badgeDescription = item.badge === "unreadMessages" ? "unread" : "pending";
    const badgeText = badgeCount > 0 ? `${badgeCount > 99 ? "99+" : badgeCount} ${badgeDescription}` : undefined;
    const ariaLabel = badgeText ? `${item.label} (${badgeText})` : item.label;

    return (
      <Link
        key={item.href}
        ref={!isDrawer && active ? activeDesktopLinkRef : undefined}
        href={item.href}
        onClick={(event) => handleNavClick(event, item.href, isDrawer)}
        onMouseEnter={isCompact ? (event) => showFloatingTooltip(event.currentTarget, item.label, badgeText) : undefined}
        onMouseLeave={isCompact ? () => setTooltip(null) : undefined}
        onFocus={isCompact ? (event) => showFloatingTooltip(event.currentTarget, item.label, badgeText) : undefined}
        onBlur={isCompact ? () => setTooltip(null) : undefined}
        aria-label={isCompact ? ariaLabel : undefined}
        aria-current={active ? "page" : undefined}
        className={`group relative flex items-center rounded-lg transition-all duration-150 ${
          isCompact
            ? nested
              ? "mx-auto h-9 w-9 justify-center"
              : "mx-auto h-10 w-10 justify-center"
            : isDrawer
              ? nested
                ? "min-h-[40px] gap-2.5 px-2.5 py-2 text-[13px]"
                : "min-h-[42px] gap-3 px-3 py-2 text-sm"
              : nested
                ? "gap-2.5 px-2.5 py-1.5 text-xs"
                : "gap-2.5 px-2.5 py-2 text-[13px]"
        } ${
          active
            ? "bg-white/[0.1] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
            : "text-zinc-300/90 hover:bg-white/[0.05] hover:text-white"
        }`}
      >
        {active && !isCompact && (
          <span aria-hidden="true" className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#D4AF72]" />
        )}
        {active && isCompact && (
          <span aria-hidden="true" className="absolute inset-0 rounded-lg ring-1 ring-inset ring-[#D4AF72]/40" />
        )}
        <Icon
          size={isCompact ? (nested ? 16 : 18) : nested ? (isDrawer ? 16 : 14) : isDrawer ? 19 : 17}
          weight={active ? "fill" : "regular"}
          className={`shrink-0 transition-colors ${
            active
              ? "text-[#E2C285]"
              : nested
                ? "text-zinc-400/90 group-hover:text-zinc-200"
                : "text-zinc-400 group-hover:text-zinc-200"
          }`}
        />
        {!isCompact && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
        {!isCompact && badgeCount > 0 && (
          <span className="min-w-5 rounded-full bg-rose-500/20 px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums text-rose-200 ring-1 ring-inset ring-rose-400/25">
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        )}
        {isCompact && badgeCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-400 ring-2 ring-[#121114]"
          />
        )}
      </Link>
    );
  };

  const renderInner = ({ isCompact, isDrawer }: { isCompact: boolean; isDrawer: boolean }) => {
    const displayedGroups = isCompact ? GROUPS : filteredGroups;
    const isSearching = !isCompact && normalizedQuery.length > 0;

    return (
      <div
        className={`flex h-full min-h-0 flex-col border-r border-white/[0.08] bg-[#121114] text-zinc-200 select-none ${
          isDrawer ? "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]" : ""
        }`}
      >
        {/* Top brand bar — matches AdminHeader h-14 (56px) for seamless horizontal alignment */}
        <div
          className={`flex h-14 shrink-0 items-center border-b border-white/[0.08] ${
            isCompact ? "justify-center px-2" : "justify-between gap-2 px-3.5"
          }`}
        >
          <Link
            href="/admin"
            onClick={() => {
              if (isDrawer) setMobileOpen(false);
            }}
            onMouseEnter={isCompact ? (event) => showFloatingTooltip(event.currentTarget, "Isaiah Nail Bar · Overview") : undefined}
            onMouseLeave={isCompact ? () => setTooltip(null) : undefined}
            onFocus={isCompact ? (event) => showFloatingTooltip(event.currentTarget, "Isaiah Nail Bar · Overview") : undefined}
            onBlur={isCompact ? () => setTooltip(null) : undefined}
            aria-label={isCompact ? "Isaiah Nail Bar Admin Overview" : undefined}
            className={`flex min-w-0 items-center rounded-lg transition-opacity hover:opacity-90 ${
              isCompact ? "justify-center p-1" : "gap-2.5 py-1 pr-1"
            }`}
          >
            <BrandEmblem />
            {!isCompact && (
              <div className="min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-semibold tracking-tight text-white">
                  Isaiah Nail Bar
                </span>
                <span className="block truncate text-[10px] font-medium tracking-wide text-[#C8AE7D]/85">
                  Admin Console
                </span>
              </div>
            )}
          </Link>

          {!isCompact && !isDrawer && (
            <button
              type="button"
              onClick={() => setCompact(true)}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/[0.07] hover:text-white lg:inline-flex"
            >
              <CaretLeft size={15} weight="bold" />
            </button>
          )}

          {isDrawer && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/[0.08] hover:text-white active:bg-white/[0.12]"
            >
              <X size={18} weight="bold" />
            </button>
          )}
        </div>

        {/* Compact expand toggle — placed below h-14 bar so the rail header never crowds */}
        {isCompact && !isDrawer && (
          <div className="shrink-0 px-2 pt-2.5 pb-1">
            <button
              type="button"
              onClick={() => setCompact(false)}
              onMouseEnter={(event) => showFloatingTooltip(event.currentTarget, "Expand sidebar")}
              onMouseLeave={() => setTooltip(null)}
              onFocus={(event) => showFloatingTooltip(event.currentTarget, "Expand sidebar")}
              onBlur={() => setTooltip(null)}
              aria-label="Expand sidebar"
              className="mx-auto flex h-8 w-10 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-400 transition hover:border-white/[0.16] hover:bg-white/[0.08] hover:text-white"
            >
              <CaretRight size={14} weight="bold" />
            </button>
          </div>
        )}

        {/* Quick menu filter (expanded desktop + mobile/tablet drawer) */}
        {!isCompact && (
          <div className="shrink-0 px-3 pt-3 pb-1">
            <div className="relative flex items-center">
              <MagnifyingGlass size={14} className="pointer-events-none absolute left-2.5 text-zinc-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && searchQuery) {
                    event.stopPropagation();
                    setSearchQuery("");
                  }
                }}
                placeholder="Quick filter…"
                aria-label="Filter admin navigation"
                className="h-9 lg:h-8 w-full select-text rounded-lg border border-white/[0.08] bg-white/[0.04] pl-8 pr-7 text-base lg:text-xs text-zinc-100 placeholder:text-zinc-500 outline-none transition focus:border-[#B8975A]/50 focus:bg-white/[0.07]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear filter"
                  className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-zinc-400 hover:bg-white/[0.08] hover:text-white"
                >
                  <X size={11} weight="bold" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Scrollable Navigation */}
        <nav
          ref={!isDrawer ? scrollRef : undefined}
          onScroll={isCompact ? () => setTooltip(null) : undefined}
          aria-label="Admin navigation"
          className={`admin-sidebar-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain py-3 ${
            isCompact ? "space-y-2.5 px-2" : "space-y-4 px-3"
          }`}
        >
          {displayedGroups.length === 0 ? (
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-6 text-center">
              <p className="text-xs font-medium text-zinc-400">No pages match &ldquo;{searchQuery.trim()}&rdquo;</p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="mt-2 text-[11px] font-semibold text-[#E2C285] hover:underline"
              >
                Clear filter
              </button>
            </div>
          ) : (
            displayedGroups.map((group, groupIndex) => {
              const isCollapsed = isSearching ? false : !!collapsed[group.id];
              const groupBadgeTotal = getGroupBadgeTotal(group);
              const visibleItems = isCompact
                ? group.items.flatMap((item) => [item, ...(item.children ?? [])])
                : group.items;

              return (
                <div
                  key={group.id}
                  className={isCompact && groupIndex > 0 ? "border-t border-white/[0.07] pt-2.5" : ""}
                >
                  {!isCompact && (
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={!isCollapsed}
                      aria-controls={`${isDrawer ? "mobile" : "desktop"}-nav-${group.id}`}
                      className="mb-1 flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400 transition hover:bg-white/[0.04] hover:text-zinc-200"
                    >
                      <span className="truncate">{group.heading}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {isCollapsed && groupBadgeTotal > 0 && (
                          <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold tabular-nums leading-none text-rose-200">
                            {groupBadgeTotal > 99 ? "99+" : groupBadgeTotal}
                          </span>
                        )}
                        <CaretDown
                          size={12}
                          weight="bold"
                          className={`transition-transform duration-150 ${isCollapsed ? "-rotate-90" : ""}`}
                        />
                      </span>
                    </button>
                  )}

                  <ul
                    id={`${isDrawer ? "mobile" : "desktop"}-nav-${group.id}`}
                    hidden={!isCompact && isCollapsed}
                    className={isCompact ? "space-y-1" : "space-y-0.5"}
                  >
                    {visibleItems.map((item) => {
                      const isNestedCompactItem =
                        isCompact &&
                        group.items.some((parent) => parent.children?.some((child) => child.href === item.href));
                      return (
                        <li key={item.href}>
                          {renderItem(item, { isCompact, isDrawer, nested: isNestedCompactItem })}
                          {!isCompact && item.children && item.children.length > 0 && (
                            <ul className="ml-[18px] mt-0.5 space-y-0.5 border-l border-white/[0.09] pl-2.5">
                              {item.children.map((child) => (
                                <li key={child.href}>
                                  {renderItem(child, { isCompact: false, isDrawer, nested: true })}
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}
        </nav>

        {/* Footer */}
        <footer className="shrink-0 border-t border-white/[0.08] bg-[#0e0d10]/80">
          <div className={isCompact ? "px-2 pt-2" : "px-3 pt-2"}>
            <Link
              href="/"
              target="_blank"
              onClick={() => {
                if (isDrawer) setMobileOpen(false);
              }}
              onMouseEnter={isCompact ? (event) => showFloatingTooltip(event.currentTarget, "View live site") : undefined}
              onMouseLeave={isCompact ? () => setTooltip(null) : undefined}
              onFocus={isCompact ? (event) => showFloatingTooltip(event.currentTarget, "View live site") : undefined}
              onBlur={isCompact ? () => setTooltip(null) : undefined}
              aria-label={isCompact ? "View live site" : undefined}
              className={`flex items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-white ${
                isCompact
                  ? "mx-auto h-10 w-10 justify-center"
                  : isDrawer
                    ? "min-h-[40px] gap-2.5 px-2.5 py-2 text-[13px]"
                    : "gap-2.5 px-2.5 py-2 text-xs"
              }`}
            >
              <ArrowSquareOut size={16} className="shrink-0" />
              {!isCompact && <span>View live site</span>}
            </Link>
          </div>

          <div
            className={`mt-1.5 flex items-center border-t border-white/[0.06] ${
              isCompact ? "flex-col justify-center gap-2 px-2 py-2.5" : "gap-2.5 px-3 py-2.5"
            }`}
          >
            <div
              onMouseEnter={isCompact ? (event) => showFloatingTooltip(event.currentTarget, user?.name || "Admin", user?.email) : undefined}
              onMouseLeave={isCompact ? () => setTooltip(null) : undefined}
              className="relative shrink-0"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#B8975A]/15 text-xs font-semibold text-[#E8C98E] ring-1 ring-[#B8975A]/30">
                {user?.name?.charAt(0).toUpperCase() || "A"}
              </div>
              <span className="absolute -bottom-px -right-px h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#121114]" />
            </div>

            {!isCompact && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-white">{user?.name || "Admin"}</p>
                <p className="truncate text-[11px] text-zinc-400">{user?.email || "admin@isaiahnailbar.com"}</p>
              </div>
            )}

            <button
              type="button"
              onClick={handleLogout}
              onMouseEnter={isCompact ? (event) => showFloatingTooltip(event.currentTarget, "Sign out") : undefined}
              onMouseLeave={isCompact ? () => setTooltip(null) : undefined}
              onFocus={isCompact ? (event) => showFloatingTooltip(event.currentTarget, "Sign out") : undefined}
              onBlur={isCompact ? () => setTooltip(null) : undefined}
              title={!isCompact ? "Sign out" : undefined}
              aria-label="Sign out"
              className={`inline-flex shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300 ${
                isCompact ? "h-9 w-10" : isDrawer ? "h-9 w-9" : "h-8 w-8"
              }`}
            >
              <SignOut size={16} />
            </button>
          </div>
        </footer>
      </div>
    );
  };

  return (
    <>
      {/* Desktop persistent sidebar (lg and above) */}
      <aside
        className={`hidden h-full min-h-0 shrink-0 transition-[width] duration-200 ease-out lg:block ${
          compact ? "w-[72px]" : "w-[260px]"
        }`}
      >
        {renderInner({ isCompact: compact, isDrawer: false })}
      </aside>

      {/* Fixed tooltip for compact desktop rail — rendered outside overflow-y-auto nav so it is never clipped */}
      {compact && tooltip && (
        <div
          role="tooltip"
          style={{ top: tooltip.top, left: tooltip.left }}
          className="pointer-events-none fixed z-[80] hidden -translate-y-1/2 items-center gap-2 rounded-lg border border-white/10 bg-[#1B191E] px-2.5 py-1.5 text-xs font-medium text-white shadow-xl lg:flex"
        >
          <span className="whitespace-nowrap">{tooltip.label}</span>
          {tooltip.badgeText && (
            <span className="whitespace-nowrap rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
              {tooltip.badgeText}
            </span>
          )}
        </div>
      )}

      {/* Mobile & Tablet slide-over drawer (below lg) */}
      <div
        aria-hidden={!mobileOpen}
        onKeyDown={mobileOpen ? trapMobileFocus : undefined}
        className={`fixed inset-0 z-[60] lg:hidden transition-[opacity,visibility] duration-200 ${
          mobileOpen ? "visible opacity-100 pointer-events-auto" : "invisible opacity-0 pointer-events-none"
        }`}
      >
        <button
          type="button"
          tabIndex={mobileOpen ? 0 : -1}
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        />
        <aside
          ref={mobileDrawerRef}
          role="dialog"
          aria-modal={mobileOpen}
          aria-label="Admin navigation drawer"
          className={`relative h-full w-[300px] max-w-[85vw] shadow-2xl transition-transform duration-200 ease-out ${
            mobileOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {renderInner({ isCompact: false, isDrawer: true })}
        </aside>
      </div>
    </>
  );
}
