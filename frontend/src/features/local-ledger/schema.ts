/**
 * Ridisegno v2 (D7): every category without a colour gets a fixed palette tint, cycling in the order shown, per kind.
 * A restored backup keeps its rows exactly as saved: categories without a colour there fall back to the name hash.
 */
export const fillCategoryColors = `
  UPDATE categories SET color = (
    SELECT CASE (ranked.position - 1) % 10 WHEN 0 THEN '#5B7CFA' WHEN 1 THEN '#9B7BFF' WHEN 2 THEN '#E46BB0' WHEN 3 THEN '#F2B33D' WHEN 4 THEN '#2BB3C0' WHEN 5 THEN '#56A8F5' WHEN 6 THEN '#C08CF0' WHEN 7 THEN '#C9A27A' WHEN 8 THEN '#8E9AAF' WHEN 9 THEN '#C7C35A' END
      FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY type ORDER BY archived, sort_order, name, id) AS position
              FROM categories WHERE color IS NULL) AS ranked
     WHERE ranked.id = categories.id
  ) WHERE color IS NULL;
`;

export const migrations = [
  `
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    currency TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'unclassified')),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    opened_on TEXT
  );
  CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
    UNIQUE (type, name)
  );
  CREATE TABLE movements (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    other_account_id TEXT REFERENCES accounts(id),
    category_id TEXT REFERENCES categories(id),
    payload TEXT NOT NULL,
    tag TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0
  );
  CREATE TRIGGER mark_movement_edit AFTER UPDATE OF payload, tag ON movements
  BEGIN
    UPDATE movements SET revision = OLD.revision + 1 WHERE id = OLD.id;
  END;
  CREATE TABLE movement_links (
    movement_id TEXT NOT NULL REFERENCES movements(id),
    link_id TEXT NOT NULL,
    PRIMARY KEY (movement_id, link_id)
  );
  CREATE TABLE import_batches (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE import_rows (
    batch_id TEXT NOT NULL REFERENCES import_batches(id),
    line INTEGER NOT NULL CHECK (line > 1),
    state TEXT NOT NULL CHECK (state IN ('recorded', 'review', 'invalid', 'undone')),
    fingerprint TEXT,
    source TEXT NOT NULL,
    movement_id TEXT UNIQUE REFERENCES movements(id) ON DELETE SET NULL,
    PRIMARY KEY (batch_id, line)
  );
  CREATE INDEX import_row_fingerprint ON import_rows (fingerprint) WHERE state = 'recorded';
  `,
  `
  CREATE TABLE reconciliations (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    date TEXT NOT NULL,
    declared_minor INTEGER NOT NULL,
    adjustment_minor INTEGER NOT NULL,
    movement_id TEXT UNIQUE REFERENCES movements(id)
  );
  CREATE TABLE restore_history (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    backup TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE budgets (
    id TEXT PRIMARY KEY,
    month TEXT NOT NULL,
    currency TEXT NOT NULL,
    category_id TEXT REFERENCES categories(id),
    limit_minor INTEGER NOT NULL CHECK (limit_minor > 0)
  );
  CREATE TABLE savings_goals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    target_minor INTEGER NOT NULL CHECK (target_minor > 0)
  );
  CREATE TABLE savings_allocations (
    goal_id TEXT NOT NULL REFERENCES savings_goals(id),
    movement_id TEXT PRIMARY KEY REFERENCES movements(id)
  );
  CREATE TABLE reference_rates (
    date TEXT PRIMARY KEY,
    usd_per_eur TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE people (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
  );
  CREATE TABLE reimbursement_shares (
    id TEXT PRIMARY KEY,
    expense_id TEXT NOT NULL REFERENCES movements(id),
    person_id TEXT NOT NULL REFERENCES people(id),
    minor_units INTEGER NOT NULL CHECK (minor_units > 0),
    UNIQUE (expense_id, person_id)
  );
  CREATE TABLE reimbursement_receipts (
    payment_id TEXT NOT NULL REFERENCES movements(id),
    share_id TEXT NOT NULL REFERENCES reimbursement_shares(id),
    minor_units INTEGER NOT NULL CHECK (minor_units > 0),
    PRIMARY KEY (payment_id, share_id)
  );
  CREATE INDEX reimbursement_receipts_share ON reimbursement_receipts (share_id);
  `,
  `
  CREATE TABLE payment_drafts (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL CHECK (source IN ('manual', 'wallet')),
    external_id TEXT NOT NULL,
    original TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'matched', 'discarded')),
    movement_id TEXT UNIQUE REFERENCES movements(id),
    UNIQUE (source, external_id),
    CHECK ((status IN ('confirmed', 'matched')) = (movement_id IS NOT NULL))
  );
  `,
  `
  ALTER TABLE people ADD COLUMN preferred_treatment TEXT NOT NULL DEFAULT 'shared'
    CHECK (preferred_treatment IN ('shared', 'personal'));
  ALTER TABLE reimbursement_shares ADD COLUMN treatment TEXT NOT NULL DEFAULT 'shared'
    CHECK (treatment IN ('shared', 'personal'));
  `,
  `
  CREATE TABLE merchant_rules (
    merchant_key TEXT PRIMARY KEY NOT NULL,
    label TEXT NOT NULL,
    category_id TEXT NOT NULL REFERENCES categories(id)
  );
  `,
  `
  CREATE TABLE recurrences (
    id TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
    frequency TEXT NOT NULL CHECK (frequency IN ('once', 'monthly')),
    starts_on TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    estimated INTEGER NOT NULL CHECK (estimated IN (0, 1))
  );
  CREATE TABLE occurrence_exceptions (
    recurrence_id TEXT NOT NULL REFERENCES recurrences(id),
    date TEXT NOT NULL,
    amount_minor INTEGER CHECK (amount_minor > 0),
    skipped INTEGER NOT NULL CHECK (skipped IN (0, 1)),
    movement_id TEXT UNIQUE REFERENCES movements(id),
    PRIMARY KEY (recurrence_id, date),
    CHECK (movement_id IS NULL OR skipped = 0)
  );
  `,
  `
  CREATE TABLE sync_checkpoint (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE recurrences ADD COLUMN subscription_months INTEGER
    CHECK (subscription_months IS NULL OR (subscription_months IN (1, 12) AND kind = 'expense' AND frequency = 'monthly'));
  ALTER TABLE recurrences ADD COLUMN ends_before TEXT
    CHECK (ends_before IS NULL OR subscription_months IS NOT NULL);
  `,
  `
  ALTER TABLE reference_rates RENAME TO legacy_reference_rates;
  CREATE TABLE reference_rates (
    date TEXT NOT NULL,
    currency TEXT NOT NULL,
    units_per_eur TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('ecb', 'frankfurter')),
    PRIMARY KEY (date, currency)
  );
  INSERT INTO reference_rates (date, currency, units_per_eur, source)
    SELECT date, 'USD', usd_per_eur, 'ecb' FROM legacy_reference_rates;
  DROP TABLE legacy_reference_rates;
  `,
  `
  CREATE TABLE personal_loans (
    account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id),
    person_id TEXT NOT NULL REFERENCES people(id)
  );
  `,
  `
  ALTER TABLE categories ADD COLUMN icon TEXT;
  ALTER TABLE categories ADD COLUMN color TEXT;
  `,
  `
  CREATE TABLE archive_generation (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value INTEGER NOT NULL
  );
  INSERT INTO archive_generation VALUES (1, 0);
  `,
  `
  ALTER TABLE recurrences ADD COLUMN recurrence_ends_before TEXT
    CHECK (recurrence_ends_before IS NULL OR (subscription_months IS NULL AND frequency = 'monthly'));
  `,
  `
  ALTER TABLE categories ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1));
  `,
  `
  CREATE TABLE preferences (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  ALTER TABLE people ADD COLUMN color TEXT
    CHECK (color IS NULL OR color GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]');
  `,
  `
  ALTER TABLE accounts ADD COLUMN kind TEXT;
  ALTER TABLE accounts ADD COLUMN include_in_total INTEGER NOT NULL DEFAULT 1 CHECK (include_in_total IN (0,1));
  ALTER TABLE accounts ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0,1));
  ALTER TABLE accounts ADD COLUMN sort_order INTEGER;
  ALTER TABLE accounts ADD COLUMN description TEXT;
  ALTER TABLE accounts ADD COLUMN icon TEXT;
  ALTER TABLE accounts ADD COLUMN color TEXT;
  `,
  `
  ALTER TABLE categories ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0);
  `,
  `
  ALTER TABLE reference_rates RENAME TO old_rates;
  CREATE TABLE reference_rates (
    date TEXT NOT NULL, currency TEXT NOT NULL, units_per_eur TEXT NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('ecb','frankfurter','manual')),
    account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
    CHECK ((source = 'manual') = (account_id IS NOT NULL))
  );
  CREATE UNIQUE INDEX daily_rates ON reference_rates(date,currency) WHERE account_id IS NULL;
  CREATE UNIQUE INDEX account_rate ON reference_rates(account_id) WHERE account_id IS NOT NULL;
  INSERT INTO reference_rates(date,currency,units_per_eur,source) SELECT date,currency,units_per_eur,source FROM old_rates;
  DROP TABLE old_rates;
  CREATE TABLE rate_refresh(day TEXT PRIMARY KEY);
  `,
  `
  ALTER TABLE budgets ADD COLUMN ends_month TEXT;
  UPDATE budgets SET ends_month = (
    SELECT MIN(next.month) FROM budgets next
     WHERE next.currency = budgets.currency AND next.category_id IS budgets.category_id AND next.month > budgets.month
  );
  `,
  `
  ALTER TABLE recurrences ADD COLUMN cadence TEXT
    CHECK (cadence IS NULL OR (cadence IN ('weekly', 'quarterly', 'yearly') AND frequency = 'monthly' AND subscription_months IS NULL));
  `,
  fillCategoryColors,
  `
  ALTER TABLE payment_drafts RENAME TO old_payment_drafts;
  CREATE TABLE payment_drafts (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL CHECK (source IN ('manual', 'wallet', 'receipt')),
    external_id TEXT NOT NULL,
    original TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'matched', 'discarded')),
    movement_id TEXT UNIQUE REFERENCES movements(id),
    UNIQUE (source, external_id),
    CHECK ((status IN ('confirmed', 'matched')) = (movement_id IS NOT NULL))
  );
  INSERT INTO payment_drafts (id, source, external_id, original, details, created_at, status, movement_id)
    SELECT id, source, external_id, original, details, created_at, status, movement_id FROM old_payment_drafts;
  DROP TABLE old_payment_drafts;

  -- Local attachment references are deliberately excluded from backupColumns and sync.
  CREATE TABLE local_receipt_photos (
    owner_type TEXT NOT NULL CHECK (owner_type IN ('draft', 'movement')),
    owner_id TEXT NOT NULL,
    photo TEXT NOT NULL,
    PRIMARY KEY (owner_type, owner_id)
  );
  `,
  // Investimenti (Area I): value written by hand, one number per account and day, and an expected maturity.
  `
  ALTER TABLE accounts ADD COLUMN matures_on TEXT;
  ALTER TABLE accounts ADD COLUMN maturity_minor INTEGER CHECK (maturity_minor IS NULL OR maturity_minor >= 0);
  CREATE TABLE account_valuations (
    account_id TEXT NOT NULL REFERENCES accounts(id),
    date TEXT NOT NULL,
    value_minor INTEGER NOT NULL CHECK (value_minor >= 0),
    PRIMARY KEY (account_id, date)
  );
  `,
  // P2-03 · Scenari della previsione: named what-ifs on one account (items and removed subscriptions as JSON in details).
  `
  CREATE TABLE forecast_scenarios (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    details TEXT NOT NULL
  );
  `,
  // P8-01 · Spazi condivisi: shared spaces, members with roles, account ownership and movement creator attribution.
  `
  CREATE TABLE spaces (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('personal', 'shared')),
    created_at TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
  );
  CREATE TABLE space_members (
    space_id TEXT NOT NULL REFERENCES spaces(id),
    member_id TEXT NOT NULL,
    label TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    status TEXT NOT NULL CHECK (status IN ('active', 'invited', 'revoked')),
    created_at TEXT NOT NULL,
    PRIMARY KEY (space_id, member_id)
  );
  ALTER TABLE accounts ADD COLUMN space_id TEXT REFERENCES spaces(id);
  ALTER TABLE movements ADD COLUMN created_by TEXT;
  `,
  // P8-04 · Investimenti: titoli/fondi con ISIN, quantità, ultimo prezzo e collegamento dividendi/cedole.
  `
  CREATE TABLE securities (
    id TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    isin TEXT NOT NULL,
    name TEXT NOT NULL,
    ticker TEXT,
    currency TEXT NOT NULL,
    quantity_micros INTEGER NOT NULL CHECK (quantity_micros >= 0),
    last_price_minor INTEGER CHECK (last_price_minor IS NULL OR last_price_minor >= 0),
    last_price_date TEXT,
    price_source TEXT CHECK (price_source IS NULL OR price_source IN ('manual', 'twelvedata', 'eodhd')),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
  );
  ALTER TABLE movements ADD COLUMN security_id TEXT REFERENCES securities(id);
  `,
  // P8-04 (correzioni) · Prezzi con sei decimali e righe del broker già importate (l'import non applica due volte la stessa riga).
  `
  ALTER TABLE securities ADD COLUMN last_price_micros INTEGER CHECK (last_price_micros IS NULL OR last_price_micros >= 0);
  ALTER TABLE securities ADD COLUMN price_origin TEXT CHECK (price_origin IS NULL OR price_origin IN ('broker'));
  CREATE TABLE broker_imports (
    fingerprint TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    security_id TEXT REFERENCES securities(id),
    movement_id TEXT
  );
  `,
  // P8-01 · Spazi condivisi reali: this device's membership of a space on the server (credential, member key and the
  // space sync checkpoint). Local only: never in backups, in the personal sync or in the shared copy. No foreign key, so
  // a restore that replaces the spaces table keeps the link.
  `
  CREATE TABLE space_links (
    space_id TEXT PRIMARY KEY NOT NULL,
    member_id TEXT NOT NULL,
    origin TEXT,
    token TEXT,
    member_key TEXT,
    state TEXT NOT NULL DEFAULT '{}'
  );
  `,
];
