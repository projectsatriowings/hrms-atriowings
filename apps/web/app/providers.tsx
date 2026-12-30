"use client";

import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { ToastProvider } from "@/components/ui/Toast";
import { KeyboardManager } from "@/components/ui/KeyboardManager";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ToastProvider>
          <KeyboardManager />
          {children}
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
