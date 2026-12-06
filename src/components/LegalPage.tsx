import { Logo } from "@/components/Logo";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12 text-[15px] leading-relaxed">
      <Logo size={36} />
      <h1 className="mt-6 text-2xl font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">Last updated {updated}</p>
      <div className="mt-8 space-y-4 [&_h2]:mt-8 [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">{children}</div>
    </main>
  );
}
