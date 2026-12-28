/** A full git commit id, as the ledger records it and a merge base must print it. */
export const COMMIT = /^[0-9a-f]{40}$/u;

/** Whether `value` is a full commit id. */
export const isCommit = (value: string): boolean => COMMIT.test(value);
