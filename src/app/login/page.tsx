import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { SignInForm } from "@/components/SignInForm";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = { title: `Sign in · ${APP_NAME}` };
export const viewport: Viewport = { themeColor: "#050505" };

export default function LoginPage() {
  return (
    <main className="min-h-dvh bg-[#050505] text-white">
      <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
        <Link href="/" aria-label="Back to the home page" className="w-fit">
          <Logo size={48} className="text-[#f3efe7]" />
        </Link>
        <div>
          <h1 className="text-2xl font-semibold">Sign in to {APP_NAME}</h1>
          <p className="mt-1 text-sm text-white/60">Private to Nitya. We&apos;ll email you a one-time link.</p>
        </div>
        <SignInForm autoFocus />
      </div>
    </main>
  );
}
