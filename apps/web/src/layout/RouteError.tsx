import { isRouteErrorResponse, useRouteError } from 'react-router';

/** Last-resort screen for chunk-load failures (e.g. offline after a deploy) and unexpected render errors. */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-sm">
        <p className="font-display text-3xl font-black text-navy-900">
          {notFound ? "We can't find that page" : 'Something went wrong'}
        </p>
        <p className="mt-2 text-ink-soft">
          {notFound
            ? 'The link may be old or mistyped.'
            : 'Check your connection and reload. If it keeps happening, tell the institute office.'}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
          <a className="btn btn-secondary" href="/">
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}
