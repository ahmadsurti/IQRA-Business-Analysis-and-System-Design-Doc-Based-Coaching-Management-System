import { ButtonLink, EmptyState } from '@/ui';

export default function NotFoundPage() {
  return (
    <EmptyState
      title="We can't find that page"
      message="The link may be old or mistyped."
      action={<ButtonLink to="/">Go to home</ButtonLink>}
    />
  );
}
