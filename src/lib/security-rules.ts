export function assertCancellationAllowed(ownerId: string, callerId: string, isAdmin: boolean, force: boolean) {
  if (force && !isAdmin) throw new Error("Forbidden");
  if (ownerId !== callerId && !isAdmin) throw new Error("Forbidden");
}
export function ownsConnectAccount(storedId: string | null | undefined, requestedId: string | undefined) {
  return !requestedId || (!!storedId && storedId === requestedId);
}
export function assertEligibleRequest(status: string, ownerId: string, callerId: string) {
  if (status !== "open" || ownerId === callerId) throw new Error("この依頼には申請できません。");
}
export function isPrivateHookKey(provided: string | null, expected: string | undefined) {
  return !!expected && !!provided && provided === expected;
}
export function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}