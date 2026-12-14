/**
 * The sidebar's ground. It used to paint a vertical ramp, two tonal pools and four gold flow-lines over `bg-shell`.
 * Owner decision (2026-12-14): the sidebar is ONE flat deep navy, everywhere. Every shell that mounts this already has
 * `bg-shell`, so this renders nothing and the call sites stay as they are (a future ground treatment lands here).
 */
export function ShellAtmosphere() {
  return null;
}
