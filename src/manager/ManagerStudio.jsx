import React, { useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { classClock, formatDateTime, formatDay, localDate } from '../studio/http.js';
import { decimal, Feedback, Field, Result, price, useManagerAction, useManagerData } from './ManagerData.jsx';
import { displayDate } from './ManagerMembers.jsx';

const months = () => localDate().slice(0, 7);
const pct = value => value == null ? '—' :
  new Intl.NumberFormat('ro-RO', { style: 'percent', maximumFractionDigits: 2 }).format(Number(value));
const weekdays = ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică'];
const windowTime = value => [Math.floor(value / 60), value % 60].map(unit => String(unit).padStart(2, '0')).join(':');

function Catalog({ catalog, retry, onEdit }) {
  const sources = [
    ['NOR', 'Ofertă NOR consemnată în interviu', 'Serviciile și pachetele documentate pentru studioul consultat.'],
    ['ACADEMIC', 'Produse academice AMA Pilates · P35', 'Produse și tarife folosite pentru scenariile academice.'],
  ];
  return <section className="pane content-card catalog-source" id="catalog">
    <h3>Catalog comercial</h3>
    <Result result={catalog} retry={retry}>
      {sources.map(([source, label, caption]) => {
        const plans = (catalog.data?.services ?? []).flatMap(service => service.plans.filter(item => item.source === source));
        return <details key={source} className="source-group" open>
          <summary>{label}</summary><p className="small muted">{caption}</p>
          {plans.length ? plans.map(item => <div className="data-row" key={item.id}>
            <div><strong>{item.name}</strong>
              {item.unavailableReason === 'OFF_PEAK_NOT_CONFIGURED' && <p className="small muted">Ferestre off-peak neconfigurate</p>}
              {item.type === 'OFF_PEAK' && <button className="button secondary" type="button" onClick={() => onEdit('offpeak', item)}>
                Ferestre off-peak
              </button>}
            </div><span className="ledger-number">{price(item.price, item.currency)}</span>
          </div>) : <p className="small muted">Nicio ofertă disponibilă.</p>}
        </details>;
      })}
    </Result>
  </section>;
}

function EditOffPeak({ plan, close, saved }) {
  const windows = useManagerData('/settings/off-peak');
  const current = windows.data?.plans.find(item => item.planId === plan.id)?.windows ?? [];
  const [updates, setUpdates] = useState(null);
  const action = useManagerAction();
  const values = updates ?? current;
  const fromTime = value => {
    const [hour, mins] = value.split(':').map(Number);
    return hour * 60 + mins;
  };
  function change(index, field, value) {
    setUpdates(values.map((item, position) => position === index ? { ...item, [field]: Number(value) } : item));
  }
  return <StudioDialog onDismiss={() => { if (!action.busy) close(); }}>
    <div className="dialog-body simple"><h2 id="dialog-title">Ferestre off-peak</h2><p>{plan.name}</p>
      {windows.pending && <p role="status">Se încarcă ferestrele…</p>}
      <Feedback error={windows.error ? 'Ferestrele nu au putut fi încărcate. Redeschide dialogul.' : action.error} />
      {windows.data && <form className="access-form" onSubmit={event => {
        event.preventDefault();
        void action.run('/settings/off-peak', { planId: plan.id, windows: values }, saved, 'PUT');
      }}>
        {values.map((item, index) => <fieldset className="editorial-form" key={index}>
          <legend>Interval {index + 1}</legend>
          <Field label="Zi"><select value={item.weekday} onChange={event => change(index, 'weekday', event.target.value)}>
            {weekdays.map((day, weekday) => <option value={weekday + 1} key={day}>{day}</option>)}
          </select></Field>
          <Field label="Ora de început"><input type="time" required value={windowTime(item.startMinute)}
            onChange={event => { if (event.target.value) change(index, 'startMinute', fromTime(event.target.value)); }} /></Field>
          <Field label="Ora de sfârșit"><input type="time" required disabled={item.endMinute === 1440}
            value={item.endMinute === 1440 ? '00:00' : windowTime(item.endMinute)}
            onChange={event => { if (event.target.value) change(index, 'endMinute', fromTime(event.target.value)); }} /></Field>
          <label className="choice"><input type="checkbox" checked={item.endMinute === 1440}
            onChange={event => change(index, 'endMinute', event.target.checked ? 1440 : 1439)} /> Până la miezul nopții</label>
          <button type="button" className="button secondary" onClick={() => setUpdates(values.filter((_, position) => position !== index))}>
            Elimină intervalul
          </button>
        </fieldset>)}
        <div className="actions"><button type="button" className="button secondary"
          onClick={() => setUpdates([...values, { weekday: 1, startMinute: 540, endMinute: 660 }])}>Adaugă interval</button>
          <button className="button primary" disabled={action.busy || !values.length || values.some(item => item.startMinute >= item.endMinute)}>Salvează ferestrele</button>
        </div>
      </form>}
    </div>
  </StudioDialog>;
}

function monthSchedulePath(month) {
  const first = month + '-01';
  const last = new Date(first + 'T00:00:00Z');
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return '/classes?from=' + first + '&through=' + last.toISOString().slice(0, 10);
}

function OccupancyTable({ classes, occurrences, services, rooms }) {
  const schedule = new Map(occurrences.map(row => [row.id, row]));
  const serviceNames = new Map(services.map(service => [service.id, service.name]));
  const roomNames = new Map(rooms.map(room => [room.id, room.name]));
  return <table className="occupancy-table" role="table" aria-labelledby="class-occupancy-title">
    <thead role="rowgroup"><tr role="row">
      <th scope="col" role="columnheader">Clasă</th>
      <th scope="col" role="columnheader">Rezervări / capacitate</th>
      <th scope="col" role="columnheader">Prezențe confirmate / capacitate</th>
    </tr></thead>
    <tbody role="rowgroup">{classes.map(row => {
      const occurrence = schedule.get(row.occurrenceId);
      const date = formatDay(localDate(new Date(row.startsAt)), { day: 'numeric', month: 'short' });
      const room = roomNames.get(occurrence?.roomId);
      return <tr key={row.occurrenceId} role="row">
        <th scope="row" role="rowheader"><strong>{serviceNames.get(occurrence?.serviceId) ?? 'Clasă'}</strong>
          <span>{date} · {classClock(row.startsAt)}{room && ' · ' + room}</span>
        </th>
        <td role="cell"><span className="mobile-label" aria-hidden="true">Rezervări</span>
          <strong>{row.reserved} / {row.capacity}</strong><small>{pct(row.reservationOccupancy)} rezervată</small>
        </td>
        <td role="cell"><span className="mobile-label" aria-hidden="true">Prezențe</span>
          {row.present === null ? <>
            <span className="badge warm">Neconfirmate</span><small>Ocupare efectivă indisponibilă</small>
          </> : <>
            <strong>{row.present} / {row.capacity}</strong><small>{pct(row.actualOccupancy)} efectivă</small>
          </>}
        </td>
      </tr>;
    })}</tbody>
  </table>;
}

function Reports({ catalog, options }) {
  const [month, setMonth] = useState(months);
  const [revision, setRevision] = useState(0);
  const occupancy = useManagerData(month ? '/reports/occupancy?month=' + month : null, revision);
  const retention = useManagerData(month ? '/reports/retention?month=' + month : null, revision);
  const schedule = useManagerData(occupancy.data?.classes.length ? monthSchedulePath(month) : null, revision);
  const reload = () => setRevision(value => value + 1);
  return <section className="pane content-card" id="rapoarte">
    <div className="section-head"><h3>Rapoarte lunare</h3><Field label="Luna"><input type="month" value={month}
      onChange={event => setMonth(event.target.value)} /></Field></div>
    <div className="report-figures">
      <div className="report-metric"><p className="small muted">Ocupare pe ore</p>
        {occupancy.data?.hours.map(hour => <p className="small" key={hour.localHour}>
          <strong>{hour.localHour}</strong> · {pct(hour.actualOccupancy)} efectivă · {pct(hour.reservationOccupancy)} rezervată
        </p>)}
      </div>
      <div className="report-metric"><p className="small muted">Retenție</p>
        <Result result={retention} retry={reload}>{retention.data &&
          <><strong>{pct(retention.data.retention)}</strong><p className="small">{retention.data.retainedMembers} reveniri / {retention.data.previousMembers} membri</p></>}</Result>
      </div>
    </div>
    <section className="report-classes" aria-labelledby="class-occupancy-title">
      <h4 id="class-occupancy-title">Ocupare pe clasă</h4>
      <p className="small muted">Ocuparea efectivă este disponibilă după închiderea prezențelor.</p>
      {month ? <Result result={occupancy} retry={reload}>
        {occupancy.data?.classes.length ? <OccupancyTable classes={occupancy.data.classes}
          occurrences={schedule.data?.occurrences ?? []} services={catalog.data?.services ?? []}
          rooms={options.data?.rooms ?? []} />
          : <p className="empty" role="status">Nicio clasă în luna selectată.</p>}
      </Result> : <p className="empty">Alege luna pentru a consulta raportul.</p>}
    </section>
  </section>;
}

function InstructorPay({ options, retry }) {
  const [instructorId, setInstructorId] = useState('');
  const [month, setMonth] = useState(months);
  const [edit, setEdit] = useState(false);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const id = instructorId || options.data?.instructors[0]?.id;
  const rates = useManagerData(id ? '/settings/instructor-pay/' + id : null, revision);
  const wages = useManagerData(month && id ? '/reports/instructor-pay?month=' + month + '&instructorId=' + id : null, revision);
  const reload = () => setRevision(value => value + 1);
  return <section className="pane content-card" id="instructori">
    <h3>Instructori și remunerație</h3>
    <p className="small muted">Tarife datate și raport lunar pe clase.</p>
    <Result result={options} retry={retry}>
      {id ? <>
        <div className="actions"><Field label="Instructor"><select value={id} onChange={event => setInstructorId(event.target.value)}>
          {options.data.instructors.map(person => <option key={person.id} value={person.id}>{person.email}</option>)}
        </select></Field>
        <Field label="Luna raportului"><input type="month" value={month} onChange={event => setMonth(event.target.value)} /></Field></div>
        <Feedback success={notice} />
        <Result result={rates} retry={reload}>
          {rates.data?.rates.length ? rates.data.rates.map(row => <div key={row.id} className="data-row">
            <div><strong>{row.employment === 'FULL_TIME' ? 'Normă întreagă'
              : (row.mode === 'HOURLY' ? 'Pe oră' : 'Per participant') + ' · ' + price(row.rate, 'RON')}</strong>
              <p className="small muted">Din {displayDate(row.effectiveFrom)}{row.demonstration ? ' · Tarif demonstrativ' : ''}</p>
            </div>
          </div>) : <p className="small muted">Niciun tarif înregistrat.</p>}
        </Result>
        <button className="button secondary" type="button" onClick={() => setEdit(true)}>Înregistrează un tarif</button>
        <Result result={wages} retry={reload}>{wages.data?.instructors.length ?
          wages.data.instructors.map(person => <details className="source-group" key={person.instructorId}>
            <summary>Raport pe clase · {price(person.total, person.currency)}</summary>
            {person.classes.map(row => <div key={row.occurrenceId} className="data-row">
              <div><strong>{formatDateTime(row.startsAt)}</strong><p className="small muted">
                {row.kind === 'FULL_TIME' ? 'Normă întreagă' : row.kind === 'RATE_MISSING' ? 'Tarif indisponibil'
                  : row.kind === 'LATE_CANCELLATION' ? 'Anulare târzie' : row.kind === 'CANCELLED' ? 'Anulată'
                    : row.mode === 'HOURLY' ? row.durationMinutes + ' minute · Tarif orar' : row.participants + ' prezenți · Per participant'}
                {row.demonstration && ' · Tarif demonstrativ'}</p></div><strong>{price(row.amount, person.currency)}</strong>
            </div>)}
          </details>) : <p className="small muted">Raportul nu conține clase pentru luna selectată.</p>}</Result>
      </> : <p className="small muted">Niciun instructor eligibil.</p>}
    </Result>
    {edit && <RateDialog instructorId={id} close={() => setEdit(false)}
      saved={() => { setEdit(false); reload(); setNotice('Tariful a fost înregistrat.'); }} />}
  </section>;
}

function RateDialog({ instructorId, close, saved }) {
  const [employment, setEmployment] = useState('CLASS_BASED');
  const action = useManagerAction();
  return <StudioDialog onDismiss={() => { if (!action.busy) close(); }}>
    <div className="dialog-body simple"><h2 id="dialog-title">Înregistrează un tarif</h2>
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        void action.run('/settings/instructor-pay/' + instructorId, {
          effectiveFrom: values.get('date'), employment, mode: values.get('mode') ?? 'PARTICIPANT',
          rate: employment === 'FULL_TIME' ? null : decimal(values.get('rate')),
          lateCancellationCompensation: employment === 'FULL_TIME' ? null : decimal(values.get('compensation')),
          lateCancellationMinutes: Number(values.get('threshold')), demonstration: values.has('demonstration'),
        }, saved, 'PUT');
      }}>
        <Field label="Data de aplicare"><input type="date" name="date" required defaultValue={localDate()} /></Field>
        <Field label="Tip de colaborare"><select value={employment} onChange={event => setEmployment(event.target.value)}>
          <option value="CLASS_BASED">Plată pe clasă</option><option value="FULL_TIME">Normă întreagă</option>
        </select></Field>
        {employment === 'CLASS_BASED' && <>
          <Field label="Metoda"><select name="mode"><option value="PARTICIPANT">Per participant</option><option value="HOURLY">Pe oră</option></select></Field>
          <Field label="Tarif (lei)"><input type="number" name="rate" min="0" step="0.01" required /></Field>
          <Field label="Compensație anulare târzie (lei)"><input type="number" name="compensation" min="0" step="0.01" required /></Field>
        </>}
        <Field label="Prag anulare târzie (minute)"><input type="number" defaultValue="1440" min="1" name="threshold" required /></Field>
        <label className="choice"><input type="checkbox" name="demonstration" /> Tarif demonstrativ</label>
        <Feedback error={action.error} />
        <button className="button primary" disabled={action.busy}>Salvează tariful</button>
      </form>
    </div>
  </StudioDialog>;
}

const policies = {
  consumption: 'Politica de consum',
  waitlist: 'Politica listei de așteptare',
  'no-show': 'Politica neprezentărilor',
};
function PolicyForm({ name, data, saved }) {
  const action = useManagerAction();
  const num = (field, label, current, min = 1) => <Field label={label}>
    <input type="number" name={field} min={min} defaultValue={current} required />
  </Field>;
  return <form className="access-form" onSubmit={event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const number = field => Number(values.get(field));
    const body = name === 'consumption' ? { policy: values.get('policy'), simultaneous: values.has('simultaneous') }
      : name === 'no-show' ? { enabled: values.has('enabled'), threshold: number('threshold'),
        windowDays: number('windowDays'), restrictionDays: number('restrictionDays') }
        : { longAboveMinutes: number('longAboveMinutes'), mediumFromMinutes: number('mediumFromMinutes'),
          shortFromMinutes: number('shortFromMinutes'), offerMinutes: data.offerMinutes.map((_, index) => number('offer' + index)) };
    void action.run('/settings/' + name, body, saved, 'PUT');
  }}>
    {name === 'consumption' ? <>
      <Field label="Ordinea de consum"><select defaultValue={data.policy} name="policy">
        <option value="UNLIMITED_FIRST">Unlimited înaintea pachetelor</option>
        <option value="PACKAGE_FIRST">Pachete înaintea Unlimited</option>
      </select></Field>
      <label className="choice"><input type="checkbox" name="simultaneous" defaultChecked={data.simultaneous} /> Permite abonamente simultane</label>
    </> : name === 'no-show' ? <>
      <label className="choice"><input type="checkbox" name="enabled" defaultChecked={data.enabled} /> Activează restricția</label>
      {num('threshold', 'Prag de neprezentări', data.threshold)}
      {num('windowDays', 'Fereastră de evaluare (zile)', data.windowDays)}
      {num('restrictionDays', 'Durata restricției (zile)', data.restrictionDays)}
    </> : <>
      {num('longAboveMinutes', 'Pragul pentru clase îndepărtate (minute)', data.longAboveMinutes)}
      {num('mediumFromMinutes', 'Pragul intermediar (minute)', data.mediumFromMinutes)}
      {num('shortFromMinutes', 'Pragul pentru clase apropiate (minute)', data.shortFromMinutes)}
      {data.offerMinutes.map((value, index) => <React.Fragment key={index}>
        {num('offer' + index, ['Oferta pentru clasă îndepărtată (minute)', 'Oferta pentru termen intermediar (minute)',
          'Oferta pentru clasă apropiată (minute)', 'Oferta în ultimul interval (minute)'][index], value)}
      </React.Fragment>)}
    </>}
    <Feedback error={action.error} />
    <button className="button primary" disabled={action.busy}>Salvează politica</button>
  </form>;
}

function Settings({ revision, reload, onEdit }) {
  const consumption = useManagerData('/settings/consumption', revision);
  return <section className="pane content-card" id="setari">
    <h3>Configurările studioului</h3>
    <Result result={consumption} retry={reload}>
      <dl className="setting-list">
        {consumption.data && <>
          <div><dt>Consum</dt><dd>{consumption.data.policy === 'UNLIMITED_FIRST' ? 'Unlimited înaintea pachetelor' : 'Pachete înaintea Unlimited'}</dd></div>
          <div><dt>Abonamente simultane</dt><dd>{consumption.data.simultaneous ? 'Permise' : 'Oprite pentru achiziții noi'}</dd></div>
        </>}
        <div><dt>Acces off-peak</dt><dd>Ferestre pe ofertă</dd></div>
        <div><dt>Lista de așteptare</dt><dd>Termene în funcție de apropierea clasei</dd></div>
        <div><dt>Neprezentări</dt><dd>Politică de restricționare a rezervării</dd></div>
      </dl>
    </Result>
    <div className="actions">{Object.entries(policies).map(([name,label]) => <button key={name}
      className="button secondary" type="button" onClick={() => onEdit(name)}>{label}</button>)}</div>
  </section>;
}

function PolicyDialog({ name, close, saved }) {
  const [revision, setRevision] = useState(0);
  const data = useManagerData('/settings/' + name, revision);
  return <StudioDialog onDismiss={close}><div className="dialog-body simple"><h2 id="dialog-title">{policies[name]}</h2>
    <Result result={data} retry={() => setRevision(value => value + 1)}>
      {data.data && <PolicyForm name={name} data={data.data} saved={saved} />}
    </Result>
  </div></StudioDialog>;
}

export default function ManagerStudio() {
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const catalog = useManagerData('/commercial-catalog', revision);
  const options = useManagerData('/schedule-options', revision);
  const reload = () => setRevision(value => value + 1);
  const close = () => setDialog(null);
  const saved = () => { close(); reload(); setNotice('Configurarea a fost salvată.'); };
  const onEdit = (kind, item) => { setNotice(''); setDialog({ kind, item }); };
  return <section className="manager-page" id="studio" aria-label="Administrarea studioului">
    <nav className="secondary-nav" aria-label="Zonele studioului">
      <a className="button" href="#catalog">Catalog comercial</a><a className="button" href="#instructori">Instructori și remunerație</a>
      <a className="button" href="#rapoarte">Rapoarte</a><a className="button" href="#setari">Configurări</a>
      <a className="button" href="#personal">Personal</a>
    </nav>
    <Feedback success={notice} />
    <div className="area-grid">
      <Catalog catalog={catalog} retry={reload} onEdit={onEdit} />
      <InstructorPay options={options} retry={reload} />
      <Reports catalog={catalog} options={options} /><Settings revision={revision} reload={reload} onEdit={onEdit} />
    </div>
    {dialog && (dialog.kind === 'offpeak' ? <EditOffPeak plan={dialog.item} close={close} saved={saved} />
      : <PolicyDialog name={dialog.kind} close={close} saved={saved} />)}
  </section>;
}
