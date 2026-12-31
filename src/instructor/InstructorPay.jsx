import React, { useState } from 'react';
import { formatDateTime, localDate } from '../studio/http.js';
import { ReadState, useInstructorQuery } from './InstructorData.jsx';

const classKinds = {
  LATE_CANCELLATION: 'Anulare târzie · Compensație',
  CANCELLED: 'Clasă anulată',
  RATE_MISSING: 'Tarif indisponibil',
  FULL_TIME: 'Normă întreagă',
};

export default function InstructorPay() {
  const [month, setMonth] = useState(() => localDate().slice(0, 7));
  const result = useInstructorQuery(month ? '/reports/instructor-pay?month=' + encodeURIComponent(month) : null);
  const report = result.data?.instructors[0];
  const formatMoney = amount => new Intl.NumberFormat('ro-RO', {
    style: 'currency', currency: report.currency,
  }).format(amount);

  return <section className="instructor-columns pay-columns" aria-label="Raport de remunerație">
    <section className="instructor-panel" aria-labelledby="pay-title">
      <h2 id="pay-title">Raport lunar</h2>
      <label className="field-label">Luna raportului
        <input type="month" value={month} onChange={event => setMonth(event.target.value)} />
      </label>
      {report && <div className="instructor-total">
        <p className="small muted">Remunerație calculată</p>
        <p className="time">{report.total == null ? 'Total indisponibil' : formatMoney(report.total)}</p>
        <p className="small muted">{report.classes.length} {report.classes.length === 1 ? 'clasă' : 'clase'} în raport</p>
      </div>}
    </section>
    <section className="instructor-panel" aria-labelledby="report-lines-title">
      <h2 id="report-lines-title">Detaliul pe clase</h2>
      {!month ? <p className="empty">Alege luna pentru a consulta raportul.</p> :
        <ReadState result={result} loading="Se încarcă raportul…" failure="Raportul nu a putut fi încărcat.">
          {report ? <div className="instructor-list">{report.classes.map(row =>
            <article key={row.occurrenceId} className="instructor-pay-line">
              <div><h3>{formatDateTime(row.startsAt)}</h3>
                <p className="small muted">{classKinds[row.kind] ??
                  `${row.durationMinutes} min · ${row.participants} ${row.participants === 1 ? 'prezent' : 'prezenți'} · ${row.mode === 'HOURLY' ? 'Tarif orar' : 'Per participant'}`}</p>
                {row.demonstration && <span className="badge warm">Tarif demonstrativ</span>}
              </div>
              {row.amount != null && <strong>{formatMoney(row.amount)}</strong>}
            </article>)}</div> :
            <p className="empty" role="status">Nu există clase închise sau anulate în raportul acestei luni.</p>}
        </ReadState>}
    </section>
  </section>;
}
