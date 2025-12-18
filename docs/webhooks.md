# Webhooks & Sicherheit

## Inbound (von Shopware → API)
- Empfänger: `POST /shopware/order-created` (bereits implementiert).
- Auth: Bearer Token (JWT oder `API_TOKEN`), zusätzlich HMAC-Signatur empfohlen.
- Header-Vorschlag:
  - `X-Signature` = `sha256=<hex>` HMAC über Raw-Body mit `WEBHOOK_SECRET`.
  - `X-Timestamp` = Unix-Zeit (Sekunden). Replay-Schutz: lehne Requests ab, die älter als z.B. 5 Minuten sind.
- Prüfschritte:
  1) Timestamp prüfen (< 300s Drift).
  2) HMAC vergleichen (konstante Zeit).
  3) Bearer Token prüfen (JWT/API_TOKEN).

## Outbound (von API → Shopware-App) — implementiert (Best-Effort)
- Ereignis: Render fertig (`render_jobs.status` -> `succeeded`).
- Empfänger-URL: in Config/DB hinterlegen (z.B. `SHOPWARE_WEBHOOK_URL`).
- Auth: HMAC-Signatur und optional Bearer/Basic, abhängig von Shopware-App.
- Payload-Vorschlag:
  ```json
  {
    "orderId": "SW10001",
    "lineItemId": "line-1",
    "projectId": 123,
    "renderJobId": 789,
    "pdfUri": "storage/renderings/job-789.pdf",
    "status": "succeeded",
    "timestamp": 1700000000
  }
  ```
- Signatur: `X-Signature` = `sha256=<hex>` HMAC über Raw-Body mit `WEBHOOK_SECRET`.
- Verhalten aktuell: Sendet best-effort bei erfolgreichem Render, kein Retry. Bei fehlender URL/Secret no-op. Timeout per `WEBHOOK_TIMEOUT_MS` (default 5000 ms).

## Konfiguration
- `.env`:
  - `WEBHOOK_SECRET` – gemeinsames Geheimnis für HMAC.
  - `SHOPWARE_WEBHOOK_URL` – Ziel-URL für Render-Complete Notification.
  - `WEBHOOK_TIMEOUT_MS` – Timeout für Outbound.
  - `WEBHOOK_RETRY` – optional Retry-Strategie (Anzahl, Backoff).

## Implementierungsplan (Inbound)
1) Raw-Body Middleware aktivieren (Express): `app.use(bodyParser.json({ verify: (req, res, buf) => { (req as any).rawBody = buf } }))`.
2) Middleware `verifyHmac`:
   - Hole `X-Signature`, `X-Timestamp`.
   - Prüfe Drift.
   - Berechne `crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex')`.
   - Konstante Zeit Vergleich.
3) Auf `/shopware/order-created` anwenden (zusätzlich zum Bearer-Auth).

## Implementierungsplan (Outbound)
1) Nach Render-Job success (in Worker/Simulator) HTTP POST an `SHOPWARE_WEBHOOK_URL`.
2) Signatur mit `WEBHOOK_SECRET`, Timestamp im Header.
3) Fehlerbehandlung: Retry (z.B. 3x mit exponentiellem Backoff) bei 5xx/Timeout.
4) Logging, aber keine sensiblen Daten.

## Tests
- Unit: HMAC-Verify mit Fixtures, Replay > 300s ablehnen.
- Integration: Mock-Server (z.B. nock oder lokaler Express) für Outbound.

## Hinweise
- In Prod: HTTPS erzwingen, keine Secrets in Logs, Rate-Limits.
- Webhook-Body stabil halten (Versionierung via Header `X-Webhook-Version`).
