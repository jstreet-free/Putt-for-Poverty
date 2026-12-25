import { useState, useEffect } from 'react';
import { ArrowDown, ArrowUp, Calendar, CheckCircle, Heart, CreditCard, Plus, Quote, RotateCcw, Save, Target, Trash2 } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { EventSettings } from '../../types';
import { subscribeToEventSettings, updateEventSettings, DEFAULT_EVENT_SETTINGS } from '../../lib/eventSettingsService';
import { eventWindow, GRACE_HOURS } from '../../lib/roundRules';
import { formatEventDates } from '../../lib/eventStage';
import { formatDay } from '../../lib/roundsMap';
import { DEFAULT_GOAL_GBP, DEFAULT_MOTIVATION_LINES, ROUND_PRICE_GBP, useEventStats } from '../../lib/eventPromo';
import { inTestMode, testModeEnds } from '../../lib/testMode';

// The Event Week dates, the lines that rotate under the Home countdown, and
// money raised outside the app. Each card saves on its own.

const MAX_LINES = 20;
const MAX_LINE_LENGTH = 160;

export function AdminEventSettings() {
  const [settings, setSettings] = useState<EventSettings>(DEFAULT_EVENT_SETTINGS);
  const [loading, setLoading] = useState(true);

  useEffect(() => subscribeToEventSettings((s) => {
    setSettings(s);
    setLoading(false);
  }), []);

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tighter flex items-center gap-2">
          <Calendar size={24} className="text-blue-600" />
          Event Settings
        </h2>
        <p className="text-slate-500 font-medium text-sm">Payments, the Event Week dates, the countdown lines on the homepage, and the money raised.</p>
      </div>

      {loading ? (
        <div className="text-slate-400 font-bold p-8 text-center bg-white rounded-3xl border-2 border-slate-100">Loading...</div>
      ) : (
        <>
          <PaymentsCard settings={settings} />
          <DatesCard settings={settings} />
          <LinesCard settings={settings} />
          <RaisedCard settings={settings} />
          <GoalCard settings={settings} />
        </>
      )}
    </div>
  );
}

function useSave() {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(false);
  const save = async (updates: Partial<EventSettings>) => {
    setSaving(true);
    setSaved(false);
    setError(false);
    try {
      await updateEventSettings(updates, auth.currentUser?.uid);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      console.error(err);
      setError(true);
    } finally {
      setSaving(false);
    }
  };
  return { saving, saved, error, save };
}

function SaveButton({ disabled, saving, saved, error }: { disabled: boolean; saving: boolean; saved: boolean; error: boolean }) {
  return (
    <>
    {error && <p className="text-xs font-bold text-red-600">That couldn't be saved. Check your connection and try again.</p>}
    <button
      type="submit"
      disabled={disabled || saving}
      className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white p-3 rounded-xl font-black uppercase text-sm hover:bg-blue-700 transition-colors disabled:opacity-50"
    >
      {saved ? <CheckCircle size={16} /> : <Save size={16} />}
      {saving ? 'Saving...' : saved ? 'Saved!' : 'Save Changes'}
    </button>
    </>
  );
}

const card = 'bg-white p-6 rounded-3xl border-2 border-slate-100 shadow-sm space-y-5';
const label = 'text-[10px] font-black text-slate-400 uppercase tracking-widest pl-1';
const input = 'w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-3 font-bold text-slate-900 focus:border-blue-500 outline-none transition-colors';

// ---------------------------------------------------------------------------

function DatesCard({ settings }: { settings: EventSettings }) {
  const [form, setForm] = useState({ startDate: settings.startDate, endDate: settings.endDate });
  useEffect(() => setForm({ startDate: settings.startDate, endDate: settings.endDate }), [settings.startDate, settings.endDate]);
  const { save, ...status } = useSave();

  const week = eventWindow(form);
  const backwards = !!form.startDate && !!form.endDate && form.endDate.slice(0, 10) < form.startDate.slice(0, 10);
  const dirty = form.startDate !== settings.startDate || form.endDate !== settings.endDate;

  return (
    <form onSubmit={(e) => { e.preventDefault(); save({ startDate: form.startDate, endDate: form.endDate }); }} className={card}>
      <h3 className="font-black text-slate-800 uppercase tracking-tighter flex items-center gap-2"><Calendar size={18} className="text-blue-600" /> Event Week dates</h3>
      <div className="grid grid-cols-2 gap-4">
        {(['startDate', 'endDate'] as const).map((key) => (
          <div key={key} className="space-y-1">
            <label className={label}>{key === 'startDate' ? 'Event Week starts' : 'Event Week ends'}</label>
            <input
              type="date"
              required
              value={form[key] ? form[key]!.slice(0, 10) : ''}
              onChange={(e) => setForm({ ...form, [key]: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
              className={input}
            />
          </div>
        ))}
      </div>
      {backwards ? (
        <p className="text-xs font-bold text-red-600">The end date is before the start date.</p>
      ) : week ? (
        <div className="text-xs font-bold text-slate-600 bg-slate-50 rounded-xl p-3 space-y-1">
          <p>The homepage shows: <span className="text-slate-900">{formatEventDates(week.startDay, week.endDay)}</span></p>
          <p>
            Rounds played from {formatDay(week.startDay)} to {formatDay(week.endDay)} count. Players can submit them until{' '}
            {new Date(week.deadline).toLocaleString()}, a {GRACE_HOURS}-hour Grace Period after the last day.
          </p>
        </div>
      ) : null}
      <p className="text-[10px] text-slate-400 font-medium">
        Both dates are needed before anyone can submit a round. The homepage countdown runs to midnight UK time on the first day.
      </p>
      <SaveButton disabled={!dirty || !week} {...status} />
    </form>
  );
}

// ---------------------------------------------------------------------------

function LinesCard({ settings }: { settings: EventSettings }) {
  const stored = settings.motivationLines;
  const [lines, setLines] = useState<string[]>(stored ?? DEFAULT_MOTIVATION_LINES);
  useEffect(() => setLines(stored ?? DEFAULT_MOTIVATION_LINES), [stored]);
  const { save, ...status } = useSave();

  const cleaned = lines.map((l) => l.trim()).filter(Boolean);
  const dirty = JSON.stringify(cleaned) !== JSON.stringify(stored ?? null);
  const tooLong = lines.some((l) => l.trim().length > MAX_LINE_LENGTH);

  const update = (i: number, value: string) => setLines(lines.map((l, j) => (j === i ? value : l)));
  const move = (i: number, by: number) => {
    const next = [...lines];
    const [item] = next.splice(i, 1);
    next.splice(i + by, 0, item);
    setLines(next);
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); save({ motivationLines: cleaned }); }} className={card}>
      <div className="space-y-1">
        <h3 className="font-black text-slate-800 uppercase tracking-tighter flex items-center gap-2"><Quote size={18} className="text-orange-500" /> Countdown lines</h3>
        <p className="text-xs font-medium text-slate-500">
          These rotate under the homepage countdown, one every 5 seconds, in this order.
          {!stored && ' You are seeing the starter lines: save to make them yours.'}
          {stored && stored.length === 0 && ' The list is empty, so no lines show.'}
        </p>
      </div>
      <ol className="space-y-2">
        {lines.map((line, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="w-6 pt-3 text-xs font-black text-slate-300 text-right">{i + 1}</span>
            <textarea
              value={line}
              onChange={(e) => update(i, e.target.value)}
              rows={2}
              maxLength={MAX_LINE_LENGTH + 40}
              className={`flex-1 bg-slate-50 border-2 rounded-xl p-2.5 text-sm font-bold text-slate-900 outline-none resize-none ${line.trim().length > MAX_LINE_LENGTH ? 'border-red-300' : 'border-slate-100 focus:border-blue-500'}`}
            />
            <div className="flex flex-col gap-1">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30" aria-label="Move up"><ArrowUp size={14} /></button>
              <button type="button" disabled={i === lines.length - 1} onClick={() => move(i, 1)} className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30" aria-label="Move down"><ArrowDown size={14} /></button>
            </div>
            <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="p-2 mt-1 rounded-lg text-red-500 hover:bg-red-50" aria-label="Delete line">
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ol>
      {tooLong && <p className="text-xs font-bold text-red-600">Keep each line to {MAX_LINE_LENGTH} characters so it fits on a phone.</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={lines.length >= MAX_LINES}
          onClick={() => setLines([...lines, ''])}
          className="flex items-center gap-1.5 bg-slate-100 text-slate-700 px-4 py-2 rounded-xl font-black text-xs uppercase hover:bg-slate-200 disabled:opacity-40"
        >
          <Plus size={14} /> Add a line
        </button>
        <button
          type="button"
          onClick={() => setLines(DEFAULT_MOTIVATION_LINES)}
          className="flex items-center gap-1.5 text-slate-500 px-4 py-2 rounded-xl font-black text-xs uppercase hover:bg-slate-100"
        >
          <RotateCcw size={14} /> Starter lines
        </button>
      </div>
      <SaveButton disabled={(!dirty && !!stored) || tooLong} {...status} />
    </form>
  );
}

// ---------------------------------------------------------------------------

function RaisedCard({ settings }: { settings: EventSettings }) {
  const [value, setValue] = useState(settings.raisedElsewhere?.toString() ?? '');
  useEffect(() => setValue(settings.raisedElsewhere?.toString() ?? ''), [settings.raisedElsewhere]);
  const { save, ...status } = useSave();
  const stats = useEventStats(0);

  const amount = value.trim() === '' ? 0 : Number(value);
  const valid = Number.isFinite(amount) && amount >= 0 && amount <= 10_000_000;
  const dirty = amount !== (settings.raisedElsewhere ?? 0);

  return (
    <form onSubmit={(e) => { e.preventDefault(); save({ raisedElsewhere: Math.round(amount) }); }} className={card}>
      <div className="space-y-1">
        <h3 className="font-black text-slate-800 uppercase tracking-tighter flex items-center gap-2"><Heart size={18} className="text-orange-500" /> Money raised</h3>
        <p className="text-xs font-medium text-slate-500">
          The homepage shows "£ raised so far": real card payments for rounds (£{ROUND_PRICE_GBP} each) plus what you enter here for donations and
          sponsorship raised outside the app. Credits you give players by hand don't count. Real card payments so far:{' '}
          <b className="text-slate-800">£{stats.paid.toLocaleString('en-GB')}</b>. Test payments: £{stats.testPaid.toLocaleString('en-GB')}, never added to the total.
        </p>
      </div>
      <div className="space-y-1">
        <label className={label}>Raised elsewhere (£)</label>
        <input type="number" min={0} step={1} value={value} onChange={(e) => setValue(e.target.value)} placeholder="0" className={input} />
      </div>
      {valid && (
        <p className="text-xs font-bold text-slate-600">Homepage total: £{(stats.paid + Math.round(amount)).toLocaleString('en-GB')}</p>
      )}
      <SaveButton disabled={!dirty || !valid} {...status} />
    </form>
  );
}

// ---------------------------------------------------------------------------

// Test Mode on or off. Real payments need the live Stripe key on the server
// too; without it nobody can pay, so switching on early charges no one.
function PaymentsCard({ settings }: { settings: EventSettings }) {
  const test = inTestMode(settings);
  const [ends, setEnds] = useState(testModeEnds(settings));
  useEffect(() => setEnds(testModeEnds(settings)), [settings.testModeEnds]);
  const { save, ...status } = useSave();

  const turnOn = () => {
    if (window.confirm(
      `Turn on real payments? Players will be charged £${ROUND_PRICE_GBP} a round from now on, and the test mode bar goes away. `
      + 'Rounds bought or given while testing stay on players\' accounts: take them back under Participants if they should start from zero.',
    )) save({ realPayments: true });
  };
  const turnOff = () => {
    if (window.confirm('Go back to test mode? Nobody will be charged real money, and the test mode bar comes back.')) save({ realPayments: false });
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); save({ testModeEnds: ends }); }} className={card}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-black text-slate-800 uppercase tracking-tighter flex items-center gap-2"><CreditCard size={18} className="text-emerald-600" /> Payments</h3>
        <span className={`text-xs font-black px-3 py-1 rounded-full ${test ? 'bg-amber-200 text-amber-950' : 'bg-emerald-100 text-emerald-800'}`}>{test ? 'Test mode' : 'Real payments on'}</span>
      </div>
      {test ? (
        <>
          <p className="text-xs font-medium text-slate-500">
            No real money can be taken. Everyone sees a bar saying so, with a countdown to the day below. That day is only a reminder: test mode goes on until you turn on real payments here.
          </p>
          <div className="space-y-1">
            <label htmlFor="test-mode-ends" className={label}>Test mode ends</label>
            <input id="test-mode-ends" type="date" required value={ends} onChange={(e) => setEnds(e.target.value)} className={input} />
          </div>
          <SaveButton disabled={!ends || ends === testModeEnds(settings)} {...status} />
          <button type="button" onClick={turnOn} disabled={status.saving} className="w-full border-2 border-emerald-600 text-emerald-700 p-3 rounded-xl font-black uppercase text-sm hover:bg-emerald-50 disabled:opacity-50">
            Turn on real payments
          </button>
        </>
      ) : (
        <>
          <p className="text-xs font-medium text-slate-500">Players are charged £{ROUND_PRICE_GBP} for each round.</p>
          {status.error && <p className="text-xs font-bold text-red-600">That couldn't be saved. Try again.</p>}
          <button type="button" onClick={turnOff} disabled={status.saving} className="w-full border-2 border-slate-200 text-slate-600 p-3 rounded-xl font-black uppercase text-sm hover:bg-slate-50 disabled:opacity-50">
            Go back to test mode
          </button>
        </>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------

function GoalCard({ settings }: { settings: EventSettings }) {
  const current = settings.goalGbp ?? DEFAULT_GOAL_GBP;
  const [value, setValue] = useState(String(current));
  useEffect(() => setValue(String(current)), [current]);
  const { save, ...status } = useSave();
  const goal = Number(value);
  const valid = Number.isInteger(goal) && goal >= 1 && goal <= 10_000_000;
  return (
    <form onSubmit={(e) => { e.preventDefault(); save({ goalGbp: goal }); }} className={card}>
      <div className="space-y-1">
        <h3 className="font-black text-slate-800 uppercase tracking-tighter flex items-center gap-2"><Target size={18} className="text-emerald-600" /> Goal</h3>
        <p className="text-xs font-medium text-slate-500">The homepage shows how close the money raised is to this.</p>
      </div>
      <div className="space-y-1">
        <label htmlFor="goal" className={label}>Goal (£)</label>
        <input id="goal" type="number" min={1} step={1} value={value} onChange={(e) => setValue(e.target.value)} className={input} />
      </div>
      <SaveButton disabled={!valid || goal === current} {...status} />
    </form>
  );
}
