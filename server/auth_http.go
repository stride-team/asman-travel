package main

import (
	"context"
	"crypto/subtle"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

const prodStaffCookie = "__Host-asman_session"
const localStaffCookie = "asman_dev_session"

type staffSessionKey struct{}

func (a *app) authRoutes() {
	a.api.HandleFunc("/admin/auth/login", method("POST", a.staffLogin))
	a.api.HandleFunc("/admin/auth/session", a.admin("identity", method("GET", a.staffSessionInfo)))
	a.api.HandleFunc("/admin/auth/logout", a.admin("identity", method("POST", a.staffLogout)))
	a.api.HandleFunc("/admin/auth/password", a.admin("identity", method("POST", a.staffPassword)))
	a.api.HandleFunc("/admin/users", a.admin("users", methods(map[string]http.HandlerFunc{"GET": a.staffList, "POST": a.staffCreate})))
	a.api.HandleFunc("/admin/users/{id}", a.admin("users", method("PATCH", a.staffUpdate)))
}

func bareHost(host string) string {
	if name, _, err := net.SplitHostPort(host); err == nil {
		return name
	}
	return strings.Trim(host, "[]")
}

func loopbackHost(host string) bool {
	name := bareHost(host)
	if strings.EqualFold(name, "localhost") {
		return true
	}
	ip, err := netip.ParseAddr(name)
	return err == nil && ip.Unmap().IsLoopback()
}

func (a *app) authProtocol(r *http.Request) (string, string, bool) {
	if r.TLS != nil {
		return "https", prodStaffCookie, true
	}
	ip, e := netip.ParseAddr(bareHost(r.RemoteAddr))
	if e == nil && len(r.Header.Values("X-Forwarded-Proto")) == 1 && r.Header.Get("X-Forwarded-Proto") == "https" {
		for _, n := range a.ProxyCIDRs {
			if n.Contains(ip.Unmap()) {
				return "https", prodStaffCookie, true
			}
		}
	}
	if a.Preview && a.InsecureLoopback && loopbackHost(r.Host) {
		return "http", localStaffCookie, true
	}
	return "", "", false
}

func checkStaffOrigin(w http.ResponseWriter, r *http.Request, scheme string) bool {
	origins := r.Header.Values("Origin")
	if len(origins) == 1 && strings.ToLower(r.Header.Get("Sec-Fetch-Site")) != "cross-site" {
		u, err := url.Parse(origins[0])
		if err == nil && u.Scheme == scheme && strings.EqualFold(u.Host, r.Host) && u.Path == "" && u.RawQuery == "" && u.Fragment == "" && u.User == nil {
			return true
		}
	}
	writeErr(w, 403, "forbidden_origin", "Разрешены запросы только со страницы Asman Travel.", nil)
	return false
}

func staffCookie(w http.ResponseWriter, name string, s *staffSecret) {
	cookie := http.Cookie{Name: name, Path: "/", HttpOnly: true, Secure: name == prodStaffCookie, SameSite: http.SameSiteStrictMode}
	if s == nil {
		cookie.Expires = time.Unix(0, 0).UTC()
		cookie.MaxAge = -1
	} else {
		cookie.Value = s.token
		cookie.Expires = s.expiresAt.UTC()
		cookie.MaxAge = int(staffSessionDuration / time.Second)
	}
	http.SetCookie(w, &cookie)
}

func staffUnauthorized(w http.ResponseWriter) {
	writeErr(w, 401, "authentication_required", "Войдите в панель управления.", nil)
}

func staffForbidden(w http.ResponseWriter) {
	writeErr(w, 403, "permission_denied", "Недостаточно прав для этого раздела.", nil)
}

func staffProtocolRequired(w http.ResponseWriter) {
	writeErr(w, 403, "https_required", "Для панели управления требуется HTTPS.", nil)
}

func staffSessionFromContext(r *http.Request) staffSession {
	s, _ := r.Context().Value(staffSessionKey{}).(staffSession)
	return s
}

func (a *app) admin(area string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// Only the isolated loopback integration harness can enable a bearer.
		// It is never valid for account management or staff sessions.
		if a.Token != "" && (area == "editorial" || area == "leads") && r.Header.Get("Authorization") != "" {
			token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			if !ok || subtle.ConstantTimeCompare([]byte(token), []byte(a.Token)) != 1 {
				if !limited(w, r, &a.auth, a) {
					staffUnauthorized(w)
				}
				return
			}
			if a.DB == nil {
				unavailable(w)
				return
			}
			if r.Method != "GET" && r.Method != "HEAD" && !checkOrigin(w, r) {
				return
			}
			next(w, r)
			return
		}
		p, ok := a.DB.(staffStore)
		if !ok {
			if a.Token != "" {
				staffUnauthorized(w)
			} else {
				unavailable(w)
			}
			return
		}
		scheme, name, ok := a.authProtocol(r)
		if !ok {
			staffProtocolRequired(w)
			return
		}
		cookie, err := r.Cookie(name)
		if err != nil {
			staffUnauthorized(w)
			return
		}
		digest, ok := sessionDigest(cookie.Value)
		if !ok {
			staffUnauthorized(w)
			return
		}
		session, err := p.AuthenticateStaff(r.Context(), digest, a.Clock())
		if errors.Is(err, errNotFound) {
			staffCookie(w, name, nil)
			staffUnauthorized(w)
			return
		}
		if err != nil {
			a.dbFailure(w, "staff_session", err)
			return
		}
		if !staffCan(session.User.Role, area) {
			staffForbidden(w)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			if !checkStaffOrigin(w, r, scheme) {
				return
			}
			csrf := r.Header.Get("X-CSRF-Token")
			if len(csrf) != 43 || subtle.ConstantTimeCompare([]byte(csrf), []byte(session.CSRFToken)) != 1 {
				writeErr(w, 403, "invalid_csrf", "Сессия изменилась. Обновите страницу.", nil)
				return
			}
		}
		ctx := withStaffActor(r.Context(), session.User.ID)
		next(w, r.WithContext(context.WithValue(ctx, staffSessionKey{}, session)))
	}
}

var (
	dummyHashOnce sync.Once
	dummyHash     string
)

func (a *app) takePasswordSlot(w http.ResponseWriter) bool {
	select {
	case a.passwordSlots <- struct{}{}:
		return true
	default:
		w.Header().Set("Retry-After", "2")
		writeErr(w, 429, "rate_limited", "Попробуйте через несколько секунд.", nil)
		return false
	}
}
func (a *app) releasePasswordSlot() { <-a.passwordSlots }

func (a *app) staffLogin(w http.ResponseWriter, r *http.Request) {
	p, ok := a.DB.(staffStore)
	if !ok {
		unavailable(w)
		return
	}
	scheme, cookieName, ok := a.authProtocol(r)
	if !ok {
		staffProtocolRequired(w)
		return
	}
	if !checkStaffOrigin(w, r, scheme) || limited(w, r, &a.auth, a) {
		return
	}
	var in struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &in, 4096) {
		return
	}
	username := normalizedStaffUsername(in.Username)
	if !staffUsernamePattern.MatchString(username) || !staffPasswordValid(in.Password) {
		staffUnauthorized(w)
		return
	}
	if allowed, wait := allowRate(&a.accounts, username, a.Clock()); !allowed {
		w.Header().Set("Retry-After", strconv.Itoa(int((wait+time.Second-1)/time.Second)))
		writeErr(w, 429, "rate_limited", "Слишком много попыток. Попробуйте позже.", nil)
		return
	}
	if !a.takePasswordSlot(w) {
		return
	}
	defer a.releasePasswordSlot()

	c, err := p.FindCredential(r.Context(), username)
	if err != nil && !errors.Is(err, errNotFound) {
		a.dbFailure(w, "staff_login", err)
		return
	}
	active := err == nil && c.Active
	hash := c.hash
	if !active {
		dummyHashOnce.Do(func() { dummyHash, _ = hashStaffPassword("unused sentinel for Asman operator lookup") })
		hash = dummyHash
	}
	correct := bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) == nil
	if !correct || !active {
		staffUnauthorized(w)
		return
	}

	secret, err := newStaffSecret(a.Clock())
	if err != nil {
		a.dbFailure(w, "staff_token", err)
		return
	}
	var previous *[32]byte
	if cookie, err := r.Cookie(cookieName); err == nil {
		if digest, ok := sessionDigest(cookie.Value); ok {
			previous = &digest
		}
	}
	if err = p.StartStaffSession(r.Context(), c, secret, previous); errors.Is(err, errInvalidStaff) {
		staffUnauthorized(w)
		return
	} else if err != nil {
		a.dbFailure(w, "staff_session_create", err)
		return
	}
	staffCookie(w, cookieName, &secret)
	writeJSON(w, 200, staffSession{User: c.StaffUser, CSRFToken: secret.csrf})
}

func (a *app) staffSessionInfo(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, staffSessionFromContext(r))
}

func (a *app) staffLogout(w http.ResponseWriter, r *http.Request) {
	p := a.DB.(staffStore)
	s := staffSessionFromContext(r)
	if err := p.EndStaffSession(r.Context(), s); err != nil {
		a.dbFailure(w, "staff_logout", err)
		return
	}
	_, name, _ := a.authProtocol(r)
	staffCookie(w, name, nil)
	w.WriteHeader(204)
}

func staffPasswordFieldError(w http.ResponseWriter, key string) {
	writeErr(w, 422, "invalid_fields", "Проверьте пароль.", map[string]string{key: "Используйте не менее 12 знаков; максимум 72 байта."})
}

func (a *app) staffPassword(w http.ResponseWriter, r *http.Request) {
	s := staffSessionFromContext(r)
	if limited(w, r, &a.auth, a) {
		return
	}
	var in struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if !decodeJSON(w, r, &in, 4096) {
		return
	}
	if !staffPasswordValid(in.NewPassword) || in.NewPassword == in.CurrentPassword {
		staffPasswordFieldError(w, "newPassword")
		return
	}
	if !staffPasswordValid(in.CurrentPassword) {
		writeErr(w, 422, "invalid_current_password", "Текущий пароль не принят.", nil)
		return
	}
	if !a.takePasswordSlot(w) {
		return
	}
	defer a.releasePasswordSlot()
	p := a.DB.(staffStore)
	c, err := p.FindCredentialByID(r.Context(), s.User.ID)
	if errors.Is(err, errNotFound) || (err == nil && (!c.Active || c.revision != s.revision)) {
		staffUnauthorized(w)
		return
	}
	if err != nil {
		a.dbFailure(w, "staff_lookup", err)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(c.hash), []byte(in.CurrentPassword)) != nil {
		writeErr(w, 422, "invalid_current_password", "Текущий пароль не принят.", nil)
		return
	}
	hash, err := hashStaffPassword(in.NewPassword)
	if err != nil {
		a.dbFailure(w, "staff_password_hash", err)
		return
	}
	secret, err := newStaffSecret(a.Clock())
	if err != nil {
		a.dbFailure(w, "staff_token", err)
		return
	}
	if err = p.ChangeStaffPassword(r.Context(), s, hash, secret); err != nil {
		a.staffWriteError(w, err)
		return
	}
	fresh, err := p.AuthenticateStaff(r.Context(), secret.digest, a.Clock())
	if err != nil {
		a.staffWriteError(w, err)
		return
	}
	_, name, _ := a.authProtocol(r)
	staffCookie(w, name, &secret)
	writeJSON(w, 200, fresh)
}

func (a *app) staffWriteError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, errInvalidStaff):
		staffForbidden(w)
	case errors.Is(err, errNotFound):
		writeErr(w, 404, "not_found", "Сотрудник не найден.", nil)
	case errors.Is(err, errConflict):
		writeErr(w, 409, "already_exists", "Это имя сотрудника уже занято.", nil)
	default:
		a.dbFailure(w, "staff_update", err)
	}
}

func (a *app) staffList(w http.ResponseWriter, r *http.Request) {
	p := a.DB.(staffStore)
	users, err := p.ListStaff(r.Context())
	if err != nil {
		a.dbFailure(w, "staff_list", err)
		return
	}
	writeJSON(w, 200, map[string]any{"users": users})
}

func (a *app) staffCreate(w http.ResponseWriter, r *http.Request) {
	var in staffCreateInput
	if !decodeJSON(w, r, &in, 4096) {
		return
	}
	username := normalizedStaffUsername(in.Username)
	fields := make(map[string]string)
	if !staffUsernamePattern.MatchString(username) {
		fields["username"] = "Используйте 3–40 букв a–z, цифр и символов ._-."
	}
	if !staffRoleOK(in.Role) {
		fields["role"] = "Выберите роль сотрудника."
	}
	if !staffPasswordValid(in.Password) {
		fields["password"] = "Используйте от 12 знаков, до 72 байт."
	}
	if len(fields) != 0 {
		writeErr(w, 422, "invalid_fields", "Проверьте данные сотрудника.", fields)
		return
	}
	if !a.takePasswordSlot(w) {
		return
	}
	defer a.releasePasswordSlot()
	hash, err := hashStaffPassword(in.Password)
	if err != nil {
		a.dbFailure(w, "staff_password_hash", err)
		return
	}
	p := a.DB.(staffStore)
	user, err := p.CreateStaff(r.Context(), staffSessionFromContext(r).User.ID, username, in.Role, hash)
	if err != nil {
		a.staffWriteError(w, err)
		return
	}
	writeJSON(w, 201, map[string]any{"user": user})
}

func (a *app) staffUpdate(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, 404, "not_found", "Сотрудник не найден.", nil)
		return
	}
	actor := staffSessionFromContext(r).User.ID
	if actor == id {
		writeErr(w, 403, "cannot_edit_self", "Нельзя менять свою роль или отключать собственный аккаунт.", nil)
		return
	}
	var in staffUpdateInput
	if !decodeJSON(w, r, &in, 4096) {
		return
	}
	if in.Role == nil && in.Active == nil && in.Password == nil {
		writeErr(w, 422, "invalid_fields", "Укажите, какие данные изменить.", nil)
		return
	}
	if in.Role != nil && !staffRoleOK(*in.Role) {
		writeErr(w, 422, "invalid_fields", "Выберите роль сотрудника.", map[string]string{"role": "Некорректная роль."})
		return
	}
	var hash *string
	if in.Password != nil {
		if !staffPasswordValid(*in.Password) {
			staffPasswordFieldError(w, "password")
			return
		}
		if !a.takePasswordSlot(w) {
			return
		}
		defer a.releasePasswordSlot()
		value, err := hashStaffPassword(*in.Password)
		if err != nil {
			a.dbFailure(w, "staff_password_hash", err)
			return
		}
		hash = &value
	}
	p := a.DB.(staffStore)
	user, err := p.UpdateStaff(r.Context(), actor, id, in, hash)
	if err != nil {
		a.staffWriteError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"user": user})
}
