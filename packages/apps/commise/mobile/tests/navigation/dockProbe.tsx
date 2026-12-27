/** A task stub for the navigator's foot tests: it shows the foot it reads, and reports a height like a bottom bar. */
import { PageFootContext, useReportFootHeight } from '@commise/ui/popup-insets';
import { useContext, type JSX } from 'react';
import { Text } from 'react-native';

/**
 * A task stub with a bottom bar: it shows the foot it reads, and reports `height` the way a real task does. The navigator
 * adds the route. No button, so a test sees the navigator's own timing.
 */
export function DockProbe({ name, height }: { readonly name: string; readonly height: number }): JSX.Element {
    const foot = useContext(PageFootContext);
    useReportFootHeight(height);

    return <Text accessibilityRole="header">{`${name} foot ${String(foot)}`}</Text>;
}
