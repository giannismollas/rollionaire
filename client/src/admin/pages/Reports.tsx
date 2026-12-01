import { useEffect, useState } from 'react';
import { CircleCheck, CircleSlash, RotateCcw, UserRound } from 'lucide-react';
import type { AdminReport, Paged } from '@shared/admin';
import type { ReportReason } from '@shared/protocol';
import { Card, DataTable, Drawer, PageHead, Pagination, SegmentedTabs, Tag, aapi, act, ago, dateTime, navigate, useData } from '../core';
import { BanButton, MuteButton } from './Players';

export const REASON_LABEL: Record<ReportReason, string> = {
  harassment: 'Harassment or hate',
  cheating: 'Cheating or exploiting',
  spam: 'Spam or advertising',
  name: 'Offensive name',
  other: 'Something else',
};

const STATUS = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: '', label: 'All' },
];

export function statusTag(s: AdminReport['status']) {
  return <Tag kind={s === 'open' ? 'warn' : s === 'resolved' ? 'good' : 'muted'}>{s === 'open' ? 'Open' : s === 'resolved' ? 'Resolved' : 'Dismissed'}</Tag>;
}

export function Reports({ id }: { id: string | null }) {
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [status]);
  const path = `/reports?status=${status}&page=${page}&pageSize=25`;
  const { data, loading, reload } = useData<Paged<AdminReport>>(path, [path], 20_000);

  return (
    <div className="a-page">
      <PageHead title="Reports" sub="Player reports, newest open ones first. Each report keeps a snapshot of the table chat from when it was filed." />
      <div className="a-toolbar">
        <SegmentedTabs value={status} onChange={setStatus} options={STATUS} />
      </div>
      <Card>
        <DataTable
          rows={data?.rows ?? null}
          rowKey={(r) => r.id}
          loading={loading}
          onRowClick={(r) => navigate('reports', r.id)}
          empty={status === 'open' ? 'No open reports — all clear' : 'No reports'}
          columns={[
            { key: 'd', header: 'Filed', render: (r) => <span title={dateTime(r.createdAt)}>{ago(r.createdAt)}</span> },
            { key: 't', header: 'Reported player', render: (r) => <b>{r.targetName}</b> },
            { key: 'r', header: 'Reason', render: (r) => REASON_LABEL[r.reason] ?? r.reason },
            { key: 'x', header: 'Details', render: (r) => <span className="dim a-trunc">{r.details || '—'}</span> },
            { key: 'by', header: 'Reported by', render: (r) => r.reporterName },
            { key: 'room', header: 'Table', render: (r) => <span className="mono dim">{r.roomCode ?? '—'}</span> },
            { key: 's', header: 'Status', render: (r) => statusTag(r.status) },
          ]}
        />
        {data && <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
      {id && <ReportDrawer id={id} onClose={() => navigate('reports')} onChanged={reload} />}
    </div>
  );
}

function ReportDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const [report, setReport] = useState<AdminReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    let alive = true;
    aapi<{ report: AdminReport }>(`/reports/${encodeURIComponent(id)}`)
      .then(({ report: r }) => {
        if (!alive) return;
        setReport(r);
        setNote(r.resolution ?? '');
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [id]);

  const decide = async (status: AdminReport['status'], msg: string) => {
    const r = await act(() => aapi<{ report: AdminReport }>(`/reports/${id}`, { method: 'PATCH', body: { status, resolution: note } }), msg);
    if (r) {
      setReport(r.report);
      onChanged();
    }
  };

  if (!report) {
    return (
      <Drawer title="Report" onClose={onClose}>
        {error ? <p className="a-error">{error}</p> : <span className="spinner" />}
      </Drawer>
    );
  }
  const target = { id: report.targetId, username: report.targetName };
  return (
    <Drawer
      wide
      title={`Report about ${report.targetName}`}
      sub={
        <>
          {statusTag(report.status)} Filed {dateTime(report.createdAt)} by {report.reporterName}
        </>
      }
      onClose={onClose}
      actions={
        <>
          <button className="btn btn-sm" onClick={() => navigate('players', report.targetId)}>
            <UserRound /> Open {report.targetName}
          </button>
          <MuteButton player={target} onDone={() => undefined} />
          <BanButton player={target} onDone={() => undefined} />
        </>
      }
    >
      <div className="a-stack">
        <div className="a-facts">
          <div className="a-fact">
            <span className="a-stat-label">Reason</span>
            <b>{REASON_LABEL[report.reason] ?? report.reason}</b>
          </div>
          <div className="a-fact">
            <span className="a-stat-label">Table</span>
            <b className="mono">{report.roomCode ?? '—'}</b>
          </div>
          <div className="a-fact">
            <span className="a-stat-label">Reporter</span>
            <button className="a-link" onClick={() => navigate('players', report.reporterId)}>
              {report.reporterName}
            </button>
          </div>
        </div>
        <div>
          <h3 className="a-h3">What they said</h3>
          <p className="a-quote">{report.details || <span className="dim">No details given</span>}</p>
        </div>
        <div>
          <h3 className="a-h3">Table chat at the time</h3>
          {report.chat.length === 0 ? (
            <p className="dim">No chat was recorded at this table.</p>
          ) : (
            <>
              <div className="a-chatlog">
                {report.chat.map((c) => (
                  <div key={c.id} className={`a-chat-line ${c.userId === report.targetId ? 'flagged' : ''}`}>
                    <span className="dim tabular">{new Date(c.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                    <b>{c.username}</b>
                    <span className="grow">{c.text}</span>
                  </div>
                ))}
              </div>
              <p className="a-field-hint">Lines from {report.targetName} are highlighted.</p>
            </>
          )}
        </div>
        <div className="a-divider" />
        <label className="a-field">
          <span className="a-field-label">Resolution note</span>
          <textarea className="input textarea" value={note} maxLength={1000} placeholder="What you did and why — visible to other staff" onChange={(e) => setNote(e.target.value)} />
        </label>
        {report.handledByName && (
          <p className="dim">
            Last handled by {report.handledByName} · {dateTime(report.handledAt)}
          </p>
        )}
        <div className="row">
          {report.status === 'open' ? (
            <>
              <button className="btn btn-primary" onClick={() => void decide('resolved', 'Report resolved')}>
                <CircleCheck /> Resolve
              </button>
              <button className="btn" onClick={() => void decide('dismissed', 'Report dismissed')}>
                <CircleSlash /> Dismiss
              </button>
            </>
          ) : (
            <>
              <button className="btn" onClick={() => void decide(report.status, 'Note saved')} disabled={note === (report.resolution ?? '')}>
                Save note
              </button>
              <button className="btn btn-ghost" onClick={() => void decide('open', 'Report reopened')}>
                <RotateCcw /> Reopen
              </button>
            </>
          )}
        </div>
      </div>
    </Drawer>
  );
}
