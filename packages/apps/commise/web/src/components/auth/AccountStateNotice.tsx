import type { AuthBlockCopy } from '@commise/features-account';

interface AccountStateNoticeProps {
    message: AuthBlockCopy;
}

/**
 * Render block notice for a security-relevant account state (suspended / impersonation). The copy
 * comes from the shared, localized `authBlockMessages` of @commise/features-account so it matches mobile; this leaf owns only
 * the presentation — a real error-toned alert surface (bordered, tinted card) so the blocked state reads as
 * a genuine warning rather than unstyled body text.
 *
 * @componentKind render
 */
export function AccountStateNotice({ message }: AccountStateNoticeProps) {
    return (
        <div
            role="alert"
            aria-labelledby="account-state-title"
            className="flex flex-col gap-2 rounded-lg border border-danger/40 bg-danger/10 p-6"
        >
            <h2 id="account-state-title" className="text-section-title text-danger-text">
                {message.title}
            </h2>
            <p className="text-body-md text-ink">{message.body}</p>
        </div>
    );
}
