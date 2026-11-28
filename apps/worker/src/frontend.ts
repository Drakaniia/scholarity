interface FrontendBindings { API: Fetcher; ASSETS: Fetcher }
export default {
  fetch(request: Request, env: FrontendBindings) {
    const { pathname } = new URL(request.url);
    return pathname === "/api" || pathname.startsWith("/api/") ? env.API.fetch(request) : env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<FrontendBindings>;
