package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const staffPasswordCost = 12
const staffSessionDuration = 8 * time.Hour

var staffUsernamePattern = regexp.MustCompile(`^[a-z0-9._-]{3,40}$`)
var errInvalidStaff = errors.New("staff session no longer valid")
var errStaffBootstrapped = errors.New("staff accounts already initialized")

type StaffUser struct {
	ID        int64     `json:"id"`
	Username  string    `json:"username"`
	Role      string    `json:"role"`
	Active    bool      `json:"active"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type staffCredential struct {
	StaffUser
	hash     string
	revision int64
}

type staffSession struct {
	User      StaffUser `json:"user"`
	CSRFToken string    `json:"csrfToken"`
	digest    [32]byte
	revision  int64
}

type staffSecret struct {
	token     string
	digest    [32]byte
	csrf      string
	createdAt time.Time
	expiresAt time.Time
}

type staffCreateInput struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Role     string `json:"role"`
}

type staffUpdateInput struct {
	Role     *string `json:"role"`
	Active   *bool   `json:"active"`
	Password *string `json:"password"`
}

type staffContextKey struct{}

func withStaffActor(ctx context.Context, id int64) context.Context {
	return context.WithValue(ctx, staffContextKey{}, id)
}

func staffActor(ctx context.Context) *int64 {
	if id, ok := ctx.Value(staffContextKey{}).(int64); ok && id > 0 {
		return &id
	}
	return nil
}

func staffRoleOK(role string) bool {
	return role == "admin" || role == "editor" || role == "manager"
}

func staffCan(role, area string) bool {
	switch area {
	case "identity":
		return staffRoleOK(role)
	case "users":
		return role == "admin"
	case "leads":
		return role == "admin" || role == "manager"
	case "editorial":
		return role == "admin" || role == "editor"
	default:
		return false
	}
}

func normalizedStaffUsername(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

func staffPasswordValid(s string) bool {
	if len(s) > 72 || !utf8.ValidString(s) || utf8.RuneCountInString(s) < 12 || strings.TrimSpace(s) == "" {
		return false
	}
	return strings.IndexFunc(s, unicode.IsControl) == -1
}

func newStaffSecret(now time.Time) (staffSecret, error) {
	token, err := randomStaffToken()
	if err != nil {
		return staffSecret{}, err
	}
	csrf, err := randomStaffToken()
	if err != nil {
		return staffSecret{}, err
	}
	return staffSecret{token: token, digest: sha256.Sum256([]byte(token)), csrf: csrf, createdAt: now, expiresAt: now.Add(staffSessionDuration)}, nil
}

func randomStaffToken() (string, error) {
	var bytes [32]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(bytes[:]), nil
}

func sessionDigest(token string) (out [32]byte, ok bool) {
	if len(token) != 43 {
		return out, false
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(token)
	if err != nil || len(raw) != 32 {
		return out, false
	}
	return sha256.Sum256([]byte(token)), true
}

func hashStaffPassword(s string) (string, error) {
	if !staffPasswordValid(s) {
		return "", errInvalidStaff
	}
	b, err := bcrypt.GenerateFromPassword([]byte(s), staffPasswordCost)
	return string(b), err
}
