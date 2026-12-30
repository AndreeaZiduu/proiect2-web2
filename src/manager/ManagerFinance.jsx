import React, { useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { formatDateTime } from '../studio/http.js';
import { decimal, Feedback, Field, Result, price, useManagerAction, useManagerData } from './ManagerData.jsx';
import { displayDate, MemberLookup } from './ManagerMembers.jsx';

const ref = value => String(value ?? '').trim();
const canSettle = row => Number(row.remaining) > 0 && row.status && row.status !== 'SETTLED';
const movementName = row => row.reservationId ? 'Ședință punctuală'
  : row.conversionId ? 'Conversie abonament' : row.kind === 'REFUND' ? 'Restituire' : 'Încasare abonament';

function Obligation({ row, onSettle, title }) {
  const state = row.status === 'SETTLED' ? ['sage', 'Decontată integral'] : null;
  const [tone, label] = state ?? (Number(row.settledAmount) > 0 ? ['warm', 'Decontată parțial']
    : row.dueDate && row.status === 'OVERDUE' ? ['rose', 'Scadență depășită'] : ['warm', 'În așteptare']);
  return <div className="data-row"><div><strong>{title}</strong>
    <p className="small muted">{row.dueDate ? 'Scadență ' + displayDate(row.dueDate) : 'Scadență neaprobată'}</p>
    <p className="small muted">Sumă inițială {price(row.amount, row.currency)} · Decontat {price(row.settledAmount, row.currency)}</p>
    <span className={'badge ' + tone}>{label}</span>
  </div><div><strong className="amount">{price(row.remaining, row.currency)}</strong>
    {canSettle(row) && onSettle && <p><button className="button secondary" type="button" onClick={onSettle}>Înregistrează decontarea</button></p>}
  </div></div>;
}

function Settlement({ item, close, done }) {
  const action = useManagerAction();
  const [historic, setHistoric] = useState(false);
  return <StudioDialog onDismiss={() => { if (!action.busy) close(); }}>
    <div className="dialog-body simple">
      <h2 id="dialog-title">Înregistrează decontarea</h2>
      <p>{item.title} · Sold {price(item.row.remaining, item.row.currency)}</p>
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const reason = ref(values.get('reason'));
        const evidence = ref(values.get('evidence'));
        const occurredAt = values.get('occurredAt');
        void action.run('/regularizations/' + item.row.id + '/settlements', {
          amount: decimal(values.get('amount')), currency: item.row.currency,
          ...(reason ? { reason } : {}), ...(evidence ? { evidence } : {}),
          ...(historic && occurredAt ? { occurredAt: new Date(occurredAt).toISOString() } : {}),
        }, done);
      }}>
        <Field label="Suma mișcării efective"><input type="number" step="0.01" min="0.01" max={item.row.remaining}
          name="amount" defaultValue={item.row.remaining} required /></Field>
        <label className="choice"><input type="checkbox" checked={historic} onChange={event => setHistoric(event.target.checked)} />
          Mișcare anterioară</label>
        {historic && <Field label="Data și ora mișcării (fusul dispozitivului)"><input type="datetime-local" name="occurredAt" required /></Field>}
        <Field label="Justificare"><input name="reason" maxLength={500} required={historic} /></Field>
        <Field label="Referință documentară"><input name="evidence" maxLength={500} required={historic} /></Field>
        <label className="choice"><input type="checkbox" required /> Confirm mișcarea efectivă a banilor</label>
        <Feedback error={action.error} />
        <button className="button primary" disabled={action.busy}>Confirmă decontarea</button>
      </form>
    </div>
  </StudioDialog>;
}

function RecordCollection({ member, close, done }) {
  const [kind, setKind] = useState('historical');
  const [subscriptionId, setSubscriptionId] = useState('');
  const subscriptions = useManagerData('/members/' + member.id + '/subscriptions');
  const catalog = useManagerData('/commercial-catalog');
  const action = useManagerAction();
  const names = new Map((catalog.data?.services ?? []).flatMap(service => service.plans.map(plan => [plan.id, plan.name])));
  const rows = subscriptions.data?.subscriptions ?? [];
  const selected = rows.find(row => row.id === subscriptionId);
  return <StudioDialog onDismiss={() => { if (!action.busy) close(); }}>
    <div className="dialog-body simple"><h2 id="dialog-title">Înregistrează o încasare documentată</h2>
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        if (!selected?.currency) return;
        const values = new FormData(event.currentTarget);
        const facts = { amount: decimal(values.get('amount')), currency: selected.currency,
          evidence: ref(values.get('evidence')), occurredAt: new Date(values.get('occurredAt')).toISOString() };
        if (kind === 'historical') {
          void action.run('/subscriptions/' + selected.id + '/collections', facts, done);
        } else {
          void action.run('/financial-reconciliations', { ...facts, action: 'REPORT', subscriptionId: selected.id,
            reason: ref(values.get('reason')), originalOperationKey: ref(values.get('operation')) }, done);
        }
      }}>
        <Field label="Operațiune"><select value={kind} onChange={event => setKind(event.target.value)}>
          <option value="historical">Încasare istorică pentru abonament</option>
          <option value="incident">Încasare rămasă în reconciliere</option>
        </select></Field>
        <Field label="Abonament"><select required value={subscriptionId} onChange={event => setSubscriptionId(event.target.value)}>
          <option value="">Alege abonamentul</option>
          {rows.map(row => <option key={row.id} value={row.id}>{names.get(row.planId) ?? 'Abonament'} · {displayDate(row.startDate)}</option>)}
        </select></Field>
        {subscriptions.error && <p className="inline-message error" role="alert">Abonamentele nu au putut fi încărcate. Redeschide dialogul.</p>}
        <Field label="Suma încasată"><input name="amount" type="number" step="0.01" min="0.01" required /></Field>
        <Field label="Data și ora încasării (fusul dispozitivului)"><input name="occurredAt" type="datetime-local" required /></Field>
        <Field label="Referință documentară"><input name="evidence" required maxLength={500} /></Field>
        {kind === 'incident' && <>
          <Field label="Referința operațiunii inițiale (UUID)"><input name="operation" required /></Field>
          <Field label="Motivul reconcilierii"><input name="reason" required maxLength={500} /></Field>
        </>}
        <label className="choice"><input type="checkbox" required /> Confirm încasarea efectivă</label>
        <Feedback error={action.error} />
        <button className="button primary" disabled={action.busy || !selected?.currency}>Înregistrează încasarea</button>
      </form>
    </div>
  </StudioDialog>;
}

function CashAudit({ movements, history }) {
  const parts = new Map([
    ...history.memberDebts, ...history.studioDebts, ...history.incidents,
  ].flatMap(position => position.settlements.map(part => [part.id, position])));
  return <section className="pane content-card">
    <h3>Decontări înregistrate</h3>
    {movements.filter(row => parts.has(row.id) || row.kind === 'REFUND').map(row => {
      const obligation = parts.get(row.id);
      return <div className="data-row" key={row.id}><div>
        <strong>{row.kind === 'REFUND' ? 'Studio → membru' : 'Membru → studio'}</strong>
        <p className="small muted">{formatDateTime(row.occurredAt)}
          {obligation && ' · ' + (obligation.status === 'SETTLED' ? 'Obligație decontată integral' : 'Obligație decontată parțial')}</p>
      </div><strong>{price(row.amount, row.currency)}</strong></div>;
    })}
    {![...movements].some(row => parts.has(row.id) || row.kind === 'REFUND') && <p className="small muted">Nicio decontare înregistrată.</p>}
  </section>;
}

export default function ManagerFinance({ member, onMember }) {
  const [revision, setRevision] = useState(0);
  const [settlement, setSettlement] = useState(null);
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState('');
  const base = member && '/members/' + member.id;
  const ledger = useManagerData(base ? base + '/receivables' : null, revision);
  const detail = useManagerData(base ? base + '/financial-history' : null, revision);
  const data = ledger.data;
  const reload = () => setRevision(value => value + 1);
  function open(row, title) {
    setNotice('');
    setSettlement({ row, title });
  }
  const collected = data?.movements.filter(row => row.kind === 'COLLECTION').reverse() ?? [];
  return <section className="manager-page" id="finante" aria-labelledby="finance-title">
    <div className="section-head"><h2 id="finance-title">Istoric financiar</h2>
      {member && <div className="actions"><span className="badge">{member.email}</span>
        <button type="button" className="button secondary" onClick={() => setRecording(true)}>Înregistrează o încasare</button>
      </div>}
    </div>
    {!member && <div className="pane area-section"><MemberLookup onMember={onMember} /></div>}
    <Feedback success={notice} />
    {member && <Result result={ledger} retry={reload}>{data && <>
      <div className="area-grid finance-cards">
        <section className="pane content-card cash"><h3>Încasări efective</h3>
          {collected.length ? collected.slice(0, 1).map(row => <div className="data-row" key={row.id}>
            <div><strong>{movementName(row)}</strong><p className="small muted">{formatDateTime(row.occurredAt)}</p>
              <a className="button secondary" href={'/api/financial-entries/' + row.id + '/document.pdf'} download>Descarcă chitanța PDF</a>
            </div><strong className="amount">{price(row.amount, row.currency)}</strong>
          </div>) : <p className="small muted">Nicio încasare efectivă înregistrată.</p>}
          {collected.length > 1 && <button className="button secondary" type="button" onClick={() => {
            const audit = document.getElementById('audit-financiar');
            audit.open = true;
            audit.querySelector('summary').focus();
          }}>Vezi toate încasările</button>}
        </section>
        <section className="pane content-card receivable"><h3>De încasat de la membru</h3>
          {data.memberDebts.length ? data.memberDebts.map(row => <Obligation key={row.id} row={row}
            title="Obligație a membrului" onSettle={row.reservationId ? undefined : () => open(row, 'Încasare de la membru')} />)
            : <p className="small muted">Nicio obligație a membrului.</p>}
        </section>
        <section className="pane content-card payable"><h3>De restituit de studio</h3>
          {data.studioDebts.length ? data.studioDebts.map(row => <Obligation key={row.id} row={row}
            title={row.reservationId ? 'Restituire ședință punctuală' : 'Obligație a studioului'}
            onSettle={() => open(row, 'Restituire de către studio')} />)
            : <p className="small muted">Nicio obligație de restituire.</p>}
        </section>
        <CashAudit movements={data.movements} history={data} />
      </div>
      <section className="pane content-card area-section">
        <h3>Deficite contractuale</h3>
        <p className="small muted">Diferențe din recalcularea drepturilor contractuale.</p>
        {data.contractualDeficits.length ? data.contractualDeficits.map(row => <div className="data-row" key={row.rootSubscriptionId}>
          <strong>Deficit în lanțul de abonamente</strong><strong>{price(row.amount, row.currency)}</strong>
        </div>) : <p className="small muted">Niciun deficit contractual identificat.</p>}
      </section>
      {!!data.incidents.length && <section className="pane content-card area-section">
        <h3>Incidente de reconciliere</h3>
        {data.incidents.map(row => <Obligation key={row.id} row={row} title="Încasare rămasă în reconciliere"
          onSettle={() => open(row, 'Restituirea unei încasări în reconciliere')} />)}
      </section>}
      <details className="history" id="audit-financiar"><summary>Istoric și audit</summary>
        <Result result={detail} retry={reload}>
          {data.movements.map(row => <div className="data-row" key={row.id}><div><strong>{movementName(row)}</strong>
            <p className="small muted">Mișcare {formatDateTime(row.occurredAt)}
              {row.recordedAt && ' · Înregistrare ' + formatDateTime(row.recordedAt)}</p></div>
            {row.kind === 'COLLECTION' && <a className="button secondary"
              href={'/api/financial-entries/' + row.id + '/document.pdf'} download>Descarcă chitanța PDF</a>}
            <span>{price(row.amount, row.currency)}</span>
          </div>)}
          {(detail.data?.adjustments ?? []).map(row => <div className="data-row" key={row.id}>
            <div><strong>{row.action === 'REPORT' ? 'Incident raportat' : row.approvedAt ? 'Ajustare aprobată' : 'Ajustare în verificare'}</strong>
              {row.recordedAt && <p className="small muted">Înregistrare {formatDateTime(row.recordedAt)}</p>}</div>
            <span>{price(row.amount, row.currency)}</span>
          </div>)}
          {!data.movements.length && !detail.data?.adjustments.length && <p className="empty">Nicio operațiune în istoric.</p>}
        </Result>
      </details>
    </>}</Result>}
    {recording && member && <RecordCollection member={member} close={() => setRecording(false)}
      done={() => { setRecording(false); reload(); setNotice('Încasarea a fost înregistrată.'); }} />}
    {settlement && <Settlement item={settlement} close={() => setSettlement(null)}
      done={result => { setSettlement(null); reload(); setNotice('Decontare înregistrată. Sold: ' + price(result.remaining, result.currency)); }} />}
  </section>;
}
