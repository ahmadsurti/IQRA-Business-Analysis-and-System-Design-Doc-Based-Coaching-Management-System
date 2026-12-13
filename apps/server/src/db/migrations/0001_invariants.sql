-- Database-level invariants. The application also checks these, but the database is the last line of defence.
-- Drizzle runs each statement separately, so every trigger is its own statement.

-- Seed rows -----------------------------------------------------------------
INSERT INTO counters (name, value) VALUES ('admission', 0), ('receipt', 0);
--> statement-breakpoint
INSERT INTO institute (id, name) VALUES (1, 'IQRA');
--> statement-breakpoint

-- Payments are append-only. The only permitted change is the one-way void. ----
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments
BEGIN
  SELECT RAISE(ABORT, 'payments are append-only: void instead of delete');
END;
--> statement-breakpoint
CREATE TRIGGER payments_immutable BEFORE UPDATE ON payments
WHEN OLD.id IS NOT NEW.id
  OR OLD.receipt_no IS NOT NEW.receipt_no
  OR OLD.student_id IS NOT NEW.student_id
  OR OLD.amount IS NOT NEW.amount
  OR OLD.paid_on IS NOT NEW.paid_on
  OR OLD.mode IS NOT NEW.mode
  OR OLD.reference IS NOT NEW.reference
  OR OLD.note IS NOT NEW.note
  OR OLD.allocation IS NOT NEW.allocation
  OR OLD.created_by IS NOT NEW.created_by
  OR OLD.created_at IS NOT NEW.created_at
  OR OLD.voided_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'payments are immutable: void instead of edit');
END;
--> statement-breakpoint

-- Fee charges: same rule. ----------------------------------------------------
CREATE TRIGGER fee_charges_no_delete BEFORE DELETE ON fee_charges
BEGIN
  SELECT RAISE(ABORT, 'fee charges are append-only: void instead of delete');
END;
--> statement-breakpoint
CREATE TRIGGER fee_charges_immutable BEFORE UPDATE ON fee_charges
WHEN OLD.id IS NOT NEW.id
  OR OLD.student_id IS NOT NEW.student_id
  OR OLD.academic_year_id IS NOT NEW.academic_year_id
  OR OLD.period IS NOT NEW.period
  OR OLD.label IS NOT NEW.label
  OR OLD.amount IS NOT NEW.amount
  OR OLD.due_on IS NOT NEW.due_on
  OR OLD.created_by IS NOT NEW.created_by
  OR OLD.created_at IS NOT NEW.created_at
  OR OLD.voided_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'fee charges are immutable: void instead of edit');
END;
--> statement-breakpoint

-- Audit log: append-only. -----------------------------------------------------
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit log is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit log is append-only');
END;
