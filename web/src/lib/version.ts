/**
 * The label under the logo: the release version, plus the deployed commit when the host provides one
 * (Coolify sets SOURCE_COMMIT in the running container). Anything that is not a git hash is ignored.
 */
export function versionLabel(version: string, commit?: string): string {
  return /^[0-9a-f]{7,40}$/i.test(commit ?? '') ? `v${version} · ${commit!.slice(0, 7).toLowerCase()}` : `v${version}`;
}
