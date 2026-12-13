export const CREDENTIAL_STORAGE_FULL_MESSAGE = "Local storage is full. Free disk space before continuing.";

/** A local credential I/O failure, with no private filesystem diagnostic attached. */
export class CredentialStorageFullError extends Error {
  readonly code = "ENOSPC";
  constructor() { super(CREDENTIAL_STORAGE_FULL_MESSAGE); }
}
