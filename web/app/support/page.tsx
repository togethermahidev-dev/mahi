import Link from 'next/link';
import { Email, Items, LegalPage, P, Section, Steps, legalMetadata, linkClass } from '../_components/LegalPage';

export const metadata = legalMetadata(
  '/support/',
  'How to get help with Mahi: contact us, report a post, comment or person, block someone and delete your account.'
);

export default function Support() {
  return (
    <LegalPage
      href="/support/"
      intro="Need a hand with Mahi? Here is how to reach us, report something, block someone and delete your account."
    >
      <Section title="Contact us">
        <P>
          Email <Email subject="Mahi support" /> and tell us what happened, your username and the
          phone you use. We read every message.
        </P>
        <P>
          To see how tags and points work, open the app and go to Profile, then Settings, then Help.
        </P>
      </Section>

      <Section title="Report a post, comment or person">
        <Items>
          <li>A post: tap the three dots on the post, then Report.</li>
          <li>A comment: tap the three dots next to the comment, then Report.</li>
          <li>A person: open their profile, tap the three dots at the top, then Report.</li>
        </Items>
        <P>
          Pick the reason that fits. Our staff review reports within 24 hours and remove anything
          that breaks our{' '}
          <Link href="/terms/" className={linkClass}>
            terms
          </Link>
          . If someone is in danger, contact your local emergency services first.
        </P>
      </Section>

      <Section title="Block someone">
        <Steps>
          <li>Open their profile.</li>
          <li>Tap the three dots at the top.</li>
          <li>Tap Block.</li>
        </Steps>
        <P>
          They can&apos;t follow you, tag you or message you, and you won&apos;t see each other&apos;s
          posts. To unblock, go to Profile, then Settings, then Security and privacy, then Blocked
          users.
        </P>
      </Section>

      <Section title="Delete your account">
        <P>
          In the app, go to Profile, then Settings, then Security and privacy, then Delete account.
          See the{' '}
          <Link href="/delete-account/" className={linkClass}>
            delete account page
          </Link>{' '}
          for what is removed and what is kept, or to ask us by email.
        </P>
      </Section>

      <Section title="Your privacy">
        <P>
          Our{' '}
          <Link href="/privacy/" className={linkClass}>
            privacy policy
          </Link>{' '}
          says what we collect and how to ask for a copy of your information.
        </P>
      </Section>
    </LegalPage>
  );
}
