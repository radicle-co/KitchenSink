/**
 * @module page/StepRule — the thin rule that ends a step with no timer (web).
 */
import type { FC } from 'react';

/**
 * A decorative rule.
 *
 * @componentKind render
 */
export const StepRule: FC = () => <div aria-hidden="true" className="h-px w-full bg-line-rule" />;
