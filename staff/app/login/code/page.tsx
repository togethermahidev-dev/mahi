import { redirect } from 'next/navigation';
import { CodeForm, EnrolForm } from './CodeForms';
import { Wordmark } from '@/components/Wordmark';
import { secondaryButtonClass } from '@/components/styles';
import { safeNext, secondStep } from '@/lib/guard';
import { readStaff } from '@/lib/staff';

// The second step of staff sign-in, after the password: a 6-digit code from an authenticator app
// (Supabase Auth TOTP). The first time, the staff member sets the app up here.
export default async function CodePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = '' } = await searchParams;
  const { user, role, aal } = await readStaff();
  if (!user) redirect('/login');
  if (!role) redirect('/signout');
  const step = secondStep(aal, user.factors);
  if (step.step === 'done') redirect(safeNext(next));

  return (
    <main className="flex min-h-dvh items-center justify-center px-s16 py-s24">
      <div className="w-full max-w-z360">
        <Wordmark />
        {step.step === 'code' ? (
          <>
            <h1 className="mt-s24 text-f24 font-bold">Enter your code</h1>
            <p className="mt-s4 text-f14 text-grey888">Enter the 6-digit code from your authenticator app.</p>
            <CodeForm next={next} />
          </>
        ) : (
          <>
            <h1 className="mt-s24 text-f24 font-bold">Set up an authenticator app</h1>
            <p className="mt-s4 text-f14 text-grey888">
              Staff sign-in needs a code from an authenticator app as well as your password. You set it up once, here.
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
