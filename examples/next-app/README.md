# Next.js (App Router) example

Files to copy into a Next.js 15/16 app. Set these server-only env vars (no `NEXT_PUBLIC_` prefix):

```bash
CARGOIMG_API_KEY=cimg_live_…
# CARGOIMG_BASE_URL=https://cargoimg.ethereal.ro   # optional, this is the default
```

- `app/api/cargoimg/[...path]/route.ts`: proxy used by the client hooks/components.
- `app/trucks/page.tsx`: Server Component, resolved on the server (no client JS, no proxy).
- `app/trucks/picker.tsx`: Client Component with dependent catalog hooks.
