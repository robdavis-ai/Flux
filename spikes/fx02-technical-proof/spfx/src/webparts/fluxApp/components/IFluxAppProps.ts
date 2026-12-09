import type { FluxApiClient } from '../api/FluxApiClient';

export interface IFluxAppProps {
  userDisplayName: string;
  /** Undefined until the API URL and resource are set in the web part properties. */
  api: FluxApiClient | undefined;
  apiBaseUrl: string;
}
