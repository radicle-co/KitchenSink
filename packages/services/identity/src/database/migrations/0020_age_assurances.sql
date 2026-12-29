-- 0020 — a cook's "I'm 16 or over" (ADR-0116; spec 016's age assurance table).
--
-- One row for each account, and the first record stays. No birth date and no age is kept.
--
-- ⛔ THE FLOOR IS A RANGE, NOT ONE NUMBER. The request takes 16 only, but a market's floor can be 14 or 15
-- (016-FR-008), so the column admits 13 to 16.
--
-- ⚠️ NO GRANT. `identity_service` receives its rights from the ALTER DEFAULT PRIVILEGES hook (ADR-0039).
--
-- Additive: a new table, nothing is altered, nothing is backfilled.

CREATE TABLE age_assurances (
    user_id         text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    basis           text NOT NULL
        CONSTRAINT age_assurances_basis_known
        CHECK (basis IN ('self_attested', 'payment_verified', 'operator_reviewed')),
    floor_met       integer NOT NULL
        CONSTRAINT age_assurances_floor_in_range CHECK (floor_met BETWEEN 13 AND 16),
    asserted_at     timestamptz NOT NULL DEFAULT now(),
    wording_version text
        CONSTRAINT age_assurances_wording_version_form CHECK (wording_version ~ '^[a-z][A-Za-z0-9]*\.v[0-9]+$'),
    locale          text
        CONSTRAINT age_assurances_locale_form CHECK (
            char_length(locale) BETWEEN 2 AND 35 AND locale ~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$'
        ),
    CONSTRAINT age_assurances_self_attested_evidence
        CHECK (basis <> 'self_attested' OR (wording_version IS NOT NULL AND locale IS NOT NULL))
);

COMMENT ON TABLE age_assurances IS
    'Personal data: deleted by eraseIdentityRow, kept on closure, not touched by the settings reset.';
