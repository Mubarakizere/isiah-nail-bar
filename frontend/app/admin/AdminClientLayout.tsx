"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import AdminSidebar from "@/components/admin/AdminSidebar";
import SanctuaryLoader from "@/components/ui/SanctuaryLoader";
import { useAuth } from "@/lib/auth-context";
import { AdminContext } from "@/lib/admin-context";

export default function AdminClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const mobileMenuButton = useRef<HTMLButtonElement | null>(null);
  const wasMobileSidebarOpen = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted && !loading) {
      const isAdmin = user && (user.role?.toLowerCase() === "admin" || user.role?.toLowerCase() === "administrator" || user.id === 1);
      if (!isAdmin) {
        router.push("/login?redirect=/admin");
      }
    }
  }, [mounted, user, loading, router]);

  useEffect(() => {
    if (wasMobileSidebarOpen.current && !mobileOpen) {
      window.requestAnimationFrame(() => mobileMenuButton.current?.focus());
    }
    wasMobileSidebarOpen.current = mobileOpen;
  }, [mobileOpen]);

  if (!mounted) {
    return (
      <SanctuaryLoader
        variant="page"
        tone="admin"
        fullScreen
        eyebrow="Admin Sanctuary Console"
        title="Opening admin console"
        subtitle="Verifying session permissions…"
      />
    );
  }

  return (
    <AdminContext.Provider
      value={{
        onOpenMobileSidebar: () => setMobileOpen(true),
        mobileSidebarOpen: mobileOpen,
        setMobileMenuButton: (button) => {
          mobileMenuButton.current = button;
        },
      }}
    >
      <div className="admin-console font-sans h-[100dvh] w-full flex overflow-hidden bg-gray-50 text-gray-900 antialiased">
        {/* Sidebar */}
        <AdminSidebar
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
        />

        {/* Main content — scrollable */}
        <main className="flex-1 flex flex-col overflow-y-auto overflow-x-clip min-w-0 min-h-0">
          {loading ? (
            <div className="flex-1 flex items-center justify-center">
              <SanctuaryLoader
                variant="section"
                tone="admin"
                eyebrow="Admin Sanctuary Console"
                title="Authenticating session"
                subtitle="Loading salon management tools…"
              />
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </AdminContext.Provider>
  );
}
