import type { ReactNode } from "react";

import type { Metadata } from "next";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { APP_CONFIG } from "@/config/app-config";
import { fontVars } from "@/lib/fonts/registry";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { ThemeBootScript } from "@/scripts/theme-boot";
import { PreferencesStoreProvider } from "@/stores/preferences/preferences-provider";

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import "./globals.css";

export const metadata: Metadata = {
  title: APP_CONFIG.meta.title,
  description: APP_CONFIG.meta.description,
};

// The design layer is served from /public under fixed names, so browsers can keep an old copy after a rebuild. A hash of
// each file's content in its URL (computed at build time) makes every changed stylesheet a new URL.
function aecCss(file: string): string {
  try {
    const hash = createHash("sha1")
      .update(readFileSync(path.join(process.cwd(), "public/aec/css", file)))
      .digest("hex")
      .slice(0, 10);
    return `/aec/css/${file}?v=${hash}`;
  } catch {
    return `/aec/css/${file}`;
  }
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { theme_mode, theme_preset, content_layout, navbar_style, sidebar_variant, sidebar_collapsible, font } =
    PREFERENCE_DEFAULTS;
  return (
    <html
      lang="en"
      data-theme-mode={theme_mode}
      data-theme-preset={theme_preset}
      data-era="savage"
      data-mode="dark"
      data-content-layout={content_layout}
      data-navbar-style={navbar_style}
      data-sidebar-variant={sidebar_variant}
      data-sidebar-collapsible={sidebar_collapsible}
      data-font={font}
      suppressHydrationWarning
    >
      <head>
        {/* Applies theme and layout preferences on load to avoid flicker and unnecessary server rerenders. */}
        <ThemeBootScript />
        {/* æ-CONSOLE design layer (era tokens + core + console screens), served from /public/aec */}
        <link rel="stylesheet" href={aecCss("tokens.css")} />
        <link rel="stylesheet" href={aecCss("aespa-core.css")} />
        <link rel="stylesheet" href={aecCss("console.css")} />
        <link rel="stylesheet" href={aecCss("shell.css")} />
        {/* Savage after dark: the app's own theme and parts mapped onto the era roles; loaded last */}
        <link rel="stylesheet" href={aecCss("savage-after-dark.css")} />
      </head>
      <body className={`${fontVars} min-h-screen antialiased`}>
        <TooltipProvider>
          <PreferencesStoreProvider
            themeMode={theme_mode}
            themePreset={theme_preset}
            contentLayout={content_layout}
            navbarStyle={navbar_style}
            font={font}
          >
            {children}
            <Toaster />
          </PreferencesStoreProvider>
        </TooltipProvider>
      </body>
    </html>
  );
}
