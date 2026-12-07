"use client";
import { useEffect } from "react";

// Montar uma vez no app/layout.tsx: <RegisterSW />
export function RegisterSW() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(console.error);
  }, []);
  return null;
}
