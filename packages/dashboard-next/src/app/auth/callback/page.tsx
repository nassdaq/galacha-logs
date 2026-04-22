"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { setToken, setUser } from "@/lib/auth";
import { trackSignupOnce } from "@/lib/velkor";

function CallbackHandler() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState("");

  useEffect(() => {
    const token = params.get("token");
    const userId = params.get("user_id");
    const email = params.get("email");
    const name = params.get("name") || undefined;
    const avatarUrl = params.get("avatar_url") || undefined;

    if (!token || !userId || !email) {
      setError("Authentication failed — missing data from GitHub.");
      return;
    }

    // Store auth
    setToken(token);
    setUser({ user_id: userId, email, name, avatar_url: avatarUrl });

    // Affiliate attribution — fires only on first-ever sign-in from this
    // browser; returning logins are ignored. The velkor.js script reads
    // the first-party cookie set when they clicked the creator's link and
    // posts the signup event to api.sarufiy.site.
    trackSignupOnce({ user_id: userId, email, name });

    // Go to projects
    router.replace("/projects");
  }, [params, router]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: "var(--t-surface-0)" }}>
        <div className="w-full max-w-md text-center">
          <p className="text-danger mb-4">{error}</p>
          <a href="/login" className="text-glow hover:underline text-sm">Try again</a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: "var(--t-surface-0)" }}>
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-glow border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-dim text-sm">Signing you in...</p>
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: "var(--t-surface-0)" }}>
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-glow border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-dim text-sm">Signing you in...</p>
        </div>
      </div>
    }>
      <CallbackHandler />
    </Suspense>
  );
}
