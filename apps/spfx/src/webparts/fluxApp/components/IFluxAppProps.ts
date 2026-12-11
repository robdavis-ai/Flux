import type { FluxApiClient } from '../api/FluxApiClient';

export interface IFluxAppProps {
  userDisplayName: string;
  /** Undefined until the API URL and resource are configured (tenant properties or override). */
  api: FluxApiClient | undefined;
  apiBaseUrl: string;
  configError?: string;
  /** localStorage key for the last selected project on this site. */
  storageKey: string;
}
