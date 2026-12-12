import {
  openMahiLink,
  parseMahiLink,
  profileShareMessage,
  profileShareUrl,
  sitePageUrl,
} from '@/lib/mahiLinks';
import { postShareUrl } from '@/lib/postShareLink';

const POST = '6f1c2d3e-0000-4000-8000-000000000001';

describe('parseMahiLink: post links', () => {
  it('reads the post id from a web link, with or without www', () => {
    expect(parseMahiLink(`https://togethermahi.com/p/${POST}`)).toEqual({
      kind: 'post',
      postId: POST,
    });
    expect(parseMahiLink(`https://www.togethermahi.com/p/${POST}`)).toEqual({
      kind: 'post',
      postId: POST,
    });
    expect(parseMahiLink(`http://togethermahi.com/p/${POST}`)).toEqual({
      kind: 'post',
      postId: POST,
    });
  });

  it('reads the link the share sheet sends', () => {
    expect(parseMahiLink(postShareUrl(POST))).toEqual({ kind: 'post', postId: POST });
  });

  it('reads the app’s own link (the website’s Open in Mahi)', () => {
    expect(parseMahiLink(`mahi://p/${POST}`)).toEqual({ kind: 'post', postId: POST });
    expect(parseMahiLink(`mahi:///p/${POST}`)).toEqual({ kind: 'post', postId: POST });
  });

  it('forgives upper case, a trailing slash, a query, a fragment and spaces', () => {
    const want = { kind: 'post', postId: POST };
    expect(parseMahiLink(`HTTPS://TogetherMahi.COM/P/${POST.toUpperCase()}`)).toEqual(want);
    expect(parseMahiLink(`https://togethermahi.com/p/${POST}/`)).toEqual(want);
    expect(parseMahiLink(`https://togethermahi.com/p/${POST}?utm_source=x`)).toEqual(want);
    expect(parseMahiLink(`https://togethermahi.com/p/${POST}/?a=1#top`)).toEqual(want);
    expect(parseMahiLink(`  https://togethermahi.com/p/${POST}  `)).toEqual(want);
  });

  it('refuses a post id that is not one', () => {
    expect(parseMahiLink('https://togethermahi.com/p/')).toBeNull();
    expect(parseMahiLink('https://togethermahi.com/p/abc')).toBeNull();
    expect(parseMahiLink(`https://togethermahi.com/p/${POST}x`)).toBeNull();
    expect(parseMahiLink(`https://togethermahi.com/p/${POST}/more`)).toBeNull();
    expect(parseMahiLink(`https://togethermahi.com/p/%27or%201=1`)).toBeNull();
  });
});

describe('parseMahiLink: profile links', () => {
  it('reads the username from a web link and the app link', () => {
    const want = { kind: 'profile', username: 'joe.smith' };
    expect(parseMahiLink('https://togethermahi.com/u/joe.smith')).toEqual(want);
    expect(parseMahiLink('https://www.togethermahi.com/u/joe.smith/')).toEqual(want);
    expect(parseMahiLink('mahi://u/joe.smith')).toEqual(want);
  });

  it('reads a username in any case as lower case, and ignores a query', () => {
    expect(parseMahiLink('https://togethermahi.com/u/Joe_Smith?ref=share')).toEqual({
      kind: 'profile',
      username: 'joe_smith',
    });
    expect(parseMahiLink('https://togethermahi.com/U/SAM#x')).toEqual({
      kind: 'profile',
      username: 'sam',
    });
  });

  it('accepts an @ in front, as people paste it', () => {
    expect(parseMahiLink('https://togethermahi.com/u/%40sam')).toEqual({
      kind: 'profile',
      username: 'sam',
    });
    expect(parseMahiLink('https://togethermahi.com/u/@sam')).toEqual({
      kind: 'profile',
      username: 'sam',
    });
  });

  it('refuses what cannot be a username', () => {
    expect(parseMahiLink('https://togethermahi.com/u/')).toBeNull();
    expect(parseMahiLink('https://togethermahi.com/u/a%20b')).toBeNull();
    expect(parseMahiLink('https://togethermahi.com/u/sam/posts')).toBeNull();
    expect(parseMahiLink('https://togethermahi.com/u/%')).toBeNull();
    expect(parseMahiLink('https://togethermahi.com/u/sam%25')).toBeNull();
    expect(parseMahiLink(`https://togethermahi.com/u/${'a'.repeat(31)}`)).toBeNull();
  });
});

describe('parseMahiLink: everything else', () => {
  it('ignores other hosts and lookalikes', () => {
    expect(parseMahiLink(`https://togethermahi.com.evil.com/p/${POST}`)).toBeNull();
    expect(parseMahiLink(`https://eviltogethermahi.com/p/${POST}`)).toBeNull();
    expect(parseMahiLink(`https://evil.com/togethermahi.com/p/${POST}`)).toBeNull();
    expect(parseMahiLink(`https://togethermahi.com@evil.com/p/${POST}`)).toBeNull();
    expect(parseMahiLink(`https://evil.com/?r=https://togethermahi.com/p/${POST}`)).toBeNull();
    expect(parseMahiLink(`https://m.togethermahi.com/p/${POST}`)).toBeNull();
    expect(parseMahiLink('https://example.com/u/sam')).toBeNull();
    expect(parseMahiLink('evil://u/sam')).toBeNull();
    expect(parseMahiLink(`ftp://togethermahi.com/p/${POST}`)).toBeNull();
  });

  it('ignores Mahi’s other links (invites, camera, other pages)', () => {
    expect(parseMahiLink('https://togethermahi.com/i/joe/K7M2QX')).toBeNull();
    expect(parseMahiLink('mahi://camera')).toBeNull();
    expect(parseMahiLink('https://togethermahi.com/')).toBeNull();
    expect(parseMahiLink('https://togethermahi.com/privacy')).toBeNull();
  });

  it('ignores nothing at all', () => {
    expect(parseMahiLink(null)).toBeNull();
    expect(parseMahiLink(undefined)).toBeNull();
    expect(parseMahiLink('')).toBeNull();
  });
});

describe('profile share links', () => {
  it('links to the profile on the website', () => {
    expect(profileShareUrl('joe.smith')).toBe('https://togethermahi.com/u/joe.smith');
  });

  it('reads back as the same profile', () => {
    expect(parseMahiLink(profileShareUrl('Sam'))).toEqual({ kind: 'profile', username: 'sam' });
  });

  it('says whose profile it is, with the link', () => {
    expect(profileShareMessage('sam')).toBe(
      'Follow @sam on Mahi:\nhttps://togethermahi.com/u/sam'
    );
  });
});

describe('openMahiLink', () => {
  function deps(over: Partial<Parameters<typeof openMahiLink>[1]> = {}) {
    const seen: string[] = [];
    const d = {
      myId: 'me',
      findPostOwner: async () => ({ ownerId: 'u1', error: null }),
      findProfileId: async () => ({ userId: 'u2', error: null }),
      openPost: (ownerId: string, postId: string) => seen.push(`post ${ownerId} ${postId}`),
      openProfile: (userId: string) => seen.push(`profile ${userId}`),
      openOwnProfile: () => seen.push('own profile'),
      say: (text: string) => seen.push(`say ${text}`),
      ...over,
    };
    return { d, seen };
  }

  it('opens a post the server lets you see', async () => {
    const { d, seen } = deps();
    await openMahiLink({ kind: 'post', postId: POST }, d);
    expect(seen).toEqual([`post u1 ${POST}`]);
  });

  it('a post you may not see, or that is gone, only says it isn’t available', async () => {
    const { d, seen } = deps({ findPostOwner: async () => ({ ownerId: null, error: null }) });
    await openMahiLink({ kind: 'post', postId: POST }, d);
    expect(seen).toEqual(['say This post isn’t available.']);
  });

  it('opens a profile by its username', async () => {
    const { d, seen } = deps();
    await openMahiLink({ kind: 'profile', username: 'sam' }, d);
    expect(seen).toEqual(['profile u2']);
  });

  it('your own profile link opens your Profile page', async () => {
    const { d, seen } = deps({ findProfileId: async () => ({ userId: 'me', error: null }) });
    await openMahiLink({ kind: 'profile', username: 'me' }, d);
    expect(seen).toEqual(['own profile']);
  });

  it('nobody with that username: says the profile isn’t available', async () => {
    const { d, seen } = deps({ findProfileId: async () => ({ userId: null, error: null }) });
    await openMahiLink({ kind: 'profile', username: 'nobody' }, d);
    expect(seen).toEqual(['say This profile isn’t available.']);
  });

  it('a failed read says try again, and opens nothing', async () => {
    const failed = async () => ({ ownerId: null, userId: null, error: new Error('offline') });
    const { d, seen } = deps({ findPostOwner: failed, findProfileId: failed });
    await openMahiLink({ kind: 'post', postId: POST }, d);
    await openMahiLink({ kind: 'profile', username: 'sam' }, d);
    expect(seen).toEqual([
      'say Couldn’t open that link. Try again.',
      'say Couldn’t open that link. Try again.',
    ]);
  });

  it('a read that throws says try again too', async () => {
    const { d, seen } = deps({
      findPostOwner: async () => {
        throw new Error('boom');
      },
    });
    await openMahiLink({ kind: 'post', postId: POST }, d);
    expect(seen).toEqual(['say Couldn’t open that link. Try again.']);
  });
});

describe('sitePageUrl (Terms, Privacy policy and Contact us open the website)', () => {
  it('points at the pages on the site the app already links to', () => {
    expect(sitePageUrl('terms')).toBe('https://togethermahi.com/terms');
    expect(sitePageUrl('privacy')).toBe('https://togethermahi.com/privacy');
    expect(sitePageUrl('support')).toBe('https://togethermahi.com/support');
  });
});
