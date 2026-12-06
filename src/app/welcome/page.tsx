import type { Metadata, Viewport } from "next";
import { Instrument_Serif } from "next/font/google";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Hero3D } from "@/components/landing/Hero3D";
import { SignInButton } from "@/components/landing/SignInButton";
import "./landing.css";

// Public landing page. proxy.ts shows it at "/" to signed-out visitors; signed-in visitors get the app.

const serif = Instrument_Serif({ weight: "400", style: ["normal", "italic"], subsets: ["latin"], variable: "--font-serif" });

export const metadata: Metadata = {
  metadataBase: new URL("https://www.nityaumat.com"),
  title: "Nitya Umat · Life OS",
  description: "Nitya Umat's personal operating system. Every inbox, calendar, workout and payment flows into one assistant that plans the day.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Nitya Umat · Life OS",
    description: "Everything I run, in one quiet place.",
    url: "/",
    siteName: "Nitya Umat",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "Nitya Umat · Life OS", description: "Everything I run, in one quiet place." },
};

export const viewport: Viewport = { themeColor: "#050505" };

const SOURCES = ["Gmail", "Outlook", "Calendar", "Slack", "ClickUp", "Whoop", "Bank", "Books"];
const OUTPUTS = ["Today", "Tasks", "Drafts"];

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
              <p className="mb-4 text-sm tracking-[0.18em] text-white/55 uppercase">Life OS</p>
              <h1 className="text-[clamp(2.6rem,9vw,5.6rem)] leading-[0.98] font-semibold tracking-[-0.035em]">
                Everything I run, in one <em className="font-serif font-normal text-[#ffc98a] italic">quiet</em> place.
              </h1>
              <p className="mt-5 max-w-md text-[17px] leading-relaxed text-white/65">
                Every inbox, calendar, workout and payment flows into one assistant. It sorts what matters, drafts the replies and guards the hour for the gym.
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
        <section id="how" className="relative py-24 min-[1024px]:py-36">
          <div className="wrap">
            <h2 className="max-w-3xl text-[clamp(2rem,5.5vw,3.6rem)] leading-[1.02] font-semibold tracking-[-0.03em]">
              Every inbox in. <span className="text-white/45">One list out.</span>
            </h2>
            <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-white/60">
              Mail from eight accounts, every calendar, chat, projects, recovery and money arrive on their own. Life OS reads each one, pulls out the asks and ranks them across everything.
            </p>

            <div className="flow mt-14 grid items-center gap-6 min-[1024px]:mt-20 min-[1024px]:grid-cols-[1fr_auto_auto_auto_1fr] min-[1024px]:gap-0">
              <ul className="flex flex-wrap justify-center gap-2 min-[1024px]:justify-end" aria-label="Sources">
                {SOURCES.map((s, i) => (
                  <li key={s} className="chip-in rounded-full bg-white/[0.06] px-4 py-2 text-sm text-white/80 ring-1 ring-white/10" style={{ "--i": i } as React.CSSProperties}>
                    {s}
                  </li>
                ))}
              </ul>
              <div className="connector" aria-hidden="true" />
              <div className="core mx-auto grid size-28 place-items-center rounded-[28px] bg-gradient-to-b from-[#1c1c1c] to-[#0c0c0c] ring-1 ring-white/15">
                <Logo size={52} className="text-[#f3efe7]" />
              </div>
              <div className="connector" aria-hidden="true" style={{ "--delay": "0.9s" } as React.CSSProperties} />
              <ul className="flex flex-wrap justify-center gap-2 min-[1024px]:flex-col min-[1024px]:items-start" aria-label="What you get">
                {OUTPUTS.map((s) => (
                  <li key={s} className="rounded-full bg-[#ffb35c]/12 px-4 py-2 text-sm font-medium text-[#ffc98a] ring-1 ring-[#ffb35c]/30">
                    {s}
                  </li>
                ))}
              </ul>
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

        {/* Voice */}
        <section className="relative py-24 min-[1024px]:py-36">
          <div className="wrap grid items-center gap-14 min-[1024px]:grid-cols-2 min-[1024px]:gap-20">
            <div className="order-2 grid gap-3 min-[1024px]:order-1">
              <div className="bubble-in ml-auto max-w-[85%] rounded-3xl rounded-br-md bg-[#f3efe7] px-5 py-3.5 text-[15px] text-black" style={{ "--i": 0 } as React.CSSProperties}>
                Push my four o&apos;clock to tomorrow and let them know.
              </div>
              <div className="bubble-in max-w-[85%] rounded-3xl rounded-bl-md bg-white/[0.07] px-5 py-3.5 text-[15px] text-white/85 ring-1 ring-white/10" style={{ "--i": 1 } as React.CSSProperties}>
                Moved to Tuesday, 4 pm. Your gym block stays at 7. A note to them is drafted and waiting for your OK.
              </div>
              <div className="mt-4 flex items-center gap-4 rounded-full bg-white/[0.05] p-2 pr-6 ring-1 ring-white/10">
                <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[#ff6b5a]">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="black" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <rect x="9" y="3" width="6" height="12" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                  </svg>
                </span>
                <div className="wave flex h-8 flex-1 items-center gap-[3px]" aria-hidden="true">
                  {Array.from({ length: 28 }, (_, i) => (
                    <span key={i} style={{ "--i": i } as React.CSSProperties} />
                  ))}
                </div>
              </div>
            </div>
            <div className="order-1 min-[1024px]:order-2">
              <h2 className="text-[clamp(2rem,5.5vw,3.6rem)] leading-[1.02] font-semibold tracking-[-0.03em]">
                Say it. <span className="text-white/45">It&apos;s handled.</span>
              </h2>
              <p className="mt-5 max-w-md text-[17px] leading-relaxed text-white/60">
                Tap to talk or type. Meals, a new task, a rescheduled call, a quick question about last month&apos;s spend. Life OS knows the context and answers in a line.
              </p>
            </div>
          </div>
        </section>

        {/* Close */}
        <section className="relative overflow-hidden py-28 min-[1024px]:py-40">
          <div className="close-glow absolute inset-0 -z-0" aria-hidden="true" />
          <div className="wrap relative text-center">
            <Logo size={64} className="mx-auto text-[#f3efe7]" />
            <h2 className="mx-auto mt-8 max-w-3xl text-[clamp(2.2rem,7vw,5rem)] leading-[1] font-semibold tracking-[-0.035em]">
              Private <em className="font-serif font-normal text-[#ffc98a] italic">by design.</em>
            </h2>
            <p className="mx-auto mt-5 max-w-md text-[17px] leading-relaxed text-white/60">
              One owner, one sign-in. No passwords or ID numbers are ever stored, only where they&apos;re kept.
            </p>
            <div className="mt-9 flex justify-center">
              <SignInButton className={primary}>Sign in to Life OS</SignInButton>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10">
        <div className="wrap flex flex-col gap-2 py-8 text-sm text-white/45 min-[640px]:flex-row min-[640px]:justify-between">
          <span>© 2026 Nitya Umat</span>
          <span>nityaumat.com</span>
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
