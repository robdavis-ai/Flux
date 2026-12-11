// Flux web part (WP0 shell, FX-06). Intended for a Single Part App Page on the Flux site.
// Where the API lives is environment configuration, never part of the package:
//   tenant properties FluxApiBaseUrl and FluxApiResource (set by the tenant admin, see the WP0 runbook),
//   optionally overridden by this web part's properties for testing.
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Version } from '@microsoft/sp-core-library';
import { SPHttpClient } from '@microsoft/sp-http';
import { type IPropertyPaneConfiguration, PropertyPaneTextField } from '@microsoft/sp-property-pane';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';

import * as strings from 'FluxAppWebPartStrings';
import FluxApp from './components/FluxApp';
import { IFluxAppProps } from './components/IFluxAppProps';
import { FluxApiClient } from './api/FluxApiClient';

export interface IFluxAppWebPartProps {
  apiBaseUrlOverride: string;
  apiResourceOverride: string;
}

export const TENANT_PROPERTY_API_URL = 'FluxApiBaseUrl';
export const TENANT_PROPERTY_API_RESOURCE = 'FluxApiResource';

export default class FluxAppWebPart extends BaseClientSideWebPart<IFluxAppWebPartProps> {
  private _root: Root | undefined;
  private _tenant: { apiBaseUrl: string; apiResource: string } = { apiBaseUrl: '', apiResource: '' };
  private _configError: string | undefined;

  protected async onInit(): Promise<void> {
    await super.onInit();
    try {
      const [apiBaseUrl, apiResource] = await Promise.all([this._tenantProperty(TENANT_PROPERTY_API_URL), this._tenantProperty(TENANT_PROPERTY_API_RESOURCE)]);
      this._tenant = { apiBaseUrl, apiResource };
    } catch (e) {
      this._configError = `Could not read the Flux tenant properties: ${(e as Error).message}`;
    }
  }

  /** Reads a tenant property (storage entity in the tenant app catalogue). Empty string when not set. */
  private async _tenantProperty(key: string): Promise<string> {
    const url = `${this.context.pageContext.web.absoluteUrl}/_api/web/GetStorageEntity('${encodeURIComponent(key)}')`;
    const res = await this.context.spHttpClient.get(url, SPHttpClient.configurations.v1);
    if (!res.ok) throw new Error(`HTTP ${res.status} reading ${key}`);
    const body = (await res.json()) as { Value?: string | null };
    return (body.Value ?? '').trim();
  }

  public render(): void {
    const apiBaseUrl = (this.properties.apiBaseUrlOverride || this._tenant.apiBaseUrl).trim();
    const apiResource = (this.properties.apiResourceOverride || this._tenant.apiResource).trim();
    const configured = !!apiBaseUrl && !!apiResource;
    const element: React.ReactElement<IFluxAppProps> = React.createElement(FluxApp, {
      userDisplayName: this.context.pageContext.user.displayName,
      api: configured ? new FluxApiClient(this.context.aadHttpClientFactory, apiResource, apiBaseUrl) : undefined,
      apiBaseUrl,
      configError: this._configError,
      storageKey: `flux:selectedProject:${this.context.pageContext.web.id.toString()}`,
    });
    if (!this._root) this._root = createRoot(this.domElement);
    this._root.render(element);
  }

  protected onDispose(): void {
    this._root?.unmount();
    this._root = undefined;
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }

  protected get disableReactivePropertyChanges(): boolean {
    return true;
  }

  protected getPropertyPaneConfiguration(): IPropertyPaneConfiguration {
    return {
      pages: [
        {
          header: { description: strings.PropertyPaneDescription },
          groups: [
            {
              groupName: strings.ConnectionGroupName,
              groupFields: [
                PropertyPaneTextField('apiBaseUrlOverride', { label: strings.ApiBaseUrlLabel, description: strings.ApiBaseUrlHelp }),
                PropertyPaneTextField('apiResourceOverride', { label: strings.ApiResourceLabel, description: strings.ApiResourceHelp }),
              ],
            },
          ],
        },
      ],
    };
  }
}
