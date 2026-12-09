/**
 * @module @commise/features-recipes/form — the props of the Source row's render leaves, written once for both platforms
 * (ADR-0089, ADR-0100). A native leaf extends its web props with `onOpen`, because React Native has no declarative link.
 */
import type { SourceInputView } from './sourceFieldView.js';

/** A native leaf that opens an address says how: the platform's URL opener, injected. */
export interface SourceRowOpens {
    /** Open an address in the browser. */
    readonly onOpen: (url: string) => void;
}

/** Props for `SourceOutsideLink`. */
export interface SourceOutsideLinkProps {
    /** The link's words. */
    readonly text: string;
    /** The address it opens in the browser. */
    readonly href: string;
}

/** Props for `SourceHelpLink`. */
export interface SourceHelpLinkProps {
    /** The support page for this recipe, or `undefined` when no address is configured: then nothing is drawn. */
    readonly href?: string;
    /** The link's words. */
    readonly text: string;
}

/** Props for `SourceCitation`. */
export interface SourceCitationProps {
    /** The citation, or `undefined` when there is none: then nothing is drawn. */
    readonly text?: string;
}

/** Props for `SourceStartButton`. */
export interface SourceStartButtonProps {
    /** The button's words. */
    readonly label: string;
    /** The cook pressed it. */
    readonly onPress: () => void;
}

/** Props for `SourceOwnRow`. */
export interface SourceOwnRowProps {
    /** The answer in words: "I wrote this". */
    readonly answer: string;
    /** The support page, or `undefined` when no address is configured. */
    readonly askHref?: string;
    /** The cook asked to change the answer. */
    readonly onChangeAnswer: () => void;
}

/** Props for `SourceAnsweredRow`. */
export interface SourceAnsweredRowProps {
    /** The answer in words. */
    readonly answer: string;
    /** The citation, or `undefined` when there is none. */
    readonly citation?: string;
    /** The cook asked to change the answer. */
    readonly onChangeAnswer: () => void;
}

/** Props for `SourceLockedLinkRow`. */
export interface SourceLockedLinkRowProps {
    /** The site's name. */
    readonly site: string;
    /** The address of the page. */
    readonly url: string;
    /** The support page, or `undefined` when no address is configured. */
    readonly askHref?: string;
}

/** Props for `SourceLockedAnswerRow`. */
export interface SourceLockedAnswerRowProps {
    /** The answer in words, or `undefined` when this app cannot word it: then no answer line is drawn. */
    readonly answer?: string;
    /** The citation, or `undefined` when there is none. */
    readonly citation?: string;
    /** The support page, or `undefined` when no address is configured. */
    readonly askHref?: string;
    /** A counter the host advances when the answer is to take focus. */
    readonly focusSignal: number;
}

/** Props for `SourceInputRow`. */
export interface SourceInputRowProps {
    /** What the field draws. */
    readonly view: SourceInputView;
    /** The cook typed in the field. */
    readonly onChange: (text: string) => void;
    /** The cook left the field, or pressed its Done key. */
    readonly onTouched: () => void;
    /** "Remove source". */
    readonly onRemove: () => void;
    /** The cook asked to say where the recipe is from. */
    readonly onSayWhere: () => void;
}

/** The props of a leaf on the phone: the web props and how it opens an address. */
export type SourceNativeProps<Web> = Web & SourceRowOpens;
