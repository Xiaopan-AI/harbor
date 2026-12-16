# Third-party notices

Harbor's own source code is licensed under the MIT License in [LICENSE](LICENSE). Third-party components keep their own licenses; this file does not relicense them.

## Gateway image

- **rclone 1.76.1**, MIT License. Source: https://github.com/rclone/rclone/tree/v1.76.1. The license is in [gateway/third_party/rclone-COPYING](gateway/third_party/rclone-COPYING) and installed in the image at `/usr/local/share/licenses/rclone/COPYING`. rclone embeds Go dependencies under their own licenses; see its source for the inventory.
- **Node.js 24** and Debian packages from the `node:24-bookworm-slim` base image, under their own licenses (Debian copyright files are under `/usr/share/doc` in the image).

## Web image

Runtime npm dependencies, each with its license file in `node_modules`:

| Package | License |
| --- | --- |
| next, react, react-dom | MIT |
| @logto/next | MIT |
| drizzle-orm | Apache-2.0 |
| pg | MIT |
| zod | MIT |
| server-only | MIT |
| stripe | MIT |

Their transitive dependencies are listed in `web/package-lock.json`. The IBM Plex Sans and IBM Plex Mono fonts are downloaded at build time and served by the app under the SIL Open Font License 1.1. The base image is the same Node.js and Debian image as the gateway's.

Harbor is not affiliated with or endorsed by pCloud, Amazon Web Services, Logto, Stripe, Coolify or Dokploy.
