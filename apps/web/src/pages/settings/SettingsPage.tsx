import type { LucideIcon } from 'lucide-react';
import { Building2, ChevronRight, FileDown, Layers, ScrollText, UserCog } from 'lucide-react';
import { Link } from 'react-router';
import { useSession } from '@/lib/auth';
import { pluralize } from '@/lib/format';
import { Avatar, PageHeader, Skeleton } from '@/ui';
import { ordinal } from './numberFormats';
import { useAcademicYears, useBatches, useStaff } from './queries';
import { stagger } from './stagger';

interface Tile {
  to: string;
  icon: LucideIcon;
  title: string;
  body: string;
  hint?: string;
  /** The hint is still on its way: show a placeholder so the card does not jump. */
  loading?: boolean;
}

export default function SettingsPage() {
  const { user, institute } = useSession();
  const years = useAcademicYears();
  const batches = useBatches();
  const staff = useStaff();

  const year = years.data?.find((y) => y.isCurrent);
  const batchCount = batches.data?.filter((b) => b.active).length;
  const loginCount = staff.data?.filter((u) => u.active).length;

  const tiles: Tile[] = [
    {
      to: '/settings/institute',
      icon: Building2,
      title: 'Institute',
      body: 'Name, contact details, receipt and admission numbering, fee due day and UPI ID.',
      hint: `${institute.name} · fees due on the ${ordinal(institute.feeDueDay)}`,
    },
    {
      to: '/settings/batches',
      icon: Layers,
      title: 'Batches & years',
      body: 'Academic years, the batches students join, and each batch’s default monthly fee.',
      hint:
        batchCount != null && year
          ? `${pluralize(batchCount, 'batch', 'batches')} · ${year.label}`
          : undefined,
      loading: batches.isPending || years.isPending,
    },
    {
      to: '/settings/staff',
      icon: UserCog,
      title: 'Staff & logins',
      body: 'Give staff a login, reset a forgotten password, or switch a login off.',
      hint: loginCount != null ? pluralize(loginCount, 'active login') : undefined,
      loading: staff.isPending,
    },
    {
      to: '/settings/audit',
      icon: ScrollText,
      title: 'Audit log',
      body: 'A permanent record of who changed what, and when. Nobody can edit it.',
    },
    {
      to: '/settings/export',
      icon: FileDown,
      title: 'Export data',
      body: 'Download students, payments and attendance as spreadsheets you can keep.',
      hint: '3 files · CSV',
    },
  ];

  return (
    <>
      <PageHeader
        title="Settings"
        highlight="Settings"
        subtitle="Everything here is for the owner only."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {tiles.map((t, i) => (
          <Link
            key={t.to}
            to={t.to}
            style={stagger(i)}
            className="card card-pad rise group flex gap-4 transition duration-150 hover:-translate-y-0.5 hover:border-line-strong"
          >
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-marigold-100 text-marigold-700 transition duration-150 group-hover:bg-marigold-300 group-hover:text-navy-900">
              <t.icon size={24} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-xl font-bold text-navy-900">{t.title}</span>
              <span className="mt-1 block text-[0.92rem] text-ink-soft">{t.body}</span>
              {t.hint ? (
                <span className="mt-3 inline-flex max-w-full rounded-full bg-paper-deep px-2.5 py-1 text-[0.78rem] font-bold text-navy-700">
                  <span className="truncate">{t.hint}</span>
                </span>
              ) : t.loading ? (
                <Skeleton className="mt-3 h-6 w-32 rounded-full" />
              ) : null}
            </span>
            <ChevronRight
              className="self-center text-ink-faint transition duration-150 group-hover:translate-x-0.5 group-hover:text-navy-700"
              aria-hidden
            />
          </Link>
        ))}
        <Link
          to="/account"
          style={stagger(tiles.length)}
          className="card card-pad rise group flex items-center gap-4 transition duration-150 hover:-translate-y-0.5 hover:border-line-strong"
        >
          <Avatar name={user.name} size="lg" />
          <span className="min-w-0 flex-1">
            <span className="eyebrow block">Signed in as</span>
            <span className="block truncate font-display text-xl font-bold text-navy-900">
              {user.name}
            </span>
            <span className="block text-[0.92rem] text-ink-soft">Account &amp; password</span>
          </span>
          <ChevronRight
            className="text-ink-faint transition duration-150 group-hover:translate-x-0.5 group-hover:text-navy-700"
            aria-hidden
          />
        </Link>
      </div>
    </>
  );
}
