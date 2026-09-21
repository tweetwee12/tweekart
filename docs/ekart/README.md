# Ekart Elite API — working notes

`openapi.yaml` is Ekart's own spec ("Ekart API Docs", version 3.8.9) for the Elite
platform (`https://app.elite.ekartlogistics.in`), obtained 2026-09-18 from a
public third-party Go client that vendors it:
<https://github.com/entanglesoftware/ekart/blob/main/docs/openapi.yaml>.

**It is a copy, not a contract.** Ekart ships API changes to merchants directly,
so before anything here is trusted with money or shipments it must be checked
against the account — the Elite portal serves the current docs, and the calls
below can be made read-only with our own credentials.

## What the platform gives us

| Need | Endpoint |
| --- | --- |
| Token (24h, cached) | `POST /integrations/v2/auth/token/{client_id}` with `{username, password}` → `access_token`, `token_type`, `expires_in` |
| Price a parcel | `POST /data/pricing/estimate` → `shippingCharge`, `fuelSurcharge`, `codCharge`, `taxes`, `total`, `zone`, `billingWeight` |
| Pincode serviceable | `GET /api/v2/serviceability/{pincode}`, `POST /data/v3/serviceability` (pickup + drop) |
| Book | `PUT /api/v1/package/create` → `tracking_id`, `vendor`, `barcodes` |
| Label | `POST /api/v1/package/label` (PDF, or `?json_only=true`) |
| Track | `GET /api/v1/track/{id}`; public link `https://app.elite.ekartlogistics.in/track/{tracking_id}` |
| Cancel | `DELETE /api/v1/package/cancel?tracking_id=…` |
| Pickup addresses | `POST /api/v2/address`, `GET /api/v2/addresses` |
| Push updates | `POST /api/v2/webhook` — `track_updated`, `shipment_created`, `shipment_recreated` |

It maps onto what this codebase already does per parcel (migrations 065/067):
estimate → the checkout delivery charge, create → the booking, track_updated →
the parcel status, address aliases → each seller's pickup location.

## Open questions — answer these before building

1. **Seller pickup addresses.** The spec exposes `POST /api/v2/address`, but the
   create-shipment notes still say a new pickup location is registered by "contacting
   your account manager". A marketplace needs ~73 of them (103 sellers), so an
   API-registerable address is the difference between self-service and email.
   Check by listing `GET /api/v2/addresses` and registering one test address.
2. **Is `/data/pricing/estimate` enabled on our contract, and does `total` include
   GST?** The customer is charged this number (067), so it has to be the real one.
3. **Staging.** Is there a UAT base URL and a second set of credentials? Every
   booking on production costs money and moves a real parcel.
4. **Which webhooks may we register**, and is the `track_updated` status list the
   same one in `lib/shipment-tracking.ts` (Shiprocket's words differ from Ekart's).
5. **RTO/return address** per seller, and whether COD remittance is reported by API.
