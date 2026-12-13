import { Bell, CalendarCheck, Receipt, Trophy } from 'lucide-react';
import { Link } from 'react-router';
import { InstallGuide } from './InstallGuide';
import { PublicFrame } from './PublicFrame';
import { usePublicInstitute } from './usePublicInstitute';

/** Decorative preview of the family home screen. Sample figures only. */
function PhonePreview() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[19rem] rotate-[2deg] select-none">
      <div className="absolute -inset-4 -z-10 rounded-[2.5rem] bg-marigold-200/60 blur-2xl" />
      <div className="rounded-[2.2rem] border-[7px] border-navy-900 bg-paper p-4 shadow-(--shadow-pop)">
        <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-navy-900/80" />
        <p className="eyebrow">Fees</p>
        <p className="font-display text-xl font-black text-navy-900">
          Paid through <span className="highlight">Oct 2026</span>
        </p>
        <div className="ruled mt-3 rounded-2xl border border-line p-3 pl-10 text-sm">
          <div className="flex justify-between py-1">
            <span className="text-ink-soft">Nov 2026</span>
            <span className="num font-bold text-pen-600">₹ 1,500 due</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-ink-soft">Oct 2026</span>
            <span className="stamp stamp-good !text-[0.65rem]">Paid</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-ink-soft">Sep 2026</span>
            <span className="stamp stamp-good !text-[0.65rem]">Paid</span>
          </div>
        </div>
        <p className="eyebrow mt-4">Attendance this month</p>
        <div className="mt-2 flex gap-1.5">
          {[
            'bg-leaf-500',
            'bg-leaf-500',
            'bg-leaf-500',
            'bg-pen-500',
            'bg-leaf-500',
            'bg-leaf-500',
            'bg-line-strong',
          ].map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static decoration
            <span key={i} className={`h-7 flex-1 rounded-md ${c}`} />
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-navy-900 p-3 text-white">
          <Trophy size={18} className="text-marigold-300" />
          <div className="text-xs leading-tight">
            <p className="font-bold">Unit Test 3 · Maths</p>
            <p className="text-white/70">42 / 50 · Rank 3</p>
          </div>
        </div>
      </div>
    </div>
  );
}

const FEATURES = [
  {
    icon: Receipt,
    title: 'Fees, no guesswork',
    body: 'See what is paid, what is due and the month fees are paid through. Every payment gets a numbered receipt you can download or share.',
  },
  {
    icon: CalendarCheck,
    title: 'Attendance, same day',
    body: 'Present or absent is marked in class and visible to the family straight away — with the month at a glance.',
  },
  {
    icon: Trophy,
    title: 'Results & rank',
    body: 'Marks per subject, percentage and class rank after every test, so progress is easy to follow.',
  },
  {
    icon: Bell,
    title: 'Notices that reach you',
    body: 'Holidays, exam dates and fee reminders arrive on your phone as notifications.',
  },
];

export default function LandingPage() {
  const { name, tagline } = usePublicInstitute();
  return (
    <PublicFrame wide>
      <section className="grid items-center gap-10 py-8 md:grid-cols-[1.15fr_0.85fr] md:py-14">
        <div className="rise">
          <p className="eyebrow">{name}</p>
          <h1 className="mt-3 font-display text-[2.6rem] font-black leading-[1.05] text-navy-900 sm:text-6xl">
            Fees, attendance and results — <span className="highlight">in your pocket</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-ink-soft">
            {tagline ??
              'One login for the student and parents. Open it on your phone any time to see where things stand.'}
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/login" className="btn btn-primary btn-lg">
              Sign in
            </Link>
            <a href="#install" className="btn btn-secondary btn-lg">
              Install the app
            </a>
          </div>
          <p className="mt-4 text-sm text-ink-faint">
            Your admission number and a temporary password are given by the institute office.
          </p>
        </div>
        <PhonePreview />
      </section>

      <section aria-labelledby="features" className="py-8">
        <h2 id="features" className="font-display text-3xl font-black text-navy-900">
          Everything the <span className="highlight">class</span> needs, nothing it doesn't
        </h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, i) => (
            <li
              key={f.title}
              className="card card-pad rise"
              style={{ animationDelay: `${i * 70}ms` }}
            >
              <span className="grid size-11 place-items-center rounded-xl bg-navy-900 text-marigold-300">
                <f.icon size={22} aria-hidden />
              </span>
              <h3 className="mt-3 font-display text-lg font-bold text-navy-900">{f.title}</h3>
              <p className="mt-1.5 text-[0.95rem] text-ink-soft">{f.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="install" aria-labelledby="install-h" className="scroll-mt-6 py-10">
        <h2 id="install-h" className="font-display text-3xl font-black text-navy-900">
          Install it in <span className="highlight">30 seconds</span>
        </h2>
        <p className="mb-6 mt-2 max-w-2xl text-ink-soft">
          No app store, no sign-up. Add IQRA to your home screen and it opens like any other app.
        </p>
        <InstallGuide />
      </section>
    </PublicFrame>
  );
}
