package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strconv"
	"strings"
	"testing"
	"time"
)

const fixturePassword = "Test only staff fixture password 82"
const fixtureNewPassword = "Test only replacement phrase 92"

func staffRequest(t *testing.T, a *app, method, route, origin string, cookie *http.Cookie, csrf string, data any) *httptest.ResponseRecorder {
	t.Helper()
	var body io.Reader
	if data != nil {
		b, err := json.Marshal(data)
		if err != nil {
			t.Fatal(err)
		}
		body = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, "https://asman.example"+route, body)
	req.RemoteAddr = "127.0.0.1:53218"
	if data != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if csrf != "" {
		req.Header.Set("X-CSRF-Token", csrf)
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	a.ServeHTTP(w, req)
	return w
}

func verifiedStaffSession(t *testing.T, w *httptest.ResponseRecorder) (*http.Cookie, staffSession) {
	t.Helper()
	checkCode(t, w, 200)
	cookies := w.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatal("expected exactly one session cookie")
	}
	c := cookies[0]
	if !c.Secure || !c.HttpOnly || c.Path != "/" || c.Name != prodStaffCookie || c.SameSite != http.SameSiteStrictMode || c.Domain != "" {
		t.Fatal("production session cookie lacks its intended security attributes")
	}
	var s staffSession
	getJSON(t, w, &s)
	if s.User.ID <= 0 || len(s.CSRFToken) != 43 || strings.Contains(w.Body.String(), c.Value) {
		t.Fatal("invalid response or session secret exposed in JSON")
	}
	return c, s
}

func TestStaffTransportAndRolePolicy(t *testing.T) {
	a := newApp(appConfig{Web: webFixture(t), Preview: true, InsecureLoopback: true, ProxyCIDRs: []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")}})
	r := httptest.NewRequest("GET", "http://127.0.0.1:3110/admin/", nil)
	r.RemoteAddr = "127.0.0.1:52222"
	if scheme, cookie, ok := a.authProtocol(r); !ok || scheme != "http" || cookie != localStaffCookie {
		t.Fatal("explicit local preview should use only its development cookie")
	}
	r.Host = "remote.example"
	if _, _, ok := a.authProtocol(r); ok {
		t.Fatal("plaintext remote admin was permitted")
	}
	r.Header.Set("X-Forwarded-Proto", "https")
	if scheme, cookie, ok := a.authProtocol(r); !ok || scheme != "https" || cookie != prodStaffCookie {
		t.Fatal("HTTPS through expected proxy was not recognized")
	}
	r.RemoteAddr = "192.0.2.20:52222"
	if _, _, ok := a.authProtocol(r); ok {
		t.Fatal("an untrusted transport was considered a secure proxy")
	}
	for _, row := range []struct {
		role, area string
		allow      bool
	}{
		{"admin", "users", true}, {"manager", "identity", true}, {"editor", "identity", true},
		{"manager", "leads", true}, {"manager", "editorial", false}, {"manager", "users", false},
		{"editor", "editorial", true}, {"editor", "leads", false}, {"admin", "editorial", true},
		{"admin", "leads", true}, {"unknown", "identity", false}, {"admin", "unknown", false},
	} {
		if staffCan(row.role, row.area) != row.allow {
			t.Fatalf("unexpected policy for %s on %s", row.role, row.area)
		}
	}
}

func TestPostgresStaffAuth(t *testing.T) {
	p := testStore(t)
	ctx := context.Background()
	hash, err := hashStaffPassword(fixturePassword)
	if err != nil {
		t.Fatal(err)
	}
	boss, err := p.BootstrapAdmin(ctx, "test-admin", hash)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.BootstrapAdmin(ctx, "extra-admin", hash); !errors.Is(err, errStaffBootstrapped) {
		t.Fatal("second bootstrap was not blocked")
	}
	now := time.Now()
	a := newApp(appConfig{Web: webFixture(t), DB: p, Clock: func() time.Time { return now }})
	const origin = "https://asman.example"
	const prefix = "/api/v1/admin"
	login := func(user, password string, old *http.Cookie) *httptest.ResponseRecorder {
		return staffRequest(t, a, "POST", prefix+"/auth/login", origin, old, "", map[string]string{"username": user, "password": password})
	}
	call := func(method, path string, c *http.Cookie, csrf string, data any) *httptest.ResponseRecorder {
		return staffRequest(t, a, method, path, origin, c, csrf, data)
	}

	checkCode(t, call("GET", prefix+"/auth/session", nil, "", nil), 401)
	checkCode(t, staffRequest(t, a, "POST", prefix+"/auth/login", "", nil, "", map[string]string{"username": "test-admin", "password": fixturePassword}), 403)
	adminCookie, auth := verifiedStaffSession(t, login("TEST-Admin", fixturePassword, nil))
	if auth.User.ID != boss.ID || auth.User.Role != "admin" {
		t.Fatal("bootstrap account not recognized")
	}
	if w := call("GET", prefix+"/auth/session", adminCookie, "", nil); w.Code != 200 || !strings.Contains(w.Body.String(), auth.CSRFToken) {
		t.Fatal("session refresh did not preserve CSRF token")
	}
	editor := staffCreateInput{Username: "test-editor", Password: fixturePassword, Role: "editor"}
	manager := staffCreateInput{Username: "test-manager", Password: fixturePassword, Role: "manager"}
	checkCode(t, call("POST", prefix+"/users", adminCookie, "", editor), 403)
	checkCode(t, staffRequest(t, a, "POST", prefix+"/users", "https://other.example", adminCookie, auth.CSRFToken, editor), 403)
	for _, u := range []staffCreateInput{editor, manager} {
		checkCode(t, call("POST", prefix+"/users", adminCookie, auth.CSRFToken, u), 201)
	}
	editorCookie, editorSession := verifiedStaffSession(t, login(editor.Username, fixturePassword, nil))
	managerCookie, managerSession := verifiedStaffSession(t, login(manager.Username, fixturePassword, nil))
	checkCode(t, call("GET", prefix+"/tours", editorCookie, "", nil), 200)
	checkCode(t, call("GET", prefix+"/leads", editorCookie, "", nil), 403)
	checkCode(t, call("GET", prefix+"/users", editorCookie, "", nil), 403)
	checkCode(t, call("GET", prefix+"/leads", managerCookie, "", nil), 200)
	checkCode(t, call("GET", prefix+"/tours", managerCookie, "", nil), 403)
	checkCode(t, call("GET", prefix+"/settings", managerCookie, "", nil), 403)
	checkCode(t, call("GET", prefix+"/settings", adminCookie, "", nil), 200)

	checkCode(t, call("PATCH", prefix+"/users/"+strconv.FormatInt(boss.ID, 10), adminCookie, auth.CSRFToken, map[string]bool{"active": false}), 403)
	rotateEditorCookie, rotateEditorSession := verifiedStaffSession(t, login(editor.Username, fixturePassword, editorCookie))
	if rotateEditorCookie.Value == editorCookie.Value || rotateEditorSession.CSRFToken == editorSession.CSRFToken {
		t.Fatal("login failed to rotate staff session")
	}
	checkCode(t, call("GET", prefix+"/tours", editorCookie, "", nil), 401)
	checkCode(t, call("POST", prefix+"/auth/logout", rotateEditorCookie, "", nil), 403)
	checkCode(t, call("POST", prefix+"/auth/logout", rotateEditorCookie, rotateEditorSession.CSRFToken, nil), 204)
	checkCode(t, call("GET", prefix+"/tours", rotateEditorCookie, "", nil), 401)
	checkCode(t, call("PATCH", prefix+"/users/"+strconv.FormatInt(managerSession.User.ID, 10), adminCookie, auth.CSRFToken, map[string]bool{"active": false}), 200)
	checkCode(t, call("GET", prefix+"/leads", managerCookie, "", nil), 401)
	checkCode(t, login(manager.Username, fixturePassword, nil), 401)

	secondAdminCookie, _ := verifiedStaffSession(t, login("test-admin", fixturePassword, nil))
	changed, changedAuth := verifiedStaffSession(t, call("POST", prefix+"/auth/password", adminCookie, auth.CSRFToken, map[string]string{"currentPassword": fixturePassword, "newPassword": fixtureNewPassword}))
	checkCode(t, call("GET", prefix+"/auth/session", adminCookie, "", nil), 401)
	checkCode(t, call("GET", prefix+"/auth/session", secondAdminCookie, "", nil), 401)
	checkCode(t, login("test-admin", fixturePassword, nil), 401)
	if auth.CSRFToken == changedAuth.CSRFToken || changed.Value == adminCookie.Value {
		t.Fatal("password change did not rotate current session")
	}
	checkCode(t, call("GET", prefix+"/auth/session", changed, "", nil), 200)
	var staffAudits int
	if err := p.pool.QueryRow(ctx, "SELECT count(*) FROM audit_logs WHERE actor_user_id=$1 AND resource='staff' AND action IN ('login','password_change','update','create')", boss.ID).Scan(&staffAudits); err != nil || staffAudits < 6 {
		t.Fatalf("expected staff actions with attributed audit rows, got %d (%v)", staffAudits, err)
	}
	now = now.Add(staffSessionDuration + time.Minute)
	checkCode(t, call("GET", prefix+"/auth/session", changed, "", nil), 401)
}
