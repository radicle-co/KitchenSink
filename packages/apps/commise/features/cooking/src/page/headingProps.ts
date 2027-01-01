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
    /** The place, longest first, drawn as plain text. Absent while there is no place to name. */
    readonly place?: Labels;
    /** The button that opens the ingredients. Absent while there is no list. */
    readonly ingredients?: HeadingDisclosure & { readonly label: string };
}
