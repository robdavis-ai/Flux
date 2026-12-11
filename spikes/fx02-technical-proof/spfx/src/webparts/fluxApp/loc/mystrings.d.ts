declare interface IFluxAppWebPartStrings {
  PropertyPaneDescription: string;
  ConnectionGroupName: string;
  ApiBaseUrlLabel: string;
  ApiBaseUrlHelp: string;
  ApiResourceLabel: string;
  ApiResourceHelp: string;
}

declare module 'FluxAppWebPartStrings' {
  const strings: IFluxAppWebPartStrings;
  export = strings;
}
