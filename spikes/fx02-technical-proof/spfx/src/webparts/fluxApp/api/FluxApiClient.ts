// Calls the Flux API with a delegated Entra token for the signed-in user (AadHttpClient).
// SharePoint obtains the token; the API validates it and checks project membership itself.
import { AadHttpClient, type AadHttpClientFactory, type HttpClientResponse } from '@microsoft/sp-http';

export interface IProject { projectId: string; code: string; name: string; role: string }
export interface ISegment { segmentId: string; speaker: string; startMs: number | null; text: string }
export interface IProposal {
  proposalId: string;
  fields: { action: string; owner: string; due: string | null };
  evidence: { segmentId: string; excerpt: string }[];
  flags: string[];
  confidence: string;
  state: string;
}
export interface IJob {
  jobId: string;
  title: string;
  state: 'queued' | 'running' | 'waiting_for_ai' | 'failed' | 'done';
  attempts: number;
  lastErrorCode: string | null;
  model: { name: string; server: string } | null;
  droppedCount: number | null;
  segments: ISegment[];
  proposals: IProposal[];
}

export class FluxApiError extends Error {
  constructor(public status: number, public code: string, message: string, public correlationId?: string) {
    super(message);
  }
}

export class FluxApiClient {
  private _client: Promise<AadHttpClient>;
  constructor(factory: AadHttpClientFactory, resource: string, private _baseUrl: string) {
    this._client = factory.getClient(resource);
    this._baseUrl = _baseUrl.replace(/\/$/, '');
  }

  public async health(): Promise<{ status: string }> {
    // Health is anonymous; use the same client so the same network path is proved.
    return this._call('GET', '/v1/health');
  }
  public me(): Promise<{ oid: string; name: string | null }> {
    return this._call('GET', '/v1/me');
  }
  public async projects(): Promise<IProject[]> {
    return (await this._call<{ items: IProject[] }>('GET', '/v1/me/projects')).items;
  }
  public createProofJob(projectId: string, body: { title: string; meetingDate: string; transcriptText: string }): Promise<IJob> {
    return this._call('POST', `/v1/projects/${projectId}/proof-jobs`, body);
  }
  public job(projectId: string, jobId: string): Promise<IJob> {
    return this._call('GET', `/v1/projects/${projectId}/proof-jobs/${jobId}`);
  }
  public retry(projectId: string, jobId: string): Promise<IJob> {
    return this._call('POST', `/v1/projects/${projectId}/proof-jobs/${jobId}/retry`);
  }

  private async _call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const client = await this._client;
    let res: HttpClientResponse;
    try {
      const options = { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined };
      res = method === 'GET' ? await client.get(this._baseUrl + path, AadHttpClient.configurations.v1, options) : await client.post(this._baseUrl + path, AadHttpClient.configurations.v1, options);
    } catch (e) {
      // Network-level failure: API not running, certificate not trusted, or browser blocked the local call.
      throw new FluxApiError(0, 'network', `Could not reach the Flux API at ${this._baseUrl}. ${(e as Error).message}`);
    }
    const text = await res.text();
    const json = text ? JSON.parse(text) : undefined;
    if (!res.ok) throw new FluxApiError(res.status, json?.code ?? 'http_error', json?.message ?? `HTTP ${res.status}`, json?.correlationId);
    return json as T;
  }
}
