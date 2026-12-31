/**
 * The message of the public-version queue, for the sender and the reader. It carries the job's id and no text: the worker
 * reads everything else from the job.
 */
import { z } from 'zod';

/** One job is one message. */
export const publicVersionJobMessageSchema = z.object({ jobId: z.uuid() }).strict();
