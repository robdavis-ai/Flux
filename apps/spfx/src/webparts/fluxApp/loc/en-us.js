define([], function() {
  return {
    "PropertyPaneDescription": "Flux reads its API address from the tenant properties FluxApiBaseUrl and FluxApiResource (see docs/runbooks/wp0-checkpoint.md). Leave these blank unless you are testing against a different API.",
    "ConnectionGroupName": "Override (testing only)",
    "ApiBaseUrlLabel": "Flux API base URL override",
    "ApiBaseUrlHelp": "Blank uses the tenant property FluxApiBaseUrl, e.g. https://localhost:7443",
    "ApiResourceLabel": "Flux API Application ID URI override",
    "ApiResourceHelp": "Blank uses the tenant property FluxApiResource, e.g. api://<client id>"
  }
});
