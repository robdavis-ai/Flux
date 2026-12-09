// THROWAWAY PROOF UI (FX-02). Not the Flux screens (those are FX-06 onwards, from design pack section 4).
// Shows each hop of the proof so a screen recording captures it:
//   1. API reachable from this page   2. signed-in user's token accepted   3. membership-scoped projects
//   4. a job queued, claimed by the worker, drafted by James, validated and stored as draft proposals
import * as React from 'react';
import { DefaultButton, Dropdown, MessageBar, MessageBarType, PrimaryButton, Spinner, SpinnerSize, Stack, TextField } from '@fluentui/react';
import styles from './FluxApp.module.scss';
import type { IFluxAppProps } from './IFluxAppProps';
import { FluxApiError, type IJob, type IProject } from '../api/FluxApiClient';
import { KESTREL_SAMPLE } from './kestrelSample';

type Check = { label: string; state: 'pending' | 'ok' | 'fail'; detail?: string };

const describe = (e: unknown): string =>
  e instanceof FluxApiError ? `${e.code}: ${e.message}${e.correlationId ? ` (correlation ${e.correlationId})` : ''}` : String(e);

export default function FluxApp(props: IFluxAppProps): React.ReactElement {
  const { api } = props;
  const [checks, setChecks] = React.useState<Check[]>([]);
  const [me, setMe] = React.useState<{ oid: string } | undefined>();
  const [projects, setProjects] = React.useState<IProject[]>([]);
  const [projectId, setProjectId] = React.useState<string | undefined>();
  const [sample, setSample] = React.useState(KESTREL_SAMPLE.transcriptText);
  const [job, setJob] = React.useState<IJob | undefined>();
  const [error, setError] = React.useState<string | undefined>();
  const [started, setStarted] = React.useState<number | undefined>();

  const runChecks = React.useCallback(async () => {
    if (!api) return;
    const list: Check[] = [
      { label: 'Flux API reachable from this page', state: 'pending' },
      { label: 'Your sign-in accepted by the API', state: 'pending' },
      { label: 'Your Flux projects loaded', state: 'pending' },
    ];
    const update = (i: number, c: Partial<Check>): void => {
      list[i] = { ...list[i], ...c };
      setChecks([...list]);
    };
    setChecks([...list]);
    try {
      await api.health();
      update(0, { state: 'ok' });
    } catch (e) {
      update(0, { state: 'fail', detail: describe(e) });
      return;
    }
    try {
      const who = await api.me();
      setMe(who);
      update(1, { state: 'ok', detail: `Your Flux user ID (Entra object ID): ${who.oid}` });
    } catch (e) {
      update(1, { state: 'fail', detail: describe(e) });
      return;
    }
    try {
      const p = await api.projects();
      setProjects(p);
      setProjectId(p[0]?.projectId);
      update(2, { state: p.length ? 'ok' : 'fail', detail: p.length ? `${p.length} project(s)` : 'You are not a member of any project yet. Add yourself with the seed script and the user ID above.' });
    } catch (e) {
      update(2, { state: 'fail', detail: describe(e) });
    }
  }, [api]);

  React.useEffect(() => {
    runChecks().catch(() => undefined);
  }, [runChecks]);

  // Poll the job until it settles.
  React.useEffect(() => {
    if (!api || !projectId || !job || job.state === 'done' || job.state === 'failed') return undefined;
    const t = setTimeout(() => {
      api.job(projectId, job.jobId).then(setJob, (e) => setError(describe(e)));
    }, 2000);
    return () => clearTimeout(t);
  }, [api, projectId, job]);

  if (!api) {
    return (
      <section className={styles.fluxApp}>
        <h2>Flux technical proof</h2>
        <MessageBar messageBarType={MessageBarType.warning}>
          Not configured. Edit the page, open this web part&apos;s properties and set the Flux API base URL and Application ID URI.
        </MessageBar>
      </section>
    );
  }

  const start = async (): Promise<void> => {
    if (!projectId) return;
    setError(undefined);
    setJob(undefined);
    setStarted(Date.now());
    try {
      setJob(await api.createProofJob(projectId, { title: KESTREL_SAMPLE.title, meetingDate: KESTREL_SAMPLE.meetingDate, transcriptText: sample }));
    } catch (e) {
      setError(describe(e));
    }
  };

  const retry = async (): Promise<void> => {
    if (!projectId || !job) return;
    try {
      setJob(await api.retry(projectId, job.jobId));
    } catch (e) {
      setError(describe(e));
    }
  };

  const segText = (id: string): string => job?.segments.find((s) => s.segmentId === id)?.text ?? '';

  return (
    <section className={styles.fluxApp}>
      <h2>Flux technical proof</h2>
      <p className={styles.note}>Throwaway proof page (FX-02). Synthetic Project Kestrel data only. Signed in as {props.userDisplayName}; API {props.apiBaseUrl}.</p>

      <h3>1. Connection</h3>
      <ul className={styles.checks}>
        {checks.map((c) => (
          <li key={c.label} className={styles[c.state]}>
            {c.state === 'pending' ? '…' : c.state === 'ok' ? '✓' : '✗'} {c.label}
            {c.detail && <div className={styles.detail}>{c.detail}</div>}
          </li>
        ))}
      </ul>
      <DefaultButton text="Run checks again" onClick={() => { runChecks().catch(() => undefined); }} />

      {me && projects.length > 0 && (
        <>
          <h3>2. Draft actions with James</h3>
          <Stack tokens={{ childrenGap: 8 }}>
            <Dropdown
              label="Project"
              selectedKey={projectId}
              options={projects.map((p) => ({ key: p.projectId, text: `${p.code} · ${p.name} (${p.role})` }))}
              onChange={(_, o) => setProjectId(o?.key as string)}
            />
            <TextField label="Transcript (synthetic)" multiline rows={8} value={sample} onChange={(_, v) => setSample(v ?? '')} />
            <Stack horizontal tokens={{ childrenGap: 8 }}>
              <PrimaryButton text="Send to Flux" onClick={() => { start().catch(() => undefined); }} disabled={!!job && job.state !== 'done' && job.state !== 'failed'} />
              {job && (job.state === 'failed' || job.state === 'waiting_for_ai') && <DefaultButton text="Retry" onClick={() => { retry().catch(() => undefined); }} />}
            </Stack>
          </Stack>
        </>
      )}

      {error && <MessageBar messageBarType={MessageBarType.error}>{error}</MessageBar>}

      {job && (
        <div className={styles.job}>
          <p>
            Job <code>{job.jobId}</code>: <strong>{job.state}</strong>
            {job.state !== 'done' && job.state !== 'failed' && <Spinner size={SpinnerSize.small} className={styles.inline} />}
            {job.state === 'waiting_for_ai' && ' James is not available; the job will run when it is back.'}
            {job.lastErrorCode && ` (${job.lastErrorCode})`}
            {started && (job.state === 'done' || job.state === 'failed') && ` in ${Math.round((Date.now() - started) / 1000)}s`}
          </p>
          {job.state === 'done' && (
            <>
              <p>
                {job.proposals.length} draft proposal(s) from {job.model?.name}; {job.droppedCount ?? 0} dropped because their evidence was not in the transcript.
              </p>
              <table className={styles.table}>
                <thead>
                  <tr><th>Action</th><th>Owner</th><th>Due</th><th>Flags</th><th>Evidence</th></tr>
                </thead>
                <tbody>
                  {job.proposals.map((p) => (
                    <tr key={p.proposalId}>
                      <td>{p.fields.action}</td>
                      <td>{p.fields.owner || '—'}</td>
                      <td>{p.fields.due ?? '—'}</td>
                      <td>{p.flags.join(', ') || '—'}</td>
                      <td>
                        {p.evidence.map((e) => (
                          <div key={e.segmentId} title={segText(e.segmentId)}>
                            <code>{e.segmentId}</code> “{e.excerpt}”
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </section>
  );
}
