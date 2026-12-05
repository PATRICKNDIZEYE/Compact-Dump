// Root path where the Compact web workspace is mounted.
// Local dev and tests serve the web app at "/", while the single-domain production edge
// (mail.runcompact.com) serves the landing site at "/" and mounts the web app at "/app".
const raw = (import.meta.env.VITE_APP_PATH ?? "/").trim().replace(/\/+$/, "")
export const APP_PATH = raw === "" ? "/" : raw.startsWith("/") ? raw : `/${raw}`
