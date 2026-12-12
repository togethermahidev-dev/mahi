import Link from 'next/link';
import { Email, Items, LegalPage, P, Section, legalMetadata, linkClass } from '../_components/LegalPage';
import { COMPANY, EFFECTIVE_DATE } from '../_lib/contact';

export const metadata = legalMetadata(
  '/terms/',
  'The rules for using Mahi: who can join, what you may post, how reports are handled and when accounts are removed.'
);

export default function Terms() {
  return (
    <LegalPage
      href="/terms/"
      effective={EFFECTIVE_DATE}
      intro="These terms are the agreement between you and Mahi when you use the Mahi app or this website. By making an account you agree to them. Please read them with our privacy policy."
    >
      <Section title="Who can use Mahi">
        <P>
          You must be 13 or over to use Mahi. If you are under the age at which you can agree to
          these terms where you live, a parent or guardian must agree to them for you. We delete
          accounts that belong to anyone under 13.
        </P>
        <P>
          Keep your sign-in details to yourself. You are responsible for what happens on your
          account. One person, one account; don&apos;t pretend to be someone else.
        </P>
      </Section>

      <Section title="Zero tolerance for abuse">
        <P>
          There is no place on Mahi for objectionable content or abusive people. You must not post,
          send or share anything that is:
        </P>
        <Items>
          <li>harassment, bullying, threats or hate towards any person or group;</li>
          <li>sexual content or nudity, or anything that sexualises a child;</li>
          <li>violent, graphic or that encourages self-harm or dangerous behaviour;</li>
          <li>spam, scams or misleading;</li>
          <li>illegal, or someone else&apos;s private information or work without their permission.</li>
        </Items>
        <P>
          This covers posts, captions, videos, comments, messages, usernames, names, bios and
          profile photos. Breaking these rules once can be enough for us to remove your account.
        </P>
      </Section>

      <Section title="Reporting and blocking">
        <P>
          You can report any post, comment or person from the menu next to it, and block anyone from
          their profile. A blocked person can&apos;t follow you, tag you or message you, and you
          won&apos;t see each other&apos;s posts. Blocking also ends any open tags between you.
        </P>
        <P>
          Our staff review reports within 24 hours. When something breaks these terms, we remove the
          content and warn, suspend or ban the account that posted it. We may also check new posts
          and comments automatically and act on what we find. See{' '}
          <Link href="/support/" className={linkClass}>
            support
          </Link>{' '}
          for how to report and block.
        </P>
      </Section>

      <Section title="Your posts">
        <P>
          What you post is yours. So that Mahi can work, you give us a non-exclusive, royalty-free,
          worldwide licence to store, copy, resize and show your posts, photos, videos, captions and
          comments in the app to the people your settings allow, for as long as they are on Mahi.
          The licence ends when you delete them or your account, except for copies kept in a report
          for safety, as our privacy policy explains.
        </P>
        <P>Only post things you have the right to share, and only of people who are happy to be in them.</P>
      </Section>

      <Section title="Not health or medical advice">
        <P>
          Mahi is a social app for staying accountable with friends. Nothing in it is health,
          fitness or medical advice. Talk to a doctor before starting a new exercise routine, train
          within your limits and stop if you feel pain or unwell. You take part in any workout at
          your own risk.
        </P>
      </Section>

      <Section title="Ending your account">
        <P>
          You can delete your account at any time in the app: Profile, then Settings, then Security
          and privacy, then Delete account. See the{' '}
          <Link href="/delete-account/" className={linkClass}>
            delete account page
          </Link>{' '}
          for what is removed.
        </P>
        <P>
          We may suspend or end your account, without notice, if you break these terms, put others
          at risk, or if the law requires it. A suspended or banned account can&apos;t be deleted
          until our staff have reviewed it. We may change or stop parts of Mahi at any time.
        </P>
      </Section>

      <Section title="Our responsibility">
        <P>
          We work hard to keep Mahi running and safe, but we provide it as it is and can&apos;t
          promise it will always be available or free of errors. We are not responsible for what
          other people post or do. Nothing in these terms limits any right you have by law, or our
          responsibility where the law does not allow it to be limited.
        </P>
      </Section>

      <Section title="Changes to these terms">
        <P>
          If we change these terms in a way that matters, we will tell you in the app before the
          change takes effect. If you keep using Mahi after that, you accept the new terms.
        </P>
      </Section>

      <Section title="The law that applies">
        <P>
          These terms are governed by the law of England and Wales. If you live in Scotland or
          Northern Ireland, you keep the protections of your local law and can bring a claim in your
          local courts.
        </P>
      </Section>

      <Section title="Contact">
        <P>
          Mahi is run by {COMPANY.name}, company number {COMPANY.number}, {COMPANY.address}.
          Questions about these terms: <Email subject="Terms" />
        </P>
      </Section>
    </LegalPage>
  );
}
