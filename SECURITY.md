# Security Policy

## Reporting a Vulnerability

Please report suspected security vulnerabilities responsibly by contacting the repository maintainers privately rather than opening a public issue. Include:

- A clear description of the affected component or flow
- Steps to reproduce or a minimal proof of concept
- Potential impact on Stellar wallet signing, stream state, or user funds

## Security Practices

- Transaction signing is always delegated to the user's connected Stellar wallet; private keys are never stored or transmitted by the frontend.
- Untrusted token metadata (symbols and decimals) is sanitized and validated before rendering.
- CSV exports guard against spreadsheet formula injection.
