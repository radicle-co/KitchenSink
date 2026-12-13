'use client';

/**
 * @module @commise/ui/input — the web design-system {@link Input}: a one-line text field on the shared field surface
 * (`FIELD_CLASS`), named by the `FieldLabel` above it through `htmlFor`.
 *
 * Render and controlled: it owns no state. `invalid` sets `aria-invalid`, which the surface reads for its
 * `danger` edge; `describedBy` names the caller's message. Return in the field calls `onSubmit`.
 *
 * @pattern Template — one field geometry (`FIELD_CLASS`), rendered by both text-field leaves
 * @pattern Adapter over the DOM focus API — a level-triggered focus request, acknowledged once taken. It is the one
 *     reason this leaf holds a ref: `.focus()` has no declarative form.
 */
import { useRef, type FC } from 'react';

import { FIELD_CLASS } from './fieldClass.js';
import type { InputProps } from './props.js';
import { useFocusRequest } from '../focusRequest/useFocusRequest.js';

/** The HTML `autocorrect` value for a boolean, absent when the caller left it to the platform. Pure. */
function autoCorrectAttribute(autoCorrect: boolean | undefined): 'on' | 'off' | undefined {
    if (autoCorrect === undefined) {
        return undefined;
    }

    return autoCorrect ? 'on' : 'off';
}

/**
 * The web design-system one-line text field.
 *
 * @componentKind render
 */
export const Input: FC<InputProps> = ({
    id,
    value,
    onChangeText,
    invalid = false,
    describedBy,
    placeholder,
    autoCapitalize,
    autoCorrect,
    disabled = false,
    inputMode,
    autoComplete,
    enterKeyHint,
    secret = false,
    onSubmit,
    maxLength,
    focusRequested = false,
    onFocusRequestHandled,
    onFocus,
    onBlur,
}) => {
    const node = useRef<HTMLInputElement>(null);
    useFocusRequest(focusRequested, () => node.current?.focus(), onFocusRequestHandled);

    return (
        <input
            onFocus={onFocus}
            onBlur={onBlur}
            ref={node}
            id={id}
            type={secret ? 'password' : 'text'}
            value={value}
            onChange={(event) => onChangeText(event.target.value)}
            onKeyDown={(event) => {
                if (event.key === 'Enter' && onSubmit !== undefined) {
                    onSubmit();
                }
            }}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            placeholder={placeholder}
            autoCapitalize={autoCapitalize}
            autoCorrect={autoCorrectAttribute(autoCorrect)}
            // A browser spellchecks independently of autocorrect; a value that is not a word wants neither.
            spellCheck={autoCorrect}
            disabled={disabled}
            inputMode={inputMode}
            autoComplete={autoComplete}
            enterKeyHint={enterKeyHint}
            maxLength={maxLength}
            className={`block w-full text-ink ${FIELD_CLASS}`}
        />
    );
};
