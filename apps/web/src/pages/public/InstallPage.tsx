import { InstallGuide } from './InstallGuide';
import { PublicFrame } from './PublicFrame';

export default function InstallPage() {
  return (
    <PublicFrame wide>
      <div className="mx-auto max-w-2xl py-6 text-center md:py-10">
        <p className="eyebrow">Get the app</p>
        <h1 className="mt-2 font-display text-4xl font-black leading-tight text-navy-900 md:text-5xl">
          Put IQRA on your <span className="highlight">home screen</span>
        </h1>
        <p className="mt-3 text-ink-soft">
          It opens like any other app, loads fast, and can send you fee and attendance reminders. No
          app store needed.
        </p>
      </div>
      <InstallGuide />
    </PublicFrame>
  );
}
