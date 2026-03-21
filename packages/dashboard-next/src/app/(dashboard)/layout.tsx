import Sidebar from "@/components/Sidebar";
import AuthGuard from "@/components/AuthGuard";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <div className="flex min-h-screen lg:h-screen lg:overflow-hidden">
        <Sidebar />
        {/* Mobile/tablet: page scrolls naturally. Desktop (lg+): fixed viewport, cards scroll inside */}
        <main
          className="flex-1 ml-0 md:ml-[72px] pb-20 md:pb-6 lg:pb-8 p-4 md:p-6 lg:py-8 lg:px-10 flex flex-col lg:overflow-y-auto"
          style={{ backgroundColor: "var(--t-surface-0)" }}
        >
          {children}
        </main>
      </div>
    </AuthGuard>
  );
}
