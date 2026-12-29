import { createRouteHandler } from "cargoimg/next";

// Proxies /api/cargoimg/* to the cargoimg API with the server-side key.
// Every call through here spends your quota, so gate it if the page is public.
export const { GET } = createRouteHandler({
  limits: { maxWidth: 1600 },
  // allow: async (request) => Boolean(await getSession(request)),
});
