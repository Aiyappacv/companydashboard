"use client";

import * as React from "react";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { DashboardProvider } from "@/components/providers/dashboard-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <TooltipProvider delay={220}>
        <DashboardProvider>
          {children}
          <Toaster
            position="bottom-right"
            closeButton
            toastOptions={{
              classNames: {
                toast:
                  "neu-panel !rounded-xl !border-border !bg-popover !text-popover-foreground",
                description: "!text-muted-foreground",
              },
            }}
          />
        </DashboardProvider>
      </TooltipProvider>
    </ThemeProvider>
  );
}
