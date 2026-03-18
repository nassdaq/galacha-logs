"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { setToken, setUser } from "@/lib/auth";

function CallbackHandler() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState("");

  useEffect(() => {
    const token = params.get("token");
    const userId = params.get("user_id");
    const email = params.get("email");

    if (!token || !userId || !email) {
      setError("Authentication failed — missing data from GitHub.");
      return;
    }

    // Store auth
    setToken(token);
    setUser({ user_id: userId, email });

    // Go to dashboard
    router.replace("/dashboard");
  }, [params, router]);

  if (error) {
    return (
      <div className="animate-fade-in text-center">
        <p className="text-danger mb-4">{error}</p>
        <a href="/login" className="text-glow hover:underline text-sm">Try again</a>
      </div>
    );
  }

  return (
    <div className="animate-fade-in text-center">
      <div className="w-8 h-8 border-2 border-glow border-t-transparent rounded-full animate-spin mx-auto mb-4" />
      <p className="text-dim text-sm">Signing you in...</p>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-glow border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-dim text-sm">Signing you in...</p>
      </div>
    }>
      <CallbackHandler />
    </Suspense>
  );
}
