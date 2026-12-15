# Third-party notices

Harbor's own source code is licensed under the MIT License in [LICENSE](LICENSE).

The runtime image includes **rclone 1.76.1**, distributed under the MIT License:

- Source: https://github.com/rclone/rclone/tree/v1.76.1
- Bundled license: [third_party/rclone-COPYING](third_party/rclone-COPYING), installed in the runtime at `/usr/local/share/licenses/rclone/COPYING`.
- License: https://github.com/rclone/rclone/blob/v1.76.1/COPYING

The Dockerfile copies rclone's executable from its official image. Rclone embeds Go dependencies with their own license notices. Consult the pinned upstream source for its dependency inventory and applicable licenses. This notice does not replace those licenses or relicense upstream work.

The runtime also includes Python and Debian packages under their respective licenses. Their installed license/copyright files remain in the image, including `/usr/share/doc` for Debian packages. Harbor is not affiliated with or endorsed by pCloud, Amazon Web Services, Coolify, or Dokploy.
