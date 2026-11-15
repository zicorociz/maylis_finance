/** A slow initial session read must never overwrite a newer sign-in/sign-out event. */
export function restorationIsCurrent(
  startRevision: number,
  eventRevision: number,
  mounted: boolean,
) {
  return mounted && startRevision === eventRevision;
}
