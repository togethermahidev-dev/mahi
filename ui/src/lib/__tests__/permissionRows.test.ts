/**
 * "Mahi needs a few permissions" (owner, 2026-12-13, like Bump's): notifications, contacts, then
 * camera and microphone, one row at a time. Each row waits, is asked, then is allowed or refused;
 * a refused row's Tap to fix opens Settings on iPhone, and asks again on Android while it may.
 */
import {
  PERMISSION_ROWS,
  TAP_TO_FIX,
  bothReadings,
  continueShown,
  fixAction,
  notificationReading,
  initialRowState,
  phoneReading,
  recheckRow,
  rowAccessibility,
  rowLine,
  rowMoment,
  rowToAsk,
  shownRows,
  visibleRowCount,
  type PhoneReading,
  type RowState,
} from '../permissionRows';

const allowed: PhoneReading = { answer: 'allowed', canAskAgain: true };
const refused: PhoneReading = { answer: 'refused', canAskAgain: false };
const refusedAskable: PhoneReading = { answer: 'refused', canAskAgain: true };
const unasked: PhoneReading = { answer: 'unasked', canAskAgain: true };

describe('the rows', () => {
  it('are notifications, contacts, then camera and microphone, in Mahi’s words', () => {
    expect(PERMISSION_ROWS.map((r) => [r.key, r.title, r.line])).toEqual([
      ['notifications', 'Notifications', 'So you know when you’re tagged'],
      ['contacts', 'Contacts', 'To find your mates'],
      ['camera', 'Camera and microphone', 'To post your Mahi'],
    ]);
  });

  it('leave out a row this build cannot ask for (no contacts module)', () => {
    expect(
      shownRows({ notifications: true, contacts: false, camera: true }).map((r) => r.key)
    ).toEqual(['notifications', 'camera']);
    expect(shownRows({ notifications: true, contacts: true, camera: true })).toHaveLength(3);
  });
});

describe('what the phone says', () => {
  it('allowed, including iPhone’s limited contacts', () => {
    expect(phoneReading({ status: 'granted', granted: true, canAskAgain: true })).toEqual(allowed);
    expect(
      phoneReading({
        status: 'denied',
        granted: false,
        canAskAgain: true,
        accessPrivileges: 'limited',
      })
    ).toEqual(allowed);
  });

  it('not asked yet, or refused (and whether the phone may ask again)', () => {
    expect(phoneReading({ status: 'undetermined', granted: false, canAskAgain: true })).toEqual(
      unasked
    );
    expect(phoneReading({ status: 'denied', granted: false, canAskAgain: false })).toEqual(refused);
    expect(phoneReading({ status: 'denied', granted: false, canAskAgain: true })).toEqual(
      refusedAskable
    );
  });

  it('camera and microphone make one row: both allowed, else any refusal, else not asked', () => {
    expect(bothReadings(allowed, allowed)).toEqual(allowed);
    expect(bothReadings(allowed, unasked)).toEqual(unasked);
    expect(bothReadings(refused, allowed)).toEqual(refused);
    expect(bothReadings(unasked, refusedAskable)).toEqual(refusedAskable);
    // Asking again only helps if every refused half may still be asked.
    expect(bothReadings(refusedAskable, refused)).toEqual(refused);
  });
});

describe('row states', () => {
  it('start from what the phone already says', () => {
    expect(initialRowState(allowed)).toBe('allowed');
    expect(initialRowState(refused)).toBe('refused');
    expect(initialRowState(refusedAskable)).toBe('refused');
    expect(initialRowState(unasked)).toBe('waiting');
  });

  it('show one more row each time the one above is answered', () => {
    expect(visibleRowCount(['waiting', 'waiting', 'waiting'])).toBe(1);
    expect(visibleRowCount(['asking', 'waiting', 'waiting'])).toBe(1);
    expect(visibleRowCount(['allowed', 'waiting', 'waiting'])).toBe(2);
    expect(visibleRowCount(['refused', 'allowed', 'waiting'])).toBe(3);
    expect(visibleRowCount(['allowed', 'allowed', 'allowed'])).toBe(3);
    expect(visibleRowCount([])).toBe(0);
  });

  it('never hide a row once shown: a refused row asked again (Android) keeps the rows below', () => {
    expect(visibleRowCount(['asking', 'allowed', 'waiting'], 3)).toBe(3);
    expect(visibleRowCount(['allowed', 'waiting', 'waiting'], 1)).toBe(2);
  });

  it('ask one row at a time: the first waiting row with every row above answered', () => {
    expect(rowToAsk(['waiting', 'waiting', 'waiting'])).toBe(0);
    expect(rowToAsk(['allowed', 'waiting', 'waiting'])).toBe(1);
    expect(rowToAsk(['refused', 'refused', 'waiting'])).toBe(2);
    expect(rowToAsk(['asking', 'waiting', 'waiting'])).toBeNull();
    expect(rowToAsk(['allowed', 'asking', 'waiting'])).toBeNull();
    expect(rowToAsk(['allowed', 'refused', 'allowed'])).toBeNull();
  });

  it('show Continue once every row is answered; a refused row does not block it', () => {
    expect(continueShown(['allowed', 'allowed', 'allowed'])).toBe(true);
    expect(continueShown(['refused', 'allowed', 'refused'])).toBe(true);
    expect(continueShown(['allowed', 'asking', 'waiting'])).toBe(false);
    expect(continueShown(['allowed', 'allowed', 'waiting'])).toBe(false);
    expect(continueShown([])).toBe(false);
  });
});

describe('back from Settings (the app comes to the front)', () => {
  it('a row turned on in Settings becomes allowed', () => {
    expect(recheckRow('refused', allowed)).toBe('allowed');
    expect(recheckRow('waiting', allowed)).toBe('allowed');
  });

  it('a row being asked is left alone: the phone’s own box also sends the app to the back', () => {
    expect(recheckRow('asking', allowed)).toBe('asking');
    expect(recheckRow('asking', refused)).toBe('asking');
  });

  it('a refused row stays refused while the phone still says no, even where it may ask again', () => {
    expect(recheckRow('refused', refused)).toBe('refused');
    expect(recheckRow('refused', unasked)).toBe('refused');
    expect(recheckRow('waiting', unasked)).toBe('waiting');
  });

  it('a row switched off in Settings turns refused', () => {
    expect(recheckRow('allowed', refused)).toBe('refused');
    expect(recheckRow('allowed', allowed)).toBe('allowed');
  });
});

describe('what each change plays', () => {
  it('the thank-you scribble when a row turns allowed, from asking or from Settings', () => {
    expect(rowMoment('asking', 'allowed')).toBe('allowed');
    expect(rowMoment('refused', 'allowed')).toBe('allowed');
    expect(rowMoment('waiting', 'allowed')).toBe('allowed');
  });

  it('the doodle burst only when the phone’s box was just answered no', () => {
    expect(rowMoment('asking', 'refused')).toBe('refused');
    expect(rowMoment('allowed', 'refused')).toBeNull();
    expect(rowMoment('refused', 'refused')).toBeNull();
  });

  it('nothing for no change', () => {
    const states: RowState[] = ['waiting', 'asking', 'allowed', 'refused'];
    for (const s of states) expect(rowMoment(s, s)).toBeNull();
    expect(rowMoment('waiting', 'asking')).toBeNull();
  });
});

describe('Tap to fix', () => {
  it('on iPhone always opens Mahi’s page in Settings: Apple never shows its box twice', () => {
    expect(fixAction('ios', true)).toBe('settings');
    expect(fixAction('ios', false)).toBe('settings');
  });

  it('on Android asks again while the phone allows it, then opens Settings', () => {
    expect(fixAction('android', true)).toBe('ask');
    expect(fixAction('android', false)).toBe('settings');
  });
});

describe('words and accessibility', () => {
  const contacts = PERMISSION_ROWS[1]!;

  it('the small line becomes Tap to fix once refused', () => {
    expect(TAP_TO_FIX).toBe('Tap to fix');
    expect(rowLine(contacts, 'refused')).toBe('Tap to fix');
    expect(rowLine(contacts, 'waiting')).toBe('To find your mates');
    expect(rowLine(contacts, 'allowed')).toBe('To find your mates');
  });

  it('reads as a switch with its state, and says Tap to fix when refused', () => {
    expect(rowAccessibility(contacts, 'allowed')).toEqual({
      label: 'Contacts, To find your mates',
      checked: true,
      hint: undefined,
      busy: false,
    });
    expect(rowAccessibility(contacts, 'refused')).toEqual({
      label: 'Contacts, To find your mates',
      checked: false,
      hint: 'Tap to fix',
      busy: false,
    });
    expect(rowAccessibility(contacts, 'asking').busy).toBe(true);
  });
});

describe('notificationReading', () => {
  it('reads allowed, provisional as allowed, and never asked', () => {
    expect(notificationReading({ status: 'granted', granted: true, canAskAgain: true })).toEqual({
      answer: 'allowed',
      canAskAgain: true,
    });
    expect(
      notificationReading({ status: 'denied', granted: false, canAskAgain: true }, true)
    ).toEqual({ answer: 'allowed', canAskAgain: true });
    expect(
      notificationReading({ status: 'undetermined', granted: false, canAskAgain: true })
    ).toEqual({ answer: 'unasked', canAskAgain: true });
  });
  it('keeps a refusal Android may still ask again as refused, so Tap to fix asks', () => {
    const reading = notificationReading({ status: 'denied', granted: false, canAskAgain: true });
    expect(reading).toEqual({ answer: 'refused', canAskAgain: true });
    expect(fixAction('android', reading.canAskAgain)).toBe('ask');
    const final = notificationReading({ status: 'denied', granted: false, canAskAgain: false });
    expect(fixAction('android', final.canAskAgain)).toBe('settings');
  });
});
