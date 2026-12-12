import Link from 'next/link';
import { Email, Items, LegalPage, P, Section, Steps, legalMetadata, linkClass } from '../_components/LegalPage';

export const metadata = legalMetadata(
  '/delete-account/',
  'How to delete your Mahi account in the app or by email, what is deleted and what is kept.'
);

export default function DeleteAccount() {
  return (
    <LegalPage
      href="/delete-account/"
      intro="You can delete your Mahi account and its data at any time, in the app or by asking us by email."
    >
      <Section title="Delete in the app">
        <Steps>
          <li>Open Mahi and go to your Profile.</li>
          <li>Tap Settings, then Security and privacy.</li>
          <li>Tap Delete account.</li>
          <li>Pick why you are leaving (it helps us; you can add your own words or leave them out).</li>
          <li>Tick each line, type delete, and confirm it&apos;s you with your password, or with Apple or Google if you sign in with them.</li>
        </Steps>
        <P>Your account is deleted straight away. It can&apos;t be undone.</P>
      </Section>

      <Section title="Ask us by email">
        <P>
          If you can&apos;t open the app, email <Email subject="Delete my Mahi account" /> from the
          email address on your account, with your username. We will confirm it&apos;s you, delete
          the account and reply within 30 days.
        </P>
      </Section>

      <Section title="What is deleted">
        <Items>
          <li>Your profile and username, name, photo and bio</li>
          <li>Your posts, photos and videos</li>
          <li>Your chats and messages</li>
          <li>Your Mahi points</li>
          <li>Your friends, followers and tags</li>
          <li>Your likes, comments, invites, notifications and notification tokens</li>
          <li>Your sign-in, email address, date of birth and phone number</li>
          <li>Your activity in our analytics (we ask our analytics service to erase it)</li>
        </Items>
      </Section>

      <Section title="What is kept">
        <Items>
          <li>
            Your reason for leaving, if you give one: the reason you picked, your own words, the day,
            roughly how long you had the account and whether you ever posted. Nothing in it says who
            you are.
          </li>
          <li>
            Any report made by or about you, for safety. It is no longer linked to your account, but
            keeps the username, name and photo copied into it when the report was made.
          </li>
          <li>Crash reports, which hold no name or email, until they are deleted within 90 days.</li>
          <li>Backups of the database, deleted within 30 days.</li>
        </Items>
        <P>
          A suspended or banned account can&apos;t be deleted until our staff have reviewed it. Our{' '}
          <Link href="/privacy/" className={linkClass}>
            privacy policy
          </Link>{' '}
          has the details.
        </P>
      </Section>
    </LegalPage>
  );
}
