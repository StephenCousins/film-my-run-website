# parkrun relay

Tiny Bun service that fetches `https://www.parkrun.org.uk/parkrunner/<id>/all/`
for the website. Needed because parkrun refuses the Hetzner server's IP but
accepts Railway's.

- Hosted as a Railway Function in project `fmr-parkrun-relay`.
- `GET /?id=<digits>` with header `x-relay-token: <secret>` returns parkrun's HTML
  (HTTP 200) with parkrun's real status in the `x-parkrun-status` header.
- Wrong/missing token: 401. Non-digit id: 400. Requests are queued 10s apart; more than 3 waiting: 429.
- `RELAY_SECRET` is set as a variable on the Railway service. Never commit it.
- To change it: edit `index.ts`, then update the function's source code in Railway.
