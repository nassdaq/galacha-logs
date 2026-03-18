export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: "var(--t-surface-0)" }}>
      <div className="w-full max-w-md">
        <div className="text-center mb-10">
          <h1 className="text-3xl font-bold tracking-tight" style={{ fontFamily: "Montserrat" }}>
            <span style={{ color: "var(--t-text)" }}>Galacha</span>{" "}
            <span style={{ color: "var(--t-text-muted)" }}>Logs</span>
          </h1>
          <p className="text-sm mt-2" style={{ color: "var(--t-text-muted)" }}>Session replay for developers</p>
        </div>
        <div className="rounded-xl p-6" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
          {children}
        </div>
      </div>
    </div>
  );
}
