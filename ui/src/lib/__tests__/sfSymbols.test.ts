import fs from 'fs';
import path from 'path';
import {
  symbolsAvailable,
  SF_SYMBOLS,
  sfSymbolFor,
  materialAvailable,
  MATERIAL_SYMBOLS,
  materialSymbolFor,
} from '../sfSymbols';

describe('symbolsAvailable — iPhone AND the symbols native module in this build', () => {
  it('is on when both are true', () => {
    expect(symbolsAvailable('ios', true)).toBe(true);
  });

  // Build 10 gets OTA updates too but has no symbols module: it must keep today's drawings.
  it('is off on a build without the native module', () => {
    expect(symbolsAvailable('ios', false)).toBe(false);
  });

  it('is off on Android and web, whatever else is true', () => {
    expect(symbolsAvailable('android', true)).toBe(false);
    expect(symbolsAvailable('web', true)).toBe(false);
  });
});

describe('SF_SYMBOLS — which Apple icon replaces each drawing', () => {
  it('maps the plain icons to their Apple equivalents', () => {
    expect(SF_SYMBOLS).toEqual({
      search: 'magnifyingglass',
      camera: 'camera',
      feed: 'text.alignleft',
      profile: 'person',
      settings: 'gearshape',
      notifications: 'bell',
      heart: 'heart',
      heartFilled: 'heart.fill',
      video: 'video',
      soundOn: 'speaker.wave.2',
      soundOff: 'speaker.slash',
      more: 'ellipsis',
      // The composers' emoji button and, while emoji is up, its way back to letters.
      emoji: 'face.smiling',
      keyboard: 'keyboard',
      // Settings' light / dark switch: the mode you're in.
      themeLight: 'sun.max',
      themeDark: 'moon',
      // The one padlock for every locked state (owner, 2026-10-08).
      lock: 'lock',
      // Brand "echo" drawings (blue offset layer, like the MAHI logo) have no Apple match.
      like: null,
      comment: null,
      messages: null,
      flashOff: 'bolt.slash',
      flashOn: 'bolt.fill',
      flashAuto: 'bolt.badge.a',
      flipCamera: 'arrow.triangle.2.circlepath.camera',
      share: 'square.and.arrow.up',
      copy: 'doc.on.doc',
      link: 'link',
      invite: 'person.badge.plus',
      info: 'info.circle',
      arrowUp: 'arrow.up',
      avatar: 'person.fill',
      back: 'chevron.left',
      close: 'xmark',
      chevron: 'chevron.right',
      // The setup's share-link screen: a closed envelope.
      mail: 'envelope.fill',
      // Sign-up's "Hold tight…" picture and the tick on the right code.
      thumbsUp: 'hand.thumbsup.fill',
      tick: 'checkmark',
    });
  });
});

describe('sfSymbolFor — the symbol to show, or null to keep the drawing', () => {
  it('gives the symbol when symbols are available', () => {
    expect(sfSymbolFor('search', true)).toBe('magnifyingglass');
    expect(sfSymbolFor('heartFilled', true)).toBe('heart.fill');
  });

  it('keeps the drawing when symbols are not available', () => {
    expect(sfSymbolFor('search', false)).toBeNull();
    expect(sfSymbolFor('heartFilled', false)).toBeNull();
  });

  it('always keeps the brand echo drawings', () => {
    expect(sfSymbolFor('comment', true)).toBeNull();
    expect(sfSymbolFor('messages', true)).toBeNull();
    expect(sfSymbolFor('like', true)).toBeNull();
  });
});

describe('SF_SYMBOLS — the icons beyond ScreenIcons (camera, invites, profile)', () => {
  it('maps each to the agreed Apple icon', () => {
    expect(SF_SYMBOLS.flashOff).toBe('bolt.slash');
    // "On" stays solid as in the drawing, so it never looks like "auto".
    expect(SF_SYMBOLS.flashOn).toBe('bolt.fill');
    expect(SF_SYMBOLS.flashAuto).toBe('bolt.badge.a');
    expect(SF_SYMBOLS.flipCamera).toBe('arrow.triangle.2.circlepath.camera');
    expect(SF_SYMBOLS.share).toBe('square.and.arrow.up');
    expect(SF_SYMBOLS.copy).toBe('doc.on.doc');
    expect(SF_SYMBOLS.link).toBe('link');
    expect(SF_SYMBOLS.invite).toBe('person.badge.plus');
    expect(SF_SYMBOLS.info).toBe('info.circle');
    expect(SF_SYMBOLS.arrowUp).toBe('arrow.up');
    expect(SF_SYMBOLS.avatar).toBe('person.fill');
  });
});

describe('materialAvailable — Android AND the font loader in this build', () => {
  it('is on only on Android with the font loader', () => {
    expect(materialAvailable('android', true)).toBe(true);
    expect(materialAvailable('android', false)).toBe(false);
    expect(materialAvailable('ios', true)).toBe(false);
    expect(materialAvailable('web', true)).toBe(false);
  });
});

describe('MATERIAL_SYMBOLS — which Material icon replaces each drawing on Android', () => {
  it('maps the plain icons to Material names', () => {
    const names = Object.fromEntries(
      Object.entries(MATERIAL_SYMBOLS).map(([k, v]) => [k, v ? v.name : null])
    );
    expect(names).toEqual({
      search: 'search',
      camera: 'photo_camera',
      feed: 'format_align_left',
      profile: 'person',
      settings: 'settings',
      notifications: 'notifications',
      // Material's font has no filled heart, so both hearts stay drawn: liking never changes style.
      heart: null,
      heartFilled: null,
      video: 'videocam',
      soundOn: 'volume_up',
      soundOff: 'volume_off',
      more: 'more_horiz',
      emoji: 'mood',
      keyboard: 'keyboard',
      themeLight: 'light_mode',
      themeDark: 'dark_mode',
      lock: 'lock',
      like: null,
      comment: null,
      messages: null,
      flashOff: 'flash_off',
      flashOn: 'flash_on',
      flashAuto: 'flash_auto',
      flipCamera: 'cameraswitch',
      share: 'share',
      copy: 'content_copy',
      link: 'link',
      invite: 'person_add',
      info: 'info',
      arrowUp: 'arrow_upward',
      // A filled person on a coloured circle: the font's person is an outline, so the drawing stays.
      avatar: null,
      back: 'arrow_back',
      close: 'close',
      chevron: 'chevron_right',
      mail: 'mail',
      thumbsUp: 'thumb_up',
      tick: 'check',
    });
  });

  it('carries the right character for each name (checked against the font map)', () => {
    const symbolsFile = path.join(
      path.dirname(require.resolve('expo-symbols/package.json')),
      'build/android/symbols.json'
    );
    const codes = JSON.parse(fs.readFileSync(symbolsFile, 'utf8')) as Record<string, number>;
    for (const entry of Object.values(MATERIAL_SYMBOLS)) {
      if (entry) expect([entry.name, entry.codepoint]).toEqual([entry.name, codes[entry.name]]);
    }
  });
});

describe('materialSymbolFor — the Material glyph to show, or null to keep the drawing', () => {
  it('gives the glyph when available', () => {
    expect(materialSymbolFor('search', true)).toBe(String.fromCharCode(59574));
  });

  it('keeps the drawing when not available, and always for the brand echo drawings', () => {
    expect(materialSymbolFor('search', false)).toBeNull();
    expect(materialSymbolFor('comment', true)).toBeNull();
    expect(materialSymbolFor('heartFilled', true)).toBeNull();
  });
});
