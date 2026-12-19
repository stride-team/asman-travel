package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"
)

func main() {
	healthcheck := flag.Bool("healthcheck", false, "test the local liveness endpoint and exit")
	flag.Parse()
	if flag.NArg() != 0 {
		if flag.NArg() == 2 && flag.Arg(0) == "bootstrap-admin" && !*healthcheck {
			if err := bootstrapAdmin(flag.Arg(1), os.Stdin); err != nil {
				slog.Error("could not initialize staff accounts", "error", err)
				os.Exit(1)
			}
			return
		}
		slog.Error("usage: asman [-healthcheck] | asman bootstrap-admin <username> < password-file")
		os.Exit(2)
	}
	port := envDefault("PORT", "3000")
	portNum, err := strconv.Atoi(port)
	if err != nil || portNum < 1 || portNum > 65535 {
		slog.Error("invalid PORT")
		os.Exit(1)
	}
	if *healthcheck {
		if err = checkHealth(port); err != nil {
			os.Exit(1)
		}
		return
	}
	if err = run(port); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}
func envDefault(key, defaultValue string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return defaultValue
}
func checkHealth(port string) error {
	client := http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("healthcheck returned HTTP %d", resp.StatusCode)
	}
	return nil
}
func run(port string) error {
	logger := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	var proxies []netip.Prefix
	for _, part := range strings.Split(os.Getenv("TRUSTED_PROXY_CIDRS"), ",") {
		if part = strings.TrimSpace(part); part != "" {
			p, err := netip.ParsePrefix(part)
			if err != nil {
				return errors.New("invalid TRUSTED_PROXY_CIDRS")
			}
			proxies = append(proxies, p)
		}
	}
	explicitPreview := os.Getenv("PREVIEW_MODE") == "true"
	insecureLoopback := os.Getenv("AUTH_INSECURE_LOOPBACK") == "true"
	if insecureLoopback && !explicitPreview {
		return errors.New("AUTH_INSECURE_LOOPBACK requires PREVIEW_MODE=true")
	}
	token := os.Getenv("ADMIN_TOKEN")
	if token != "" {
		bindIP, err := netip.ParseAddr(os.Getenv("BIND_ADDR"))
		if !explicitPreview || os.Getenv("AUTH_TEST_BEARER") != "true" || err != nil || !bindIP.Unmap().IsLoopback() {
			return errors.New("ADMIN_TOKEN is supported only by the isolated loopback test harness")
		}
		if len(token) < 32 || len(token) > 256 || strings.ContainsAny(token, " \t\r\n") {
			return errors.New("test ADMIN_TOKEN needs 32–256 non-whitespace bytes")
		}
	}
	root, err := os.OpenRoot(envDefault("WEB_ROOT", "web/dist"))
	if err != nil {
		return fmt.Errorf("open WEB_ROOT: %w", err)
	}
	defer root.Close()
	if f, err := root.Stat("index.html"); err != nil || f.IsDir() {
		return errors.New("WEB_ROOT must contain the built Astro index.html")
	}
	var db store
	if dsn := strings.TrimSpace(os.Getenv("DATABASE_URL")); dsn != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 18*time.Second)
		p, e := connect(ctx, dsn)
		cancel()
		if e != nil {
			// Connection strings and database error text are not public logs.
			logger.Error("database initialization failed", "class", dbErrorClass(e))
			return errors.New("cannot initialize PostgreSQL; verify configuration and migrations")
		}
		defer p.pool.Close()
		db = p
	}
	a := newApp(appConfig{DB: db, Web: root, Preview: os.Getenv("PREVIEW_MODE") != "false", InsecureLoopback: insecureLoopback, Token: token, ProxyCIDRs: proxies, Logger: logger, Clock: time.Now})
	addr := net.JoinHostPort(os.Getenv("BIND_ADDR"), port)
	server := &http.Server{
		Addr: addr, Handler: a, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 12 * time.Second,
		WriteTimeout: 14 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 1 << 16,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	logger.Info("Asman Travel ready", "listen", listener.Addr().String(), "database", db != nil, "staff", db != nil)
	serverErr := make(chan error, 1)
	go func() { serverErr <- server.Serve(listener) }()
	select {
	case err = <-serverErr:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
		exitCtx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		if err = server.Shutdown(exitCtx); err != nil {
			_ = server.Close()
			return err
		}
		return nil
	}
}

func bootstrapAdmin(rawUsername string, reader io.Reader) error {
	username := normalizedStaffUsername(rawUsername)
	if !staffUsernamePattern.MatchString(username) {
		return errors.New("username must have 3–40 ASCII letters, digits, periods, underscores, or hyphens")
	}
	line, err := io.ReadAll(io.LimitReader(reader, 513))
	if err != nil || len(line) > 512 {
		return errors.New("read exactly one password from standard input")
	}
	password := strings.TrimSuffix(strings.TrimSuffix(string(line), "\n"), "\r")
	if !staffPasswordValid(password) {
		return errors.New("password must contain at least 12 characters and at most 72 UTF-8 bytes")
	}
	hash, err := hashStaffPassword(password)
	if err != nil {
		return errors.New("could not protect staff password")
	}
	dsn := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if dsn == "" {
		return errors.New("DATABASE_URL is required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 18*time.Second)
	defer cancel()
	db, err := connect(ctx, dsn)
	if err != nil {
		return errors.New("cannot initialize PostgreSQL; verify configuration and migrations")
	}
	defer db.pool.Close()
	user, err := db.BootstrapAdmin(ctx, username, hash)
	if errors.Is(err, errStaffBootstrapped) {
		return err
	}
	if err != nil {
		return errors.New("could not save initial administrator")
	}
	slog.Info("initial staff account created", "username", user.Username)
	return nil
}
