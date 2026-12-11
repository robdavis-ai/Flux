// Flux shell (WP0, FX-06): connection checks, project switcher, and empty Meetings and Actions
// pages that later packages fill in (Meetings in WP1, Actions in WP3).
// The page shows only what the API returns; the API enforces membership.
import * as React from 'react';
import { DefaultButton, Dropdown, MessageBar, MessageBarType, Pivot, PivotItem, Spinner, SpinnerSize } from '@fluentui/react';
import styles from './FluxApp.module.scss';
import type { IFluxAppProps } from './IFluxAppProps';
import { FluxApiError, type IMe, type IProject } from '../api/FluxApiClient';

type CheckState = 'pending' | 'ok' | 'fail';
interface ICheck { label: string; state: CheckState; detail?: string }

const describe = (e: unknown): string => {
  if (!(e instanceof FluxApiError)) return String(e);
  const ref = e.correlationId ? ` (reference ${e.correlationId})` : '';
  if (e.code === 'network') return `${e.message} Check the API is running and its certificate is trusted, and allow the local network prompt if the browser shows one.`;
  if (e.status === 401) return `Flux did not accept your sign-in${ref}.`;
  return `${e.message}${ref}`;
};

const readStored = (key: string): string | undefined => {
  try {
    return window.localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
};
const writeStored = (key: string, value: string): void => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the switcher still works for this visit.
  }
};

export default function FluxApp(props: IFluxAppProps): React.ReactElement {
  const { api, storageKey } = props;
  const [checks, setChecks] = React.useState<ICheck[]>([]);
  const [me, setMe] = React.useState<IMe | undefined>();
  const [projects, setProjects] = React.useState<IProject[] | undefined>();
  const [projectId, setProjectId] = React.useState<string | undefined>();
  const [project, setProject] = React.useState<IProject | undefined>();
  const [projectError, setProjectError] = React.useState<string | undefined>();

  const runChecks = React.useCallback(async (): Promise<void> => {
    if (!api) return;
    const list: ICheck[] = [
      { label: 'Flux API reachable from this page', state: 'pending' },
      { label: 'Your sign-in accepted by Flux', state: 'pending' },
      { label: 'Your projects loaded', state: 'pending' },
    ];
    const update = (i: number, c: Partial<ICheck>): void => {
      list[i] = { ...list[i], ...c };
      setChecks([...list]);
    };
    setChecks([...list]);
    setProjects(undefined);

    try {
      const h = await api.health();
      update(0, { state: h.status === 'ok' ? 'ok' : 'fail', detail: `API ${h.version}, database ${h.database}` });
    } catch (e) {
      update(0, { state: 'fail', detail: describe(e) });
      return;
    }
    try {
      const who = await api.me();
      setMe(who);
      update(1, { state: 'ok', detail: `Your Flux user ID: ${who.userId}` });
    } catch (e) {
      update(1, { state: 'fail', detail: describe(e) });
      return;
    }
    try {
      const items = await api.projects();
      setProjects(items);
      const stored = readStored(storageKey);
      setProjectId(items.some((p) => p.projectId === stored) ? stored : items[0]?.projectId);
      update(2, { state: 'ok', detail: items.length ? `${items.length} project(s)` : 'You are not a member of any Flux project.' });
    } catch (e) {
      update(2, { state: 'fail', detail: describe(e) });
    }
  }, [api, storageKey]);

  React.useEffect(() => {
    runChecks().catch(() => undefined);
  }, [runChecks]);

  // Load the selected project from the API, which re-checks membership.
  React.useEffect(() => {
    if (!api || !projectId) return;
    setProject(undefined);
    setProjectError(undefined);
    writeStored(storageKey, projectId);
    api.project(projectId).then(setProject, (e) => setProjectError(describe(e)));
  }, [api, projectId, storageKey]);

  if (!api) {
    return (
      <section className={styles.fluxApp}>
        <h2 className={styles.title}>Flux</h2>
        <MessageBar messageBarType={MessageBarType.warning}>
          {props.configError ?? 'Flux is not connected yet. A tenant admin sets the tenant properties FluxApiBaseUrl and FluxApiResource (see the WP0 runbook).'}
        </MessageBar>
      </section>
    );
  }

  const allOk = checks.length > 0 && checks.every((c) => c.state === 'ok');

  return (
    <section className={styles.fluxApp}>
      <div className={styles.header}>
        <div>
          <h2 className={styles.title}>Flux</h2>
          <div className={styles.note}>
            Signed in as {props.userDisplayName} · API {props.apiBaseUrl}
          </div>
        </div>
        {projects && projects.length > 0 && (
          <Dropdown
            label="Project"
            ariaLabel="Switch project"
            styles={{ root: { minWidth: 280 } }}
            selectedKey={projectId}
            options={projects.map((p) => ({ key: p.projectId, text: `${p.code} · ${p.name}` }))}
            onChange={(_, o) => o && setProjectId(String(o.key))}
          />
        )}
      </div>

      {!allOk && (
        <>
          <ul className={styles.checks}>
            {checks.map((c) => (
              <li key={c.label} className={styles[c.state]}>
                {c.state === 'pending' ? '…' : c.state === 'ok' ? '✓' : '✗'} {c.label}
                {c.detail && <div className={styles.detail}>{c.detail}</div>}
              </li>
            ))}
          </ul>
          <DefaultButton text="Try again" onClick={() => { runChecks().catch(() => undefined); }} />
        </>
      )}

      {projects && projects.length === 0 && (
        <MessageBar messageBarType={MessageBarType.info}>
          You don&apos;t have access to any Flux project yet. Ask a project Admin to add you{me ? `, quoting your Flux user ID ${me.userId}` : ''}.
        </MessageBar>
      )}

      {projects && projects.length > 0 && (
        <Pivot aria-label="Flux pages">
          <PivotItem headerText="Home" itemKey="home">
            {projectError && <MessageBar messageBarType={MessageBarType.error}>{projectError}</MessageBar>}
            {!project && !projectError && <Spinner size={SpinnerSize.medium} label="Loading project" />}
            {project && (
              <table className={styles.facts}>
                <tbody>
                  <tr><th>Programme</th><td>{project.programmeName}</td></tr>
                  <tr><th>Project</th><td>{project.code} · {project.name}</td></tr>
                  <tr><th>Your role</th><td>{project.role === 'admin' ? 'Admin' : 'Member'}</td></tr>
                  <tr><th>Connection</th><td className={styles.ok}>✓ API, sign-in and membership checked</td></tr>
                </tbody>
              </table>
            )}
          </PivotItem>
          <PivotItem headerText="Meetings" itemKey="meetings">
            <div className={styles.empty}>No meetings yet. Importing meetings arrives in work package 1.</div>
          </PivotItem>
          <PivotItem headerText="Actions" itemKey="actions">
            <div className={styles.empty}>No actions yet. The action register arrives in work package 3.</div>
          </PivotItem>
        </Pivot>
      )}
    </section>
  );
}
