import { Download, MessageCircle, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useSession } from '@/lib/auth';
import { pluralize } from '@/lib/format';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { waLink, waMessages } from '@/lib/whatsapp';
import { Button, ButtonLink, ExternalLink } from '@/ui';
import { type CreatedLogin, credentialsCsv } from './csvReview';
import { saveCsv } from './saveCsv';

/**
 * Step 4. The temporary passwords exist only in this response, so leaving is blocked until the owner
 * says they have saved them. They are held in this page's state only, never in the query cache.
 */
export function ImportDone({
  logins,
  onAnother,
}: {
  logins: CreatedLogin[];
  onAnother: () => void;
}) {
  const { institute } = useSession();
  const [saved, setSaved] = useState(false);
  useUnsavedGuard(
    !saved,
    'The passwords on this page will not be shown again. Leave without saving them?',
  );

  return (
    <div className="space-y-5">
      <div className="rise ruled rounded-(--radius-card) border border-line p-6 pl-12 shadow-(--shadow-card) sm:p-8 sm:pl-16">
        <p className="eyebrow">Import finished</p>
        <p className="num mt-1 text-5xl font-black text-navy-900">{logins.length}</p>
        <p className="mt-1 text-ink-soft">
          {logins.length === 1 ? 'student was' : 'students were'} added, each with a family login.
        </p>
      </div>

      <p className="flex gap-2.5 rounded-xl bg-marigold-50 px-4 py-3 text-sm text-ink-soft">
        <ShieldAlert className="mt-0.5 shrink-0 text-marigold-700" size={18} aria-hidden />
        <span>
          <strong className="text-navy-900">These passwords are shown only now.</strong> Download
          the file or send them on WhatsApp before you leave. If one is lost, reset it from that
          student's page.
        </span>
      </p>

      <div className="flex flex-wrap gap-3">
        <Button
          onClick={() => saveCsv('iqra-student-logins.csv', credentialsCsv(logins))}
          size="lg"
          className="flex-1 sm:flex-none"
        >
          <Download size={18} aria-hidden /> Download logins (CSV)
        </Button>
      </div>
      <p className="-mt-2 text-[0.8rem] text-ink-faint">
        The file contains passwords. Keep it private and delete it once the families have them.
      </p>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[19rem] text-left text-sm">
          <caption className="sr-only">Login details for the imported students</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="eyebrow px-3 py-2.5 font-bold sm:px-4">
                Student
              </th>
              <th scope="col" className="eyebrow px-2 py-2.5 font-bold">
                Login ID
              </th>
              <th scope="col" className="eyebrow px-2 py-2.5 font-bold">
                Password
              </th>
              <th scope="col" className="px-2 py-2.5">
                <span className="sr-only">Share</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-line">
            {logins.map((l) => (
              <tr key={l.admissionNo} className="border-b border-line last:border-0">
                <th scope="row" className="px-3 py-2 font-bold text-navy-900 sm:px-4">
                  {l.name}
                </th>
                <td className="num px-2 py-2 font-semibold">{l.admissionNo}</td>
                <td className="px-2 py-2 font-mono font-bold tracking-wide">{l.tempPassword}</td>
                <td className="px-2 py-1 text-right">
                  <ExternalLink
                    variant="whatsapp"
                    size="sm"
                    icon
                    aria-label={`Send ${l.name} their login on WhatsApp`}
                    href={waLink(
                      l.phone,
                      waMessages.credentials({
                        student: l.name,
                        loginId: l.admissionNo,
                        tempPassword: l.tempPassword,
                        institute: institute.name,
                        url: window.location.origin,
                      }),
                    )}
                  >
                    <MessageCircle size={18} aria-hidden />
                  </ExternalLink>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line bg-paper-deep/50 px-4 py-3">
        <input
          type="checkbox"
          className="mt-0.5 size-5 accent-navy-800"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
        />
        <span className="text-sm font-semibold text-navy-900">
          I have saved these logins ({pluralize(logins.length, 'family', 'families')})
        </span>
      </label>

      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/students" size="lg" variant={saved ? 'primary' : 'secondary'}>
          Go to students
        </ButtonLink>
        <Button size="lg" variant="ghost" onClick={onAnother} disabled={!saved}>
          Import another file
        </Button>
      </div>
    </div>
  );
}
