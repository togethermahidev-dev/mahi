import { redirect } from 'next/navigation';
import { CodeForm, EnrolForm } from './CodeForms';
import { Wordmark } from '@/components/Wordmark';
import { secondaryButtonClass } from '@/components/styles';
import { safeNext, secondStep } from '@/lib/guard';
import { readStaff } from '@/lib/staff';

// The second step of staff sign-in, after the password: a 6-digit code from an authenticator app
// (Supabase Auth TOTP). The first time, the staff member sets the app up here, with a one-time
// set-up code from the owner. An app the set-up code never approved gets no staff rights: the page
// says so and offers only sign-out.
export default async function CodePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = '' } = await searchParams;
  const { user, role, aal, approvedId } = await readStaff();
  if (!user) redirect('/login');
  if (!role) redirect('/signout');
  const step = secondStep(aal, user.factors, approvedId);
  if (step.step === 'done') redirect(safeNext(next));

  return (
    <main className="flex min-h-dvh items-center justify-center px-s16 py-s24">
      <div className="w-full max-w-z360">
        <Wordmark />
        {step.step === 'blocked' ? (
          <>
            <h1 className="mt-s24 text-f24 font-medium">Ask the owner</h1>
            <p role="alert" className="mt-s4 text-f14 text-danger-deep">
              This account has an authenticator app that wasn&apos;t set up with a set-up code, so it can&apos;t open staff
              pages. Ask the owner to remove it and give you a new set-up code.
            </p>
          </>
        ) : step.step === 'code' ? (
          <>
            <h1 className="mt-s24 text-f24 font-medium">Enter your code</h1>
            <p className="mt-s4 text-f14 text-grey888">Enter the 6-digit code from your authenticator app.</p>
            <CodeForm next={next} />
          </>
        ) : (
          <>
            <h1 className="mt-s24 text-f24 font-medium">Set up an authenticator app</h1>
            <p className="mt-s4 text-f14 text-grey888">
              Staff sign-in needs a code from an authenticator app as well as your password. You set it up once, here,
              with the one-time set-up code the owner gave you.
            </p>
            <EnrolForm next={next} />
          </>
        )}
        <form action="/signout" method="post" className="mt-s24">
          <button type="submit" className={secondaryButtonClass}>
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
