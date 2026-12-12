import { SignInForm } from './SignInForm';
import { Wordmark } from '@/components/Wordmark';

// No sign-up: staff accounts are ordinary Mahi accounts added to staff_users by the owner.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string }>;
}) {
  const { next, reason } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center px-s16">
      <div className="w-full max-w-z360">
        <Wordmark />
        <h1 className="mt-s24 text-f24 font-medium">Staff portal</h1>
        <p className="mt-s4 text-f14 text-grey888">Staff accounts only. Contact IT to add or remove a staff account.</p>
        {reason === 'idle' && (
          <p role="status" className="mt-s16 rounded-r8 bg-surface-light p-s12 text-f14">
            You were signed out after 30 minutes with nothing done. Sign in again to carry on.
          </p>
        )}
        {reason === 'not-staff' && (
          <p role="alert" className="mt-s16 rounded-r8 bg-surface-light p-s12 text-f14 text-danger-deep">
            You were signed out: this account isn&apos;t on the staff list.
          </p>
        )}
        <SignInForm next={next ?? ''} />
      </div>
    </main>
  );
}
