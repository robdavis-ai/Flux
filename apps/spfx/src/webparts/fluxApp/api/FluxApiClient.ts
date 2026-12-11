// Calls the Flux API with a delegated Entra token for the signed-in user (AadHttpClient).
// SharePoint obtains the token; the API validates it and checks project membership itself.
// Shapes follow packages/contracts/openapi.json (WP0 routes).
import { AadHttpClient, type AadHttpClientFactory, type HttpClientResponse } from '@microsoft/sp-http';

export interface IHealth { status: 'ok' | 'degraded'; version: string; database: 'ok' | 'unavailable' }
// eslint-disable-next-line @rushstack/no-new-null -- the API sends JSON null when Entra has no display name
export interface IMe { userId: string; displayName: string | null }
export interface IProject { projectId: string; code: string; name: string; programmeName: string; role: 'admin' | 'member' }

export class FluxApiError extends Error {
  constructor(public status: number, public code: string, message: string, public correlationId?: string) {
    super(message);
  }
}

export class FluxApiClient {
  private _client: Promise<AadHttpClient>;
  private _baseUrl: string;

  constructor(factory: AadHttpClientFactory, resource: string, baseUrl: string) {
    this._client = factory.getClient(resource);
    this._baseUrl = baseUrl.replace(/\/$/, '');
  }

  public get baseUrl(): string {
    return this._baseUrl;
  }

  /** Stage (a). Anonymous on the API; sent through the same client so the same network path is proved. */
  public health(): Promise<IHealth> {
    return this._get('/health');
  }
  public me(): Promise<IMe> {
    return this._get('/v1/me');
  }
  public async projects(): Promise<IProject[]> {
    return (await this._get<{ items: IProject[] }>('/v1/me/projects')).items;
  }
  public project(projectId: string): Promise<IProject> {
    return this._get(`/v1/projects/${encodeURIComponent(projectId)}`);
  }

  private async _get<T>(path: string): Promise<T> {
    const client = await this._client;
    let res: HttpClientResponse;
    try {
      res = await client.get(this._baseUrl + path, AadHttpClient.configurations.v1);
    } catch (e) {
      // Network-level failure: API not running, certificate not trusted, or the browser blocked the local call.
      throw new FluxApiError(0, 'network', `Could not reach the Flux API at ${this._baseUrl}. ${(e as Error).message}`);
    }
    const text = await res.text();
    let json: { code?: string; message?: string; correlationId?: string } | undefined;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (!res.ok) throw new FluxApiError(res.status, json?.code ?? 'http_error', json?.message ?? `HTTP ${res.status}`, json?.correlationId);
    return json as T;
  }
}
