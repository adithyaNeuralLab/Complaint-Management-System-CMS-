# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `5.0.x` | Yes (Active LTS) |
| `4.15.x` | Security fixes only |
| `< 4.15.0` | Unsupported — upgrade to `v5.0.0` |

## Reporting a Vulnerability
Please **do not** open a public GitHub issue for security vulnerabilities.
1. Use GitHub **Private Vulnerability Reporting** (Security tab → Report a vulnerability) or email the maintainers directly.
2. Include reproduction steps, affected endpoint/component, impact assessment, and any suggested patch.
3. We acknowledge reports within **48 hours** and target remediation within **7 business days** for critical/high findings.

## Security Posture & Verification
- **Zero-trust auth**: JWT + refresh rotation, TOTP 2FA, WebAuthn Passkeys, account lockout, scrypt hashing, HIBP k-anonymity breach check.
- **Data protection**: AES-256-GCM field-level encryption with key rotation, SHA-256 hash-chained tamper-evident audit logs, DPDP/GDPR export & erasure.
- **Supply chain**: Automated Dependabot, CodeQL SAST, Trivy container scans, CycloneDX SBOM, Cosign image signing, and `npm audit` = 0 vulnerabilities.
- See [`docs/threat-model-and-asvs.md`](docs/threat-model-and-asvs.md) for the STRIDE threat model and OWASP ASVS L2 mapping.
