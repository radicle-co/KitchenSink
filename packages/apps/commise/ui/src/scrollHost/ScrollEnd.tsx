/**
 * @module @commise/ui/scroll-host — the web {@link ScrollEnd}: nothing. The web document makes the snackbar's room
 * itself (`snackbar/snackbarRoom.ts`), and its field reveals need no blank space.
 *
 * @pattern Null Object — the platform twin that draws nothing
 */
import type { FC } from 'react';

/**
 * Draws nothing on web.
 *
 * @componentKind orchestration
 */
export const ScrollEnd: FC = () => null;
