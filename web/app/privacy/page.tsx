import Link from 'next/link';
import { Email, Items, LegalPage, P, Section, legalMetadata, linkClass } from '../_components/LegalPage';
import { COMPANY, EFFECTIVE_DATE } from '../_lib/contact';

export const metadata = legalMetadata(
  '/privacy/',
  'What Mahi collects, why, who can see it, how long it is kept and how to have it deleted.'
);

export default function Privacy() {
  return (
    <LegalPage
      href="/privacy/"
      effective={EFFECTIVE_DATE}
      intro="Mahi is a fitness accountability app: you post a workout, tag friends, and they answer with a workout of their own. This policy says what we collect about you, why, who can see it, how long we keep it and how to have it deleted."
    >
      <Section title="Who we are">
        <P>
          Mahi is run by {COMPANY.name} (&quot;we&quot;, &quot;us&quot;), a company registered in
          England and Wales, company number {COMPANY.number}, at {COMPANY.address}. We decide how
          your information is used, which makes us the data controller under UK data protection law,
          and we are registered with the Information Commissioner&apos;s Office. Questions or
          requests: <Email />.
        </P>
      </Section>

      <Section title="What we collect and why">
        <P>When you create an account:</P>
        <Items>
          <li>
            Your email address and password, to sign you in. Your password is stored in a scrambled
            form we cannot read. If you sign in with Apple or Google, we receive the details you
            agree to share with us; with Apple we also keep a token so we can disconnect Mahi from
            your Apple account when you delete it.
          </li>
          <li>A username, first name and last name, so friends can find and recognise you.</li>
          <li>
            Your date of birth, to check you are 13 or over, and your phone number if you add one.
            Both are kept private and never shown to other people. Your phone number and email
            address let people who already have them in their contacts find you with Find friends.
          </li>
          <li>Your fitness goals, if you pick any, and your time zone, so deadlines follow your clock.</li>
          <li>
            The codes we email you to sign up or reset your password. We keep only a scrambled copy,
            and each code stops working after 10 minutes.
          </li>
        </Items>

        <P>What you add:</P>
        <Items>
          <li>A profile photo and a short bio, if you add them.</li>
          <li>
            Your workout posts: the photos or videos you take, any caption, when you posted and
            whether the post answered a tag.
          </li>
          <li>
            Where a post was taken, only if you choose to add it. We round it to about 100 metres,
            and our server removes location details from the photo and video files you upload.
          </li>
          <li>Your likes, comments, private messages and message reactions.</li>
        </Items>

        <P>The people you connect with:</P>
        <Items>
          <li>Who you follow, who follows you, follow requests and your privacy settings.</li>
          <li>Tags you send and receive, whether they were answered in time, and your Mahi points.</li>
          <li>The people you recently opened from search (the newest 20), so search can show them again.</li>
          <li>
            People you block, and reports you make about a person, post or comment. A report keeps a
            copy of what was reported so our staff can review it.
          </li>
          <li>
            Invites you send. If you text an invite to someone in your contacts, we keep the name and
            number you chose with that invite, so you can see who you invited. Only you can see them.
          </li>
        </Items>

        <P>Your contacts, only if you allow it:</P>
        <Items>
          <li>
            When you use &quot;Find friends in your contacts&quot;, your phone turns each number and
            email address into a scrambled code and sends only those codes. We compare them with
            scrambled codes of our members&apos; own numbers and emails, answer with the accounts that
            match, and do not keep your contacts. We never receive their names.
          </li>
        </Items>

        <P>From your phone and the app:</P>
        <Items>
          <li>
            What you do in the app (for example posting, tagging and following), the app version
            and errors or crashes, linked to your account number but never your name, email, phone
            number, contacts or messages. We use this to see what works and fix what breaks. We ask
            our analytics service not to work out where you are from your phone&apos;s network
            address.
          </li>
          <li>
            How long the app takes to open, how often it is opened, and your phone&apos;s model and
            system version, sent with a random install code that is not linked to your account.
          </li>
          <li>A notification token for your phone, if you turn notifications on.</li>
          <li>
            Your network address when you ask for a code or look up an invite, to stop abuse such as
            someone guessing codes.
          </li>
        </Items>

        <P>To keep Mahi safe:</P>
        <Items>
          <li>
            New posts (captions and photos) and comments may be checked for harmful content by an AI
            moderation service (OpenAI). Anything it flags goes to our staff, who
            decide what happens.
          </li>
        </Items>

        <P>If you joined the waiting list on this website:</P>
        <Items>
          <li>Your first name, email address, how you train and whether you asked to test early versions.</li>
        </Items>

        <P>
          We ask your phone&apos;s permission before using the camera (to take workout photos and
          videos), the microphone (for sound in videos), your photos (to pick a profile photo), your
          location (only while you use the app, to add a place to a post), your contacts or
          notifications. You can change each one in your phone&apos;s settings at any time.
        </P>
        <P>We do not show adverts, do not sell your information and do not track you across other apps.</P>
      </Section>

      <Section title="Who can see what">
        <Items>
          <li>
            Your username, name, profile photo and bio can be seen by anyone signed in to Mahi, even
            if your account is private. Anyone who opens an invite link you share sees your username
            and name.
          </li>
          <li>
            Your posts can be seen by the people your settings allow: everyone, your followers or
            your friends. With a private account you approve each follower first.
          </li>
          <li>Your messages can be seen by you and the person you are talking to.</li>
          <li>Your email address, date of birth and phone number are never shown to other people.</li>
          <li>
            Our staff can see reported or flagged content, and what else they need to keep people
            safe and fix problems.
          </li>
        </Items>
      </Section>

      <Section title="Why we are allowed to use it">
        <Items>
          <li>
            Our agreement with you: to run your account, show your posts to the people you choose
            and deliver your messages.
          </li>
          <li>
            Our legitimate interests: to keep Mahi safe, stop abuse, understand how the app is used
            and fix problems, in ways that do not override your rights.
          </li>
          <li>
            Your consent: for your contacts, location and notifications. You can withdraw it at any
            time in your phone&apos;s settings.
          </li>
          <li>Legal duties: where the law requires us to keep or hand over information.</li>
        </Items>
      </Section>

      <Section title="Who we share it with">
        <P>
          We use service providers to run Mahi, and they may use your information only to provide
          their service to us: hosting, database and sign-in; an analytics service; a
          crash-reporting service; delivery of app updates and notifications, and app speed measurement (including Apple and
          Google); an email service for codes; an AI moderation service (OpenAI); the host of
          this website and its waiting list; and our team&apos;s workspace, which receives staff
          alerts about new sign-ups (the username only) and reports, and the reason someone gave for
          leaving, with nothing that says who they were.
        </P>
        <P>
          Some of these providers are based outside the UK. Where information leaves the UK, we rely
          on the safeguards UK law requires. We may also share information if the law
          requires it, or to protect someone&apos;s safety.
        </P>
      </Section>

      <Section title="How long we keep it">
        <Items>
          <li>Your account and what you add stay until you delete them or delete your account.</li>
          <li>You can delete a post at any time, and unsend a message.</li>
          <li>Emailed codes stop working after 10 minutes. Invite links stop working after 7 days.</li>
          <li>Crash reports are deleted within 90 days.</li>
          <li>Reports are deleted 2 years after they are closed.</li>
          <li>
            Network address records used to stop abuse, and our record of each emailed code with the
            email address it went to, are deleted after 2 days.
          </li>
          <li>
            Backups of the database are deleted within 30 days.
          </li>
        </Items>
      </Section>

      <Section title="Deleting your account">
        <P>
          In the app, go to Profile, then Settings, then Security and privacy, then Delete account.
          Deleting removes your profile and username, posts, photos and videos, chats and messages,
          Mahi points, friends, followers and tags, likes, comments, invites, notifications and
          notification tokens. It cannot be undone. We also ask our analytics service to erase your activity there.
        </P>
        <P>What we keep:</P>
        <Items>
          <li>
            Your reason for leaving, if you give one: the reason you picked, your own words if you
            wrote any, the day, roughly how long you had the account and whether you ever posted. It
            holds no username, name, email, phone number, photo or account number.
          </li>
          <li>
            Any report made by or about you, for safety, until it is deleted 2 years after it is
            closed. It is no longer linked to your account, but keeps the username, name and photo
            copied into it when the report was made.
          </li>
          <li>Crash reports, which hold no name or email, until they are deleted within 90 days.</li>
        </Items>
        <P>
          A suspended or banned account cannot be deleted until our staff have reviewed it. More on
          the{' '}
          <Link href="/delete-account/" className={linkClass}>
            delete account page
          </Link>
          .
        </P>
      </Section>

      <Section title="Your rights">
        <P>Under UK data protection law you can ask us to:</P>
        <Items>
          <li>give you a copy of your information;</li>
          <li>correct anything that is wrong;</li>
          <li>delete your information;</li>
          <li>stop or limit how we use it, or object to how we use it;</li>
          <li>give it to you in a form you can take elsewhere.</li>
        </Items>
        <P>
          Email <Email subject="Privacy request" /> and we will answer within one month. If you are
          unhappy with how we have handled your information, you can complain to the Information
          Commissioner&apos;s Office (ico.org.uk).
        </P>
      </Section>

      <Section title="Children">
        <P>
          Mahi is only for people aged 13 or over. If we learn that someone younger has an account,
          we will delete it. You can report an account you think belongs to someone under 13 from
          their profile.
        </P>
      </Section>

      <Section title="Keeping it safe">
        <P>
          Your information travels over an encrypted connection, and our systems check every request
          against your privacy settings. No system is perfectly secure, so if something goes wrong
          that affects you, we will tell you.
        </P>
      </Section>

      <Section title="Changes to this policy">
        <P>If we change this policy in a way that matters, we will tell you in the app before it takes effect.</P>
      </Section>

      <Section title="Contact">
        <P>
          <Email subject="Privacy" />
        </P>
      </Section>
    </LegalPage>
  );
}
