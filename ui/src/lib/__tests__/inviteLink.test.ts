import {
  parseInviteLink,
  inviteUrl,
  normaliseInviteCode,
  typedInvite,
  claimedText,
  claimFailText,
  claimOnReturn,
  invitePreviewLine,
  inviteAcceptLine,
  inviteAsk,
  linkLabel,
  personalLinkMessage,
} from '@/lib/inviteLink';

const TOKEN = '48bafaef17afd63e5c8c6390e2dee7f5';

describe('parseInviteLink', () => {
  it('reads the token out of a web link', () => {
    expect(parseInviteLink(`https://togethermahi.com/i/${TOKEN}`)).toBe(TOKEN);
    expect(parseInviteLink(`https://www.togethermahi.com/i/${TOKEN}`)).toBe(TOKEN);
    expect(parseInviteLink(`http://togethermahi.com/i/${TOKEN}`)).toBe(TOKEN);
  });

  it('reads it out of the app link the installed app is opened with', () => {
    expect(parseInviteLink(`mahi://i/${TOKEN}`)).toBe(TOKEN);
    expect(parseInviteLink(`mahi:///i/${TOKEN}`)).toBe(TOKEN);
  });

  it('ignores what comes after the token', () => {
    expect(parseInviteLink(`https://togethermahi.com/i/${TOKEN}?utm_source=x`)).toBe(TOKEN);
    expect(parseInviteLink(`https://togethermahi.com/i/${TOKEN}#top`)).toBe(TOKEN);
    expect(parseInviteLink(`  https://togethermahi.com/i/${TOKEN}  `)).toBe(TOKEN);
  });

  it('takes a code in the link as well as a token', () => {
    expect(parseInviteLink('https://togethermahi.com/i/9acwlh')).toBe('9ACWLH');
  });

  it('reads the code out of a link with the sender’s username in front', () => {
    expect(parseInviteLink('https://togethermahi.com/i/joe/K7M2QX')).toBe('K7M2QX');
    expect(parseInviteLink('https://www.togethermahi.com/i/joe.smith/k7m2qx/')).toBe('K7M2QX');
    expect(parseInviteLink('mahi://i/joe/K7M2QX')).toBe('K7M2QX');
    expect(parseInviteLink('https://togethermahi.com/i/joe/K7M2QX?utm_source=x')).toBe('K7M2QX');
  });

  it('turns away a username link with more after the code', () => {
    expect(parseInviteLink('https://togethermahi.com/i/joe/K7M2QX/more')).toBeNull();
  });

  it('turns away anything that is not one of our links', () => {
    expect(parseInviteLink(`https://example.com/i/${TOKEN}`)).toBeNull();
    expect(parseInviteLink('https://togethermahi.com/about')).toBeNull();
    expect(parseInviteLink('https://togethermahi.com/i/')).toBeNull();
    expect(parseInviteLink(`https://togethermahi.com.evil.test/i/${TOKEN}`)).toBeNull();
    expect(parseInviteLink('mahi://camera')).toBeNull();
    expect(parseInviteLink(null)).toBeNull();
    expect(parseInviteLink('')).toBeNull();
  });

  it('turns away a link whose token is the wrong shape', () => {
    expect(parseInviteLink('https://togethermahi.com/i/abc')).toBeNull();
    expect(parseInviteLink(`https://togethermahi.com/i/${TOKEN}ff`)).toBeNull();
  });
});

describe('inviteUrl', () => {
  it('puts the sender’s username in front of the code', () => {
    expect(inviteUrl('joe', 'K7M2QX')).toBe('https://togethermahi.com/i/joe/K7M2QX');
  });

  it('keeps a username that needs escaping inside its own part of the link', () => {
    expect(inviteUrl('jo/e', 'K7M2QX')).toBe('https://togethermahi.com/i/jo%2Fe/K7M2QX');
  });

  it('is null without a username or a code, so the server’s link is used', () => {
    expect(inviteUrl(null, 'K7M2QX')).toBeNull();
    expect(inviteUrl('joe', null)).toBeNull();
    expect(inviteUrl('', '')).toBeNull();
  });

  it('makes a link the app reads back to the same code', () => {
    expect(parseInviteLink(inviteUrl('joe', 'K7M2QX'))).toBe('K7M2QX');
  });
});

describe('normaliseInviteCode', () => {
  it('forgives case, spaces and dashes', () => {
    expect(normaliseInviteCode('9acwlh')).toBe('9ACWLH');
    expect(normaliseInviteCode(' 9AC WLH ')).toBe('9ACWLH');
    expect(normaliseInviteCode('9AC-WLH')).toBe('9ACWLH');
  });

  it('rejects the wrong length and the letters we never issue', () => {
    expect(normaliseInviteCode('9ACWL')).toBeNull();
    expect(normaliseInviteCode('9ACWLHX')).toBeNull();
    expect(normaliseInviteCode('0ACWLH')).toBeNull();
    expect(normaliseInviteCode('IACWLH')).toBeNull();
    expect(normaliseInviteCode('')).toBeNull();
  });
});

// Review, 2026-10-05: the sign-up field took only a code (a pasted link was cut off), and
// joining said nothing when it didn't work.
describe('typedInvite', () => {
  it('takes a code, however it was typed', () => {
    expect(typedInvite(' abc-234 ')).toBe('ABC234');
  });

  it('takes a pasted link', () => {
    const token = 'a'.repeat(32);
    expect(typedInvite(`https://togethermahi.com/i/${token}`)).toBe(token);
  });

  it('is null for anything else', () => {
    expect(typedInvite('hello')).toBeNull();
    expect(typedInvite('')).toBeNull();
  });
});

describe('claimedText', () => {
  it('a tag that started: the 60 hours', () => {
    expect(claimedText({ inviter: 'sam', expiresAt: '2026-10-07T12:00:00Z' })).toBe(
      'You and @sam follow each other now. You have 60 hours to answer their tag.'
    );
  });

  it('no post yet: friends now, the tag starts when they post', () => {
    expect(claimedText({ inviter: 'sam', expiresAt: null })).toBe(
      'You and @sam follow each other now. Their tag starts when they post.'
    );
  });

  it('an invite for a friend, with no tag: just following each other', () => {
    expect(claimedText({ inviter: 'sam', expiresAt: null, tag: false })).toBe(
      'You and @sam follow each other now.'
    );
  });

  // A general invite from a private account: they follow you, your follow is a request.
  it('an invite for a friend from a private account: your follow is a request', () => {
    expect(
      claimedText({ inviter: 'sam', expiresAt: null, tag: false, followStatus: 'requested' })
    ).toBe('@sam follows you now. They approve followers, so your follow is a request.');
    expect(
      claimedText({ inviter: 'sam', expiresAt: null, tag: false, followStatus: 'following' })
    ).toBe('You and @sam follow each other now.');
  });
});

describe('invitePreviewLine (said before joining)', () => {
  it('an invite for a friend: following each other, and no tag', () => {
    expect(invitePreviewLine({ open: true, tag: false })).toBe(
      'Join and you’ll automatically follow each other.'
    );
  });

  it('a tag invite: following each other, then the 60 hours', () => {
    const line =
      'Join and you’ll automatically follow each other. Their tag starts when you join — you’ll have 60 hours to post back.';
    expect(invitePreviewLine({ open: true, tag: true })).toBe(line);
    // An older server that doesn't say: as before, a tag.
    expect(invitePreviewLine({ open: true })).toBe(line);
  });

  it('an invite for a friend from a private account: your follow will be a request', () => {
    expect(invitePreviewLine({ open: true, tag: false, inviter: 'sam', followRequest: true })).toBe(
      '@sam approves followers — your follow will be a request.'
    );
    // A tag invite on a post: you follow each other straight away, private or not.
    expect(
      invitePreviewLine({ open: true, tag: true, inviter: 'sam', followRequest: true })
    ).toMatch(/^Join and you’ll automatically follow each other\./);
  });

  it('a used or ended invite', () => {
    expect(invitePreviewLine({ open: false, tag: false })).toBe(
      'That invite has already been used, but you can still sign up.'
    );
  });
});

describe('claimFailText', () => {
  it('an older account: ask for an in-app invite', () => {
    expect(claimFailText('invites are for new accounts', 'sam')).toBe(
      'That invite is for people new to Mahi. Ask @sam to invite you in the app.'
    );
  });

  it('used, expired, or not a real invite', () => {
    expect(claimFailText('that invite has been used', 'sam')).toBe(
      'That invite has already been used.'
    );
    expect(claimFailText('that invite has expired', null)).toBe('That invite has expired.');
    expect(claimFailText('that invite is not valid', null)).toBe("That invite code isn't right.");
    expect(claimFailText('that invite is your own', null)).toBe("That's your own invite.");
  });

  it('anything else: a plain try-again', () => {
    expect(claimFailText('network', null)).toBe("Couldn't use that invite. Try again.");
  });
});

describe('claimOnReturn (a kept invite is tried again when Mahi comes back to the front)', () => {
  const kept = {
    signedIn: true,
    pendingToken: 'ABC234',
    confirmedToken: 'ABC234',
    isClaiming: false,
  };

  it('tries again when the app comes back with an invite still kept', () => {
    expect(claimOnReturn('active', kept)).toBe(true);
  });
  it('waits for the app to be in front', () => {
    expect(claimOnReturn('background', kept)).toBe(false);
    expect(claimOnReturn('inactive', kept)).toBe(false);
  });
  it('does nothing without an invite, before sign-in, or while a claim is on its way', () => {
    expect(claimOnReturn('active', { ...kept, pendingToken: null })).toBe(false);
    expect(claimOnReturn('active', { ...kept, signedIn: false })).toBe(false);
    expect(claimOnReturn('active', { ...kept, isClaiming: true })).toBe(false);
  });
  it('never claims an invite nobody said yes to (a link opened while signed in)', () => {
    expect(claimOnReturn('active', { ...kept, confirmedToken: null })).toBe(false);
    expect(claimOnReturn('active', { ...kept, confirmedToken: 'OTHER2' })).toBe(false);
  });
});

describe('inviteAcceptLine (said on the sheet before a signed-in person accepts)', () => {
  it('an invite for a friend: following each other, and no tag', () => {
    expect(inviteAcceptLine({ tag: false })).toBe(
      'Accept and you’ll automatically follow each other.'
    );
  });

  it('a tag invite: following each other, then the 60 hours', () => {
    const line =
      'Accept and you’ll automatically follow each other. Their tag starts when you accept — you’ll have 60 hours to post back.';
    expect(inviteAcceptLine({ tag: true })).toBe(line);
    expect(inviteAcceptLine({})).toBe(line);
    expect(inviteAcceptLine({ tag: true, inviter: 'sam', followRequest: true })).toBe(line);
  });

  it('an invite for a friend from a private account: your follow will be a request', () => {
    expect(inviteAcceptLine({ tag: false, inviter: 'sam', followRequest: true })).toBe(
      '@sam approves followers — your follow will be a request.'
    );
  });
});

describe('inviteAsk (an invite link that arrives while someone is signed in)', () => {
  const waiting = {
    ready: true,
    pendingToken: 'ABC234',
    confirmedToken: null,
    previewChecked: true,
    preview: { open: true },
    isClaiming: false,
  };

  it('asks before anything is claimed', () => {
    expect(inviteAsk(waiting)).toBe('ask');
  });

  it('waits for the account, the invite and who sent it', () => {
    expect(inviteAsk({ ...waiting, ready: false })).toBe('wait');
    expect(inviteAsk({ ...waiting, pendingToken: null })).toBe('wait');
    expect(inviteAsk({ ...waiting, previewChecked: false, preview: null })).toBe('wait');
    expect(inviteAsk({ ...waiting, isClaiming: true })).toBe('wait');
  });

  it('does not ask again once said yes to (the sign-up card, or Accept)', () => {
    expect(inviteAsk({ ...waiting, confirmedToken: 'ABC234' })).toBe('wait');
  });

  it('a used invite, or one that could not be read, is let go instead of asked about', () => {
    expect(inviteAsk({ ...waiting, preview: { open: false } })).toBe('used');
    expect(inviteAsk({ ...waiting, preview: null })).toBe('unreadable');
  });
});

// The blue link pill on the setup's share screen shows the link as people say it.
describe('linkLabel', () => {
  it('drops the https:// and www. and any slash at the end', () => {
    expect(linkLabel('https://togethermahi.com/i/joe/ABC234')).toBe(
      'togethermahi.com/i/joe/ABC234'
    );
    expect(linkLabel('http://www.togethermahi.com/i/ABC234/')).toBe('togethermahi.com/i/ABC234');
  });
});

describe('personalLinkMessage', () => {
  const url = 'https://togethermahi.com/i/sam/K7M2QX';
  it('promises following each other from a public account', () => {
    expect(personalLinkMessage(url, { private: false, opener: 'hold' })).toBe(
      `Hold me accountable: do your Mahi with me. We’ll follow each other when you join.\n${url}`
    );
    expect(personalLinkMessage(url, { private: false, opener: 'join' })).toBe(
      `Join me on Mahi so we hold each other accountable. We’ll follow each other when you join.\n${url}`
    );
  });
  it('never promises a follow back a private account must approve', () => {
    const text = personalLinkMessage(url, { private: true, opener: 'hold' });
    expect(text).not.toContain('follow each other');
    expect(text).toBe(
      `Hold me accountable: do your Mahi with me. I’ll follow you when you join, and approve your follow.\n${url}`
    );
  });
});
