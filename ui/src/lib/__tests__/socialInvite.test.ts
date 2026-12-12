import { COLORS, SOCIAL_CARD } from '@/constants/tokens';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  INSTAGRAM_STORY_HINT,
  SNAPCHAT_SCHEME,
  instagramStoryUrl,
  sendSocialInvite,
  snapchatAttachUrl,
  socialInvitePath,
  storyCard,
  type SocialDeps,
} from '@/lib/socialInvite';
import { shareTargets } from '@/lib/shareSheet';

const LINK = 'https://togethermahi.com/i/joe/K7M2QX';

describe('Snapchat: the link goes on a snap (Creative Kit for the web, no app id)', () => {
  it('opens the scan link with the invite as its attachment, written safely', () => {
    expect(snapchatAttachUrl(LINK)).toBe(
      'https://snapchat.com/scan?attachmentUrl=https%3A%2F%2Ftogethermahi.com%2Fi%2Fjoe%2FK7M2QX'
    );
  });

  it('checks Snapchat is on the phone by its own scheme', () => {
    expect(SNAPCHAT_SCHEME).toBe('snapchat://');
  });

  it('takes the Snapchat path on both phones, with or without the native module', () => {
    for (const platform of ['ios', 'android'] as const) {
      for (const nativeShare of [true, false]) {
        expect(socialInvitePath('snapchat', { platform, metaAppId: null, nativeShare })).toBe(
          'snapchat-link'
        );
      }
    }
  });
});

describe('Instagram: the best real path per phone', () => {
  it('iPhone with the module and a Meta app id: the story composer', () => {
    expect(socialInvitePath('instagram', { platform: 'ios', metaAppId: '123', nativeShare: true })).toBe(
      'instagram-story'
    );
  });

  it('iPhone without a Meta app id: the phone’s share sheet', () => {
    expect(socialInvitePath('instagram', { platform: 'ios', metaAppId: null, nativeShare: true })).toBe(
      'share-sheet'
    );
    expect(socialInvitePath('instagram', { platform: 'ios', metaAppId: '  ', nativeShare: true })).toBe(
      'share-sheet'
    );
  });

  it('a build without the module: the phone’s share sheet', () => {
    expect(socialInvitePath('instagram', { platform: 'ios', metaAppId: '123', nativeShare: false })).toBe(
      'share-sheet'
    );
    expect(
      socialInvitePath('instagram', { platform: 'android', metaAppId: '123', nativeShare: false })
    ).toBe('share-sheet');
  });

  it('Android with the module: a chat in Instagram with the invite written (no app id needed)', () => {
    expect(
      socialInvitePath('instagram', { platform: 'android', metaAppId: null, nativeShare: true })
    ).toBe('instagram-direct');
  });

  it('opens the story composer with the Meta app id as the source', () => {
    expect(instagramStoryUrl('1234567890')).toBe(
      'instagram-stories://share?source_application=1234567890'
    );
    expect(instagramStoryUrl(' 12 34 ')).toBe('instagram-stories://share?source_application=12%2034');
  });

  it('tells how to add the link in a story, in plain words', () => {
    expect(INSTAGRAM_STORY_HINT).toBe('Link copied. In your story, add a link sticker and paste it.');
  });
});

describe('the story card', () => {
  it('says who invites, in Mahi’s type and colours', () => {
    expect(storyCard('joe')).toEqual({
      title: 'Join me on Mahi',
      line: '@joe',
      titleFont: TYPOGRAPHY.screenTitle.fontFamily,
      lineFont: TYPOGRAPHY.h2.fontFamily,
      titleSize: TYPOGRAPHY.screenTitle.fontSize,
      lineSize: TYPOGRAPHY.h2.fontSize,
      width: SOCIAL_CARD.width,
      height: SOCIAL_CARD.height,
      radius: SOCIAL_CARD.radius,
      padding: SOCIAL_CARD.padding,
      cardColor: COLORS.white,
      textColor: COLORS.offBlack,
      topColor: COLORS.accent,
      bottomColor: COLORS.accentText,
    });
  });

  it('falls back to the website when the username isn’t known', () => {
    expect(storyCard(null).line).toBe('togethermahi.com');
    expect(storyCard('  ').line).toBe('togethermahi.com');
  });

  it('has no capitals beyond the first word and the name', () => {
    expect(storyCard('joe').title).toMatch(/^[A-Z][a-z ]+Mahi$/);
  });
});

describe('the invite sheet’s buttons', () => {
  it('adds Snapchat and Instagram after Messages when the switch is on', () => {
    expect(shareTargets(true, true).map((t) => t.target)).toEqual([
      'copy',
      'whatsapp',
      'messages',
      'snapchat',
      'instagram',
      'more',
    ]);
    expect(shareTargets(true, true).map((t) => t.label)).toContain('Instagram');
  });

  it('keeps them out when the switch is off, as before', () => {
    expect(shareTargets(true, false).map((t) => t.target)).toEqual([
      'copy',
      'whatsapp',
      'messages',
      'more',
    ]);
    expect(shareTargets(false).map((t) => t.target)).toEqual(['whatsapp', 'messages', 'more']);
  });
});

describe('a tap on Snapchat or Instagram, and its fallbacks', () => {
  const MESSAGE = `Join me on Mahi: ${LINK}`;
  function deps(over: Partial<SocialDeps> = {}): SocialDeps & {
    opened: string[];
    sheets: number;
    reports: string[];
  } {
    const d = {
      opened: [] as string[],
      sheets: 0,
      reports: [] as string[],
      platform: 'ios' as const,
      metaAppId: '123' as string | null,
      username: 'joe' as string | null,
      message: MESSAGE,
      native: {
        shareInstagramStory: jest.fn(async () => true),
        shareInstagramDirect: jest.fn(async () => true),
      } as SocialDeps['native'],
      canOpen: jest.fn(async () => true),
      open: jest.fn(async (url: string) => {
        d.opened.push(url);
      }),
      shareSheet: jest.fn(async () => {
        d.sheets += 1;
        return true;
      }),
      report: jest.fn((reason: string) => {
        d.reports.push(reason);
      }),
      ...over,
    };
    return d;
  }

  it('Snapchat on the phone: opens Snapchat with the link to attach', async () => {
    const d = deps();
    await expect(sendSocialInvite('snapchat', LINK, d)).resolves.toEqual({
      went: true,
      path: 'snapchat-link',
    });
    expect(d.canOpen).toHaveBeenCalledWith('snapchat://');
    expect(d.opened).toEqual([snapchatAttachUrl(LINK)]);
    expect(d.sheets).toBe(0);
  });

  it('Snapchat not on the phone: the share sheet, nothing opened', async () => {
    const d = deps({ canOpen: jest.fn(async () => false) });
    await expect(sendSocialInvite('snapchat', LINK, d)).resolves.toEqual({
      went: true,
      path: 'share-sheet',
    });
    expect(d.opened).toEqual([]);
    expect(d.sheets).toBe(1);
  });

  it('Snapchat refuses to open: reported, then the share sheet', async () => {
    const d = deps({
      open: jest.fn(async () => {
        throw new Error('Unable to open URL: https://snapchat.com/scan?attachmentUrl=x');
      }),
    });
    const result = await sendSocialInvite('snapchat', LINK, d);
    expect(result.path).toBe('share-sheet');
    expect(d.sheets).toBe(1);
    expect(d.reports).toHaveLength(1);
    // The phone's reason without the invite link.
    expect(d.reports[0]).not.toContain('togethermahi');
  });

  it('Instagram on iPhone: the story composer with the card and the link', async () => {
    const d = deps();
    await expect(sendSocialInvite('instagram', LINK, d)).resolves.toEqual({
      went: true,
      path: 'instagram-story',
    });
    expect(d.native?.shareInstagramStory).toHaveBeenCalledWith(
      instagramStoryUrl('123'),
      LINK,
      storyCard('joe')
    );
    expect(d.sheets).toBe(0);
  });

  it('Instagram not on the iPhone: the share sheet', async () => {
    const d = deps({
      native: {
        shareInstagramStory: jest.fn(async () => false),
        shareInstagramDirect: jest.fn(async () => false),
      },
    });
    const result = await sendSocialInvite('instagram', LINK, d);
    expect(result.path).toBe('share-sheet');
    expect(d.sheets).toBe(1);
    expect(d.reports).toEqual([]);
  });

  it('Instagram’s native share throws: reported, then the share sheet', async () => {
    const d = deps({
      native: {
        shareInstagramStory: jest.fn(async () => {
          throw new Error('pasteboard');
        }),
        shareInstagramDirect: jest.fn(async () => true),
      },
    });
    const result = await sendSocialInvite('instagram', LINK, d);
    expect(result.path).toBe('share-sheet');
    expect(d.reports).toHaveLength(1);
  });

  it('Instagram without a Meta app id or the module: straight to the share sheet', async () => {
    for (const over of [{ metaAppId: null }, { native: null }] as Partial<SocialDeps>[]) {
      const d = deps(over);
      const result = await sendSocialInvite('instagram', LINK, d);
      expect(result.path).toBe('share-sheet');
      expect(d.sheets).toBe(1);
    }
  });

  it('Instagram on Android: a chat with the invite written', async () => {
    const d = deps({ platform: 'android', metaAppId: null });
    await expect(sendSocialInvite('instagram', LINK, d)).resolves.toEqual({
      went: true,
      path: 'instagram-direct',
    });
    expect(d.native?.shareInstagramDirect).toHaveBeenCalledWith(MESSAGE);
  });

  it('a share sheet closed without sharing reads as not sent', async () => {
    const d = deps({ canOpen: jest.fn(async () => false), shareSheet: jest.fn(async () => false) });
    await expect(sendSocialInvite('snapchat', LINK, d)).resolves.toEqual({
      went: false,
      path: 'share-sheet',
    });
  });
});
