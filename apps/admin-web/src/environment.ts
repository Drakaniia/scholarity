export const hostedDemo = import.meta.env.MODE === "demo" || import.meta.env.VITE_HOSTED_DEMO === "true";
export const apiOrigin = hostedDemo ? "" : (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "http://localhost:4000";
export const apiBase = `${apiOrigin}/api`;
export const themeKey = hostedDemo ? "sch-hosted-admin-theme" : "sch-admin-theme";
