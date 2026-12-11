// THROWAWAY PROOF CODE (FX-02). Single Part App Page web part that calls the Flux proof API
// as the signed-in user. The API address and Entra resource are web part properties, set on
// the page after install, so nothing tenant-specific is compiled into the package.
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Version } from '@microsoft/sp-core-library';
import { type IPropertyPaneConfiguration, PropertyPaneTextField } from '@microsoft/sp-property-pane';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';

import * as strings from 'FluxAppWebPartStrings';
import FluxApp from './components/FluxApp';
import { IFluxAppProps } from './components/IFluxAppProps';
import { FluxApiClient } from './api/FluxApiClient';

export interface IFluxAppWebPartProps {
  /** Base URL of the Flux API, for the proof e.g. https://localhost:7443 */
  apiBaseUrl: string;
  /** Application ID URI (or client ID) of the Flux API app registration, e.g. api://<client-id> */
  apiResource: string;
}

export default class FluxAppWebPart extends BaseClientSideWebPart<IFluxAppWebPartProps> {
  private _root: Root | undefined;

  public render(): void {
    const { apiBaseUrl, apiResource } = this.properties;
    const configured = !!apiBaseUrl && !!apiResource;
    const element: React.ReactElement<IFluxAppProps> = React.createElement(FluxApp, {
      userDisplayName: this.context.pageContext.user.displayName,
      api: configured ? new FluxApiClient(this.context.aadHttpClientFactory, apiResource, apiBaseUrl) : undefined,
      apiBaseUrl,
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
                PropertyPaneTextField('apiBaseUrl', { label: strings.ApiBaseUrlLabel, description: strings.ApiBaseUrlHelp }),
                PropertyPaneTextField('apiResource', { label: strings.ApiResourceLabel, description: strings.ApiResourceHelp }),
              ],
            },
          ],
        },
      ],
    };
  }
}
