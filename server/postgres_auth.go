package main

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

type staffStore interface {
	FindCredential(context.Context, string) (staffCredential, error)
	FindCredentialByID(context.Context, int64) (staffCredential, error)
	StartStaffSession(context.Context, staffCredential, staffSecret, *[32]byte) error
	AuthenticateStaff(context.Context, [32]byte, time.Time) (staffSession, error)
	EndStaffSession(context.Context, staffSession) error
	ChangeStaffPassword(context.Context, staffSession, string, staffSecret) error
	ListStaff(context.Context) ([]StaffUser, error)
	CreateStaff(context.Context, int64, string, string, string) (StaffUser, error)
	UpdateStaff(context.Context, int64, int64, staffUpdateInput, *string) (StaffUser, error)
}

const staffUserCols = "id,username,role,active,created_at,updated_at"
const joinedStaffUserCols = "u.id,u.username,u.role,u.active,u.created_at,u.updated_at"

func staffTargets(u *StaffUser) []any {
	return []any{&u.ID, &u.Username, &u.Role, &u.Active, &u.CreatedAt, &u.UpdatedAt}
}
func scanStaff(u *StaffUser, r rowScanner) error { return mapDBErr(r.Scan(staffTargets(u)...)) }
func scanCredential(c *staffCredential, r rowScanner) error {
	return mapDBErr(r.Scan(append(staffTargets(&c.StaffUser), &c.hash, &c.revision)...))
}
func (p *pgStore) FindCredential(ctx context.Context, username string) (c staffCredential, err error) {
	err = scanCredential(&c, p.pool.QueryRow(ctx, "SELECT "+staffUserCols+",password_hash,auth_revision FROM staff_users WHERE username=$1", username))
	return
}
func (p *pgStore) FindCredentialByID(ctx context.Context, id int64) (c staffCredential, err error) {
	err = scanCredential(&c, p.pool.QueryRow(ctx, "SELECT "+staffUserCols+",password_hash,auth_revision FROM staff_users WHERE id=$1", id))
	return
}
func insertStaffSession(ctx context.Context, tx pgx.Tx, userID, rev int64, s staffSecret) error {
	_, err := tx.Exec(ctx, "INSERT INTO staff_sessions(digest,user_id,auth_revision,csrf_token,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6)",
		s.digest[:], userID, rev, s.csrf, s.createdAt, s.expiresAt)
	return err
}
func (p *pgStore) StartStaffSession(ctx context.Context, c staffCredential, s staffSecret, previous *[32]byte) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	var revision int64
	// The row lock serializes issuance with password/role changes.
	err = tx.QueryRow(ctx, "SELECT auth_revision FROM staff_users WHERE id=$1 AND active FOR UPDATE", c.ID).Scan(&revision)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && revision != c.revision) {
		return errInvalidStaff
	}
	if err != nil {
		return err
	}
	if previous != nil {
		if _, err = tx.Exec(ctx, "DELETE FROM staff_sessions WHERE digest=$1", previous[:]); err != nil {
			return err
		}
	}
	// Keep expired rows bounded without an external cron requirement. A bounded
	// batch also keeps login work predictable for old installations.
	if _, err = tx.Exec(ctx, "DELETE FROM staff_sessions WHERE digest IN (SELECT digest FROM staff_sessions WHERE expires_at<=$1 ORDER BY expires_at LIMIT 100)", s.createdAt); err != nil {
		return err
	}
	// Per-user cap bounds revocation cost without limiting simultaneous operators.
	if _, err = tx.Exec(ctx, "DELETE FROM staff_sessions WHERE digest IN (SELECT digest FROM staff_sessions WHERE user_id=$1 ORDER BY created_at DESC, digest OFFSET 11)", c.ID); err != nil {
		return err
	}
	if err = insertStaffSession(ctx, tx, c.ID, c.revision, s); err != nil {
		return err
	}
	if err = writeAudit(withStaffActor(ctx, c.ID), tx, "staff", strconv.FormatInt(c.ID, 10), "login", map[string]any{}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (p *pgStore) AuthenticateStaff(ctx context.Context, digest [32]byte, now time.Time) (s staffSession, err error) {
	err = mapDBErr(p.pool.QueryRow(ctx, "SELECT "+joinedStaffUserCols+",s.csrf_token,s.auth_revision FROM staff_sessions s JOIN staff_users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires_at>$2 AND u.active AND u.auth_revision=s.auth_revision", digest[:], now).
		Scan(append(staffTargets(&s.User), &s.CSRFToken, &s.revision)...))
	s.digest = digest
	return
}

func (p *pgStore) EndStaffSession(ctx context.Context, s staffSession) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	tag, err := tx.Exec(ctx, "DELETE FROM staff_sessions WHERE digest=$1 AND user_id=$2", s.digest[:], s.User.ID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 1 {
		if err = writeAudit(withStaffActor(ctx, s.User.ID), tx, "staff", strconv.FormatInt(s.User.ID, 10), "logout", map[string]any{}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (p *pgStore) ChangeStaffPassword(ctx context.Context, s staffSession, hash string, secret staffSecret) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	var nextRevision int64
	err = tx.QueryRow(ctx, "UPDATE staff_users SET password_hash=$3,auth_revision=auth_revision+1,updated_at=now() WHERE id=$1 AND auth_revision=$2 AND active RETURNING auth_revision", s.User.ID, s.revision, hash).Scan(&nextRevision)
	if errors.Is(err, pgx.ErrNoRows) {
		return errInvalidStaff
	}
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "DELETE FROM staff_sessions WHERE user_id=$1", s.User.ID); err != nil {
		return err
	}
	if err = insertStaffSession(ctx, tx, s.User.ID, nextRevision, secret); err != nil {
		return err
	}
	if err = writeAudit(withStaffActor(ctx, s.User.ID), tx, "staff", strconv.FormatInt(s.User.ID, 10), "password_change", map[string]any{}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (p *pgStore) ListStaff(ctx context.Context) ([]StaffUser, error) {
	rs, err := p.pool.Query(ctx, "SELECT "+staffUserCols+" FROM staff_users ORDER BY username LIMIT 300")
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	result := make([]StaffUser, 0)
	for rs.Next() {
		var u StaffUser
		if err := scanStaff(&u, rs); err != nil {
			return nil, err
		}
		result = append(result, u)
	}
	return result, rs.Err()
}

const staffAdminLock int64 = 41297231502071050

func guardStaffAdmin(ctx context.Context, tx pgx.Tx, actor int64) error {
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", staffAdminLock); err != nil {
		return err
	}
	var permitted bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM staff_users WHERE id=$1 AND active AND role='admin')", actor).Scan(&permitted); err != nil {
		return err
	}
	if !permitted {
		return errInvalidStaff
	}
	return nil
}

func (p *pgStore) CreateStaff(ctx context.Context, actor int64, username, role, hash string) (u StaffUser, err error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return u, err
	}
	defer tx.Rollback(context.Background())
	if err = guardStaffAdmin(ctx, tx, actor); err != nil {
		return
	}
	if err = scanStaff(&u, tx.QueryRow(ctx, "INSERT INTO staff_users(username,role,password_hash) VALUES($1,$2,$3) RETURNING "+staffUserCols, username, role, hash)); err != nil {
		return
	}
	if err = writeAudit(withStaffActor(ctx, actor), tx, "staff", strconv.FormatInt(u.ID, 10), "create", map[string]any{"role": role}); err != nil {
		return
	}
	return u, tx.Commit(ctx)
}

func (p *pgStore) UpdateStaff(ctx context.Context, actor, target int64, in staffUpdateInput, hash *string) (u StaffUser, err error) {
	if actor == target {
		return u, errInvalidStaff
	}
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return u, err
	}
	defer tx.Rollback(context.Background())
	if err = guardStaffAdmin(ctx, tx, actor); err != nil {
		return
	}
	if err = scanStaff(&u, tx.QueryRow(ctx, `UPDATE staff_users SET
	role=COALESCE($2,role),active=COALESCE($3,active),password_hash=COALESCE($4,password_hash),
	auth_revision=auth_revision+1,updated_at=now() WHERE id=$1 RETURNING `+staffUserCols, target, in.Role, in.Active, hash)); err != nil {
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM staff_sessions WHERE user_id=$1", target); err != nil {
		return
	}
	if err = writeAudit(withStaffActor(ctx, actor), tx, "staff", strconv.FormatInt(target, 10), "update", map[string]any{"role": u.Role, "active": u.Active, "passwordChanged": hash != nil}); err != nil {
		return
	}
	return u, tx.Commit(ctx)
}

func (p *pgStore) BootstrapAdmin(ctx context.Context, username, hash string) (u StaffUser, err error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return u, err
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", staffAdminLock); err != nil {
		return
	}
	var exists bool
	if err = tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM staff_users)").Scan(&exists); err != nil {
		return
	}
	if exists {
		return u, errStaffBootstrapped
	}
	if err = scanStaff(&u, tx.QueryRow(ctx, "INSERT INTO staff_users(username,role,password_hash) VALUES($1,'admin',$2) RETURNING "+staffUserCols, username, hash)); err != nil {
		return
	}
	if err = writeAudit(withStaffActor(ctx, u.ID), tx, "staff", strconv.FormatInt(u.ID, 10), "create", map[string]any{"role": "admin", "bootstrap": true}); err != nil {
		return
	}
	return u, tx.Commit(ctx)
}
