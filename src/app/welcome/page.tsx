import type { Metadata, Viewport } from "next";
import { Instrument_Serif } from "next/font/google";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Hero3D } from "@/components/landing/Hero3D";
import { SignInButton } from "@/components/landing/SignInButton";
import { FlowDiagram } from "@/components/landing/FlowDiagram";
import "./landing.css";
import { APP_NAME, ASSISTANT } from "@/lib/brand";

// Public landing page. proxy.ts shows it at "/" to signed-out visitors; signed-in visitors get the app.

const serif = Instrument_Serif({ weight: "400", style: ["normal", "italic"], subsets: ["latin"], variable: "--font-serif" });

export const metadata: Metadata = {
  metadataBase: new URL("https://www.nityaumat.com"),
  title: `Nitya Umat · ${APP_NAME}`,
  description: `Nitya Umat's personal assistant, ${ASSISTANT}. Every inbox, calendar, workout and payment flows to her, and she plans the day.`,
  alternates: { canonical: "/" },
  openGraph: {
    title: `Nitya Umat · ${APP_NAME}`,
    description: "Everything I run, in one quiet place.",
    url: "/",
    siteName: "Nitya Umat",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: `Nitya Umat · ${APP_NAME}`, description: "Everything I run, in one quiet place." },
};

export const viewport: Viewport = { themeColor: "#050505" };

const pill =
  "inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[15px] font-medium transition duration-200 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98]";
const primary = `${pill} bg-[#f3efe7] text-black hover:bg-white`;
const ghost = `${pill} text-white ring-1 ring-white/20 hover:bg-white/10`;

export default function Landing() {
  return (
    <div className={`landing ${serif.variable} bg-[#050505] text-white`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-black">
        Skip to content
      </a>

      <header className="absolute inset-x-0 top-0 z-20">
        <div className="wrap flex h-20 items-center justify-between pt-[env(safe-area-inset-top)]">
          <Link href="/" className="flex items-center gap-2.5 text-[15px] font-medium tracking-wide" aria-label="Nitya Umat, home">
            <Logo size={26} className="text-[#f3efe7]" />
            <span>Nitya Umat</span>
          </Link>
          <SignInButton className="h-11 rounded-full bg-white/10 px-5 text-sm font-medium ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20 active:scale-[0.97]">
            Sign in
          </SignInButton>
        </div>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="hero relative isolate flex min-h-svh overflow-hidden">
          <div className="hero-ground absolute inset-0 -z-10" aria-hidden="true" />
          <Hero3D />
          <div className="wrap relative z-10 flex w-full flex-col justify-end pt-24 pb-[max(2.5rem,env(safe-area-inset-bottom))] min-[1024px]:justify-center min-[1024px]:pb-0">
            <div className="enter max-w-xl">
              <p className="mb-4 text-sm tracking-[0.18em] text-white/55 uppercase">{APP_NAME} · Meet {ASSISTANT}</p>
              <h1 className="text-[clamp(2.6rem,9vw,5.6rem)] leading-[0.98] font-semibold tracking-[-0.035em]">
                Everything I run, in one <em className="font-serif font-normal text-[#ffc98a] italic">quiet</em> place.
              </h1>
              <p className="mt-5 max-w-md text-[17px] leading-relaxed text-white/65">
                Every inbox, calendar, workout and payment flows to {ASSISTANT}. She sorts what matters, drafts the replies and guards the hour for the gym.
              </p>
              <div className="mt-8 flex flex-col gap-3 min-[480px]:flex-row">
                <SignInButton className={primary}>Sign in</SignInButton>
                <a href="#how" className={ghost}>
                  See how it works
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Flow */}
        <section id="how" className="relative py-24 min-[1024px]:py-32">
          <div className="wrap">
            <div className="mx-auto max-w-3xl text-center">
              <h2 className="text-[clamp(2.2rem,6vw,4.2rem)] leading-[1] font-semibold tracking-[-0.035em]">
                <span className="whitespace-nowrap">Every inbox in.</span> <span className="whitespace-nowrap text-white/45">One list out.</span>
              </h2>
              <p className="mx-auto mt-5 max-w-xl text-[17px] leading-relaxed text-white/60">
                Mail, calendars, chat, projects, recovery, money and renewals all arrive on their own. {ASSISTANT} reads each one, pulls out what needs me and ranks it across everything.
              </p>
            </div>
            <div className="mt-14 min-[1024px]:mt-20">
              <FlowDiagram />
            </div>
          </div>
        </section>

        {/* Today */}
        <section className="relative overflow-hidden py-24 min-[1024px]:py-36">
          <div className="wrap grid items-center gap-14 min-[1024px]:grid-cols-2 min-[1024px]:gap-20">
            <div>
              <h2 className="text-[clamp(2rem,5.5vw,3.6rem)] leading-[1.02] font-semibold tracking-[-0.03em]">
                A day that&apos;s <em className="font-serif font-normal text-[#ffc98a] italic">already</em> planned.
              </h2>
              <ul className="mt-8 grid gap-5 text-[17px] leading-relaxed text-white/65">
                <li className="flex gap-3">
                  <Dot className="bg-[#ffb35c]" /> The three things that matter most, ranked across every business.
                </li>
                <li className="flex gap-3">
                  <Dot className="bg-[#4fd1c5]" /> Replies drafted from the right account. One tap to approve.
                </li>
                <li className="flex gap-3">
                  <Dot className="bg-[#ff6b5a]" /> The workout block moves when the day shifts. It never gets dropped.
                </li>
              </ul>
            </div>
            <div className="phone-stage mx-auto w-full max-w-[340px]">
              <div className="phone rounded-[44px] bg-[#0d0d0d] p-3 ring-1 ring-white/12">
                <div className="rounded-[34px] bg-[#f6f4ef] p-5 text-[#111]">
                  <div className="flex items-center justify-between text-xs text-black/50">
                    <span className="flex items-center gap-1.5 font-semibold tracking-wide">
                      <Logo size={14} className="text-black" /> LIFE OS
                    </span>
                    <span>Recovery 82%</span>
                  </div>
                  <p className="mt-4 text-xl font-semibold">Monday, 7 December</p>
                  <div className="mt-4 grid gap-2">
                    <Row time="07:00" title="Strength, 60 min" tag="Moved" tagClass="bg-[#ff6b5a]/15 text-[#c2412f]" />
                    <Row time="10:30" title="Product review" />
                    <Row time="15:00" title="Client call" />
                  </div>
                  <p className="mt-5 text-xs font-semibold tracking-wide text-black/45">TOP 3</p>
                  <div className="mt-2 grid gap-2">
                    <Task colour="#ffb35c" text="Send proposal before Friday" />
                    <Task colour="#4fd1c5" text="Approve March invoices" />
                    <Task colour="#7fb3ff" text="Reply to the design brief" />
                  </div>
                  <div className="draft mt-4 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
                    <p className="text-xs text-black/45">Draft reply · from the account it came to</p>
                    <p className="mt-1 text-sm">Thanks, Thursday works. I&apos;ll send the deck tonight.</p>
                    <div className="mt-3 flex gap-2">
                      <span className="approve rounded-full bg-black px-3 py-1.5 text-xs font-medium text-white">Approve</span>
                      <span className="rounded-full px-3 py-1.5 text-xs text-black/55 ring-1 ring-black/10">Edit</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

      </main>

      <footer className="border-t border-white/10">
        <div className="wrap flex flex-col gap-6 py-10 min-[640px]:flex-row min-[640px]:items-center min-[640px]:justify-between">
          <span className="flex items-center gap-2.5 text-sm text-white/50">
            <Logo size={20} className="text-[#f3efe7]" />© 2026 Nitya Umat
          </span>
          <nav aria-label="Legal" className="flex gap-6 text-sm text-white/50">
            <Link href="/privacy" className="py-3 underline-offset-4 hover:text-white hover:underline">Privacy</Link>
            <Link href="/terms" className="py-3 underline-offset-4 hover:text-white hover:underline">Terms</Link>
          </nav>
          <SignInButton className={ghost}>Sign in</SignInButton>
        </div>
      </footer>
    </div>
  );
}

function Dot({ className }: { className: string }) {
  return <span className={`mt-[0.6em] size-2 shrink-0 rounded-full ${className}`} aria-hidden="true" />;
}

function Row({ time, title, tag, tagClass }: { time: string; title: string; tag?: string; tagClass?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 ring-1 ring-black/5">
      <span className="w-11 text-xs text-black/45 tabular-nums">{time}</span>
      <span className="flex-1 text-sm">{title}</span>
      {tag && <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tagClass}`}>{tag}</span>}
    </div>
  );
}

function Task({ colour, text }: { colour: string; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 ring-1 ring-black/5">
      <span className="size-4 rounded-full ring-2" style={{ boxShadow: `inset 0 0 0 2px ${colour}` }} aria-hidden="true" />
      <span className="text-sm">{text}</span>
    </div>
  );
}
