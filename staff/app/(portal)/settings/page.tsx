import { requireStaff } from '@/lib/staff';
import { SETTINGS, settingValueText, type SettingRow } from '@/lib/settings';
import { ErrorNote, PageTitle } from '@/components/bits';
import { SettingForm } from '@/components/SettingForm';
import { cardClass } from '@/components/styles';

// The server values staff may tune (staff_get_app_settings). Every staff member sees them; only
// admins change them, one at a time, with a note that goes in the audit log. Version numbers, the
// update gate and switches are not here: those stay with the owner.
export default async function SettingsPage() {
  const { db, role } = await requireStaff();
  const { data, error } = await db.rpc('staff_get_app_settings');
  const rows = ((data ?? []) as SettingRow[]).filter((r) => Object.hasOwn(SETTINGS, r.key));
  const admin = role === 'admin';

  return (
    <>
      <PageTitle
        title="App settings"
        intro={
          admin
            ? 'Server values that shape the app for everyone. Each change needs a note and goes in the audit log.'
            : 'Server values that shape the app for everyone. Only admins can change them.'
        }
      />
      {error ? (
        <ErrorNote message={`Couldn't load the settings. Try again in a moment. (${error.message})`} />
      ) : (
        <ul className="flex flex-col gap-s12">
          {rows.map((row) => {
            const info = SETTINGS[row.key];
            return (
              <li key={row.key} className={`${cardClass} flex flex-col gap-s8`}>
                <div className="flex flex-wrap items-baseline justify-between gap-s8">
                  <h2 className="text-f17 font-medium">{info.name}</h2>
                  <p className="text-f17 font-semi-bold">{settingValueText(row.value, row.unit)}</p>
                </div>
                <p className="text-f14">{info.help}</p>
                <p className="text-f13 text-grey888">
                  {`Allowed: ${settingValueText(row.min_value, row.unit)} to ${settingValueText(row.max_value, row.unit)}`}
                </p>
                {admin && <SettingForm row={row} name={info.name} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
