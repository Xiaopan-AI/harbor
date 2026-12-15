# Harbor

**Your cloud storage. One S3-compatible endpoint.**

Harbor is an open-source, self-hosted gateway for sending backups to the cloud storage you already own. Built on [rclone](https://rclone.org/), it aims to expose an S3-compatible endpoint backed by pCloud, with a small deployment footprint and straightforward configuration.

A project by [Xiaopan AI](https://www.xiaopan.ai).

> **Status: early development.** This branch contains the project introduction only. The initial application, deployment configuration, tests, and license will be proposed in a separate pull request. Harbor is not yet ready to deploy or rely on for backups.

## Why Harbor?

Many backup tools can write to an S3-compatible destination. Your existing cloud storage may not offer one.

Harbor connects the two. The goal is to let tools such as Coolify and Dokploy send database dumps and other backup files to pCloud through a familiar S3 interface, without requiring each tool to support pCloud directly.

```text
Coolify / Dokploy / backup clients
                │
        S3 API over HTTPS
                │
       Your Harbor instance
                │
             rclone
                │
      pCloud / Backups / <bucket>
```

Harbor is a gateway—not a database backup engine, a storage provider, or a complete implementation of Amazon S3.

## Design goals

- **pCloud first.** Store backups under `Backups` by default, with a configurable root folder.
- **Secure defaults.** Require S3 credentials, keep provider credentials separate from client credentials, and avoid anonymous access.
- **Simple to operate.** A small container suitable for Coolify, Dokploy, or Docker Compose.
- **Configuration, not a control panel.** Environment variables and mounted secrets rather than an internet-facing administration UI.
- **Build on rclone.** Reuse its storage integrations rather than invent another transfer engine.
- **Honest backup semantics.** Make the difference between local staging and completed offsite storage explicit.
- **Room to grow.** Keep the gateway adaptable to other rclone-supported storage backends without making the first release complicated.

These are goals for the initial implementation, not a list of features already available on this branch.

## Important boundaries

Rclone describes [`serve s3`](https://rclone.org/commands/rclone_serve_s3/) as experimental. Harbor will inherit its compatibility limits; an S3-compatible endpoint is not a promise of every S3 feature.

Before using Harbor for important data:

- Test your actual backup client, including large multipart uploads.
- Provision local working disk for uploads that require staging. The [pCloud backend](https://rclone.org/pcloud/) needs the upload size in advance, so multipart uploads can require local temporary files even when VFS caching is off.
- Put public endpoints behind HTTPS and restrict network access where practical.
- Encrypt sensitive backups and keep recovery keys independently accessible.
- Verify downloads and practice restoring your databases.
- Keep an additional independent copy for data you cannot afford to lose.

Harbor should not be treated as an immutable backup vault or a substitute for a tested recovery plan.

## Roadmap

The first implementation pull request is intended to include:

- [ ] An authenticated S3 gateway backed by pCloud.
- [ ] A configurable backup root and deployment settings.
- [ ] Dockerfile and Docker Compose deployment options.
- [ ] Coolify and Dokploy setup instructions.
- [ ] Credential setup, storage sizing, and security guidance.
- [ ] Automated configuration tests and local S3 integration checks.
- [ ] An MIT license and contributor guidance.

Real pCloud connectivity and backup-client compatibility will need explicit verification; local tests alone will not establish them.

## Contributing

Issues and focused pull requests are welcome. Useful contributions include reproducible compatibility reports, deployment improvements, documentation, and tests.

Please do not include cloud tokens, S3 secrets, database dumps, or private backup filenames in issues or pull requests. For a suspected credential exposure or security vulnerability, contact **hello@xiaopan.ai** rather than publishing sensitive details in a public issue.

## License and acknowledgements

The initial implementation is planned for release under the **MIT License**; the license text will be included in that pull request. No application code is published on this branch yet.

Harbor builds on the work of the [rclone](https://rclone.org/) community. Rclone and other dependencies retain their own licenses. Harbor is an independent Xiaopan AI project, not an official pCloud product.
