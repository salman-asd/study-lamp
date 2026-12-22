import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, IBM_Plex_Mono, Noto_Sans_Bengali } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { AiLanguageProvider } from "@/components/ai/AiLanguageProvider";
import { GeneralPrefsProvider } from "@/components/settings/GeneralPrefsProvider";
import { AllVideosProvider } from "@/components/video/AllVideosProvider";
import { PlanProvider } from "@/components/plan/PlanProvider";
import { TourProvider } from "@/components/tour/TourProvider";
import { ShortcutsProvider } from "@/components/shortcuts/ShortcutsProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ConfirmProvider } from "@/components/ui/confirm-provider";
import { Toaster } from "sonner";
import { ScrollbarHover } from "@/components/layout/ScrollbarHover";
import { PwaManager } from "@/components/pwa/PwaManager";
import { DraftSyncManager } from "@/components/notes/DraftSyncManager";
import { OfflineNotesManager } from "@/components/notes/OfflineNotesManager";

const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-study-display", display: "swap" });
const inter = Inter({ subsets: ["latin"], variable: "--font-study-sans", display: "swap" });
// Bengali glyphs: Inter has none, so Bangla AI output would fall back to an arbitrary system font.
const notoSansBengali = Noto_Sans_Bengali({ subsets: ["bengali", "latin"], variable: "--font-bn", display: "swap" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-study-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Study Lamp — Learning Video Organizer",
  description: "Organize, watch, and track progress across your learning video library.",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/icons/apple-touch-icon.v2.png",
  },
  appleWebApp: {
    capable: true,
    title: "Study Lamp",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#203d30" },
    { media: "(prefers-color-scheme: dark)", color: "#78a88f" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${fraunces.variable} ${inter.variable} ${notoSansBengali.variable} ${plexMono.variable} font-sans`}
        suppressHydrationWarning
      >
        <ScrollbarHover />
        <PwaManager />
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <TooltipProvider delayDuration={250} skipDelayDuration={120}>
            <ConfirmProvider>
              <AuthProvider>
                <DraftSyncManager />
                <OfflineNotesManager />
                <AiLanguageProvider>
                  <GeneralPrefsProvider>
                    <PlanProvider>
                      <AllVideosProvider>
                        <TourProvider>
                          <ShortcutsProvider>
                            {children}
                          </ShortcutsProvider>
                          <Toaster richColors position="top-right" />
                        </TourProvider>
                      </AllVideosProvider>
                    </PlanProvider>
                  </GeneralPrefsProvider>
                </AiLanguageProvider>
              </AuthProvider>
            </ConfirmProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
