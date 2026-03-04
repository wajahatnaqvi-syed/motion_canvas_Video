import type { Metadata } from "next";
import "./globals.css";
import ThemeProvider from "@/components/ThemeProvider";
import ThemeToggle from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "AI Video Generator — Create Cinematic Videos from Any Topic",
  description:
    "Enter any topic and watch AI create a stunning animated video. Powered by Gemini AI, ComfyUI, and Motion Canvas.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen antialiased bg-grain t-bg" suppressHydrationWarning>
        <ThemeProvider>
          {/* Ambient background glow (dark mode only) */}
          <div className="fixed inset-0 pointer-events-none overflow-hidden theme-glow">
            <div className="absolute -top-40 -left-40 w-96 h-96 bg-gold/[0.03] rounded-full blur-3xl" />
            <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-gold/[0.02] rounded-full blur-3xl" />
          </div>

          {/* Header */}
          <header className="sticky top-0 z-50 border-b t-border t-bg-card/70 backdrop-blur-xl">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
              <a href="/" className="flex items-center gap-3 group">
                <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-gold/20 to-gold/5 text-gold group-hover:from-gold/30 group-hover:to-gold/10 transition-all duration-300">
                  <svg className="h-4.5 w-4.5" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M2 6a2 2 0 012-2h6a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zm12.553 1.106A1 1 0 0014 8v4a1 1 0 00.553.894l2 1A1 1 0 0018 13V7a1 1 0 00-1.447-.894l-2 1z" />
                  </svg>
                  <div className="absolute inset-0 rounded-xl bg-gold/10 blur-md opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                </div>
                <div>
                  <span className="text-sm font-bold t-text-heading tracking-tight">
                    AI Video Generator
                  </span>
                  <span className="hidden sm:block text-[10px] t-text-dim -mt-0.5">
                    Topic → AI → Video
                  </span>
                </div>
              </a>

              <div className="flex items-center gap-3">
                <div className="hidden sm:flex items-center gap-1.5 rounded-full t-bg-surface/80 px-3 py-1.5 border t-border">
                  <div className="h-1.5 w-1.5 rounded-full bg-green-500 animate-pulse" />
                  <span className="text-[10px] t-text-faint font-medium">Pipeline Ready</span>
                </div>
                <ThemeToggle />
              </div>
            </div>
          </header>

          {/* Main content */}
          <main className="relative mx-auto max-w-6xl px-6 py-8">{children}</main>

          {/* Footer */}
          <footer className="relative border-t t-border py-8">
            <div className="mx-auto max-w-6xl px-6">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-6">
                  {["Gemini AI", "ComfyUI", "Motion Canvas", "FFmpeg"].map((tech) => (
                    <span key={tech} className="text-[10px] uppercase tracking-widest t-text-dim hover:text-gold/50 transition-colors cursor-default">
                      {tech}
                    </span>
                  ))}
                </div>
                <span className="text-[10px] t-text-dim">
                  Powered by AI &middot; Built with Next.js + FastAPI
                </span>
              </div>
            </div>
          </footer>
        </ThemeProvider>
      </body>
    </html>
  );
}
