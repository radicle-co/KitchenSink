/**
 * A screen's foot report: the height of its own bottom bar while it shows, and 0 when the screen goes, so the one
 * snackbar host draws above the bar and drops back when it leaves.
 * Mutation lens: a report that never clears on unmount, one that keeps the first height, or one that repeats on every
 * render each fail a row here.
 */
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ReportFootHeightContext } from '../reportFootHeightContext.js';
import { useReportFootHeight } from '../useReportFootHeight.js';

function setup(height: number) {
    const report = vi.fn();
    const wrapper = ({ children }: { readonly children: ReactNode }) => (
        <ReportFootHeightContext value={report}>{children}</ReportFootHeightContext>
    );

    return {
        report,
        hook: renderHook(
            (props: { readonly height: number }) => {
                useReportFootHeight(props.height);
            },
            {
                wrapper,
                initialProps: { height },
            },
        ),
    };
}

describe('useReportFootHeight', () => {
    it('reports each height once', () => {
        const { report, hook } = setup(142);

        expect(report.mock.calls).toEqual([[142]]);

        hook.rerender({ height: 142 });
        hook.rerender({ height: 96 });

        expect(report.mock.calls).toEqual([[142], [96]]);
    });

    it('reports 0 when the screen unmounts, and not before', () => {
        const { report, hook } = setup(142);

        hook.rerender({ height: 96 });
        expect(report).not.toHaveBeenCalledWith(0);

        hook.unmount();

        expect(report).toHaveBeenLastCalledWith(0);
    });

    it('works with no navigator above it', () => {
        expect(() =>
            renderHook(() => {
                useReportFootHeight(10);
            }),
        ).not.toThrow();
    });
});
