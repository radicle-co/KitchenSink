/**
 * @module page/headingProps — what the header of the cooking page is handed, the same on web and native.
 */
import type { Labels } from '@commise/ui/label-fit';

/** A header button that opens a list over the reading area. */
export interface HeadingDisclosure {
    readonly expanded: boolean;
    readonly onPress: () => void;
}

export interface CookingHeadingProps {
    /** Leaves cooking mode. */
    readonly exit: { readonly label: string; readonly name: string; readonly onPress: () => void };
    /** The steps button. Absent while there is no place to name. */
    readonly place?: HeadingDisclosure & {
        /** The visible place, longest first. */
        readonly labels: Labels;
        /** The spoken name of each label, in the same order. A slash form takes the full name. */
        readonly names: Labels;
    };
    /** The button that opens the ingredients. Absent while there is no list. */
    readonly ingredients?: HeadingDisclosure & { readonly label: string };
}
