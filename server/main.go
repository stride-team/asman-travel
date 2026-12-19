package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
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
	token := os.Getenv("ADMIN_TOKEN")
	if token != "" && (len(token) < 32 || len(token) > 256 || strings.ContainsAny(token, " \t\r\n")) {
		return errors.New("ADMIN_TOKEN needs 32–256 non-whitespace bytes")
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
	a := newApp(appConfig{DB: db, Web: root, Preview: os.Getenv("PREVIEW_MODE") != "false", Token: token, ProxyCIDRs: proxies, Logger: logger, Clock: time.Now})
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
	logger.Info("Asman Travel ready", "listen", listener.Addr().String(), "database", db != nil, "admin", db != nil && token != "")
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
