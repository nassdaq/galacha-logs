import TopNav from "@/components/TopNav";
import DocsSidebar from "@/components/DocsSidebar";
import CopyForLLM from "@/components/CopyForLLM";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <TopNav />
      <div className="max-w-7xl mx-auto px-4 md:px-6 flex gap-8 pt-[56px]">
        <DocsSidebar />
        <main className="flex-1 min-w-0 py-6 md:py-10 max-w-full lg:max-w-3xl">
          <div className="flex justify-end mb-4 md:mb-5">
            <CopyForLLM />
          </div>
          <article className="mdx animate-fade-in">{children}</article>
        </main>
      </div>
    </div>
  );
}
