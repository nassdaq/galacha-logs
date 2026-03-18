import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import LandingPage from "./(marketing)/landing/page";

export default async function Home() {
  const cookieStore = await cookies();
  const token = cookieStore.get("galacha_token")?.value;

  // Authenticated users go straight to dashboard
  if (token) {
    redirect("/dashboard");
  }

  // Public visitors see the landing page
  return <LandingPage />;
}
