# Security and privacy

## Where information goes

- The service listens on `127.0.0.1`. Use one trusted device, a dedicated browser profile and the same host and port each time. Keep it off public networks.
- Blockchain and intelligence providers receive the requested public address where needed. They may log IP addresses, query parameters and timing. A cross-network EVM search sends the address to many operators. Disable the sweep in **Settings** before a sensitive query. Consult [provider details](SOURCES.md).
- Public screening lists are downloaded for local matching. The optional agency list is stored in the browser. Investigating a matching address separately initiates a normal external lookup.
- Browser storage holds unencrypted checkpoints, search history, settings, watchlists, alerts and saved case notes. Clear search history and investigation archives separately, or use **Settings → Erase local workspace**. Exported files and backups require separate handling.
- Keep `.env`, exports, saved reports and operational material outside version control. JSON may include matched labels, counterparties and public records. A checksum helps detect file changes when stored separately. It cannot verify a provider or prove who created the report.

## Safe handling

Only public addresses belong in a search. The app never needs a private key, seed phrase, signing prompt or wallet connection. Treat symbols, labels, token names and URLs as untrusted. Verify the chain, hash, time, contract and issuer independently. Import CSV identifiers as text to prevent rounding.

This build has no application accounts, encrypted case database, immutable audit trail or background monitoring service. Evaluate those requirements and data-provider rights before institutional use.

## Reporting an issue

For security-sensitive reports, use GitHub's private vulnerability reporting option if available or contact the repository owner through a private channel. Avoid public disclosure of credentials, private wallet addresses, account identifiers or live case material. Include the version, a minimal synthetic reproduction, expected behavior and observed impact. Report ordinary defects using the [contribution guidelines](CONTRIBUTING.md).
