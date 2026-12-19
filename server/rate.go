package main

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"
)

type rateWindow struct {
	hits  int
	until time.Time
}
type limiter struct {
	mu      sync.Mutex
	entries map[string]rateWindow
	pruneAt time.Time
	perKey  int
	window  time.Duration
}

func allowRate(l *limiter, key string, now time.Time) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.entries == nil {
		l.entries = make(map[string]rateWindow)
	}
	if !now.Before(l.pruneAt) {
		for k, v := range l.entries {
			if !now.Before(v.until) {
				delete(l.entries, k)
			}
		}
		l.pruneAt = now.Add(time.Minute)
	}
	v, ok := l.entries[key]
	if !ok && len(l.entries) >= 12000 {
		return false, time.Minute
	}
	if !now.Before(v.until) {
		v = rateWindow{until: now.Add(l.window)}
	}
	if v.hits >= l.perKey {
		return false, v.until.Sub(now)
	}
	v.hits++
	l.entries[key] = v
	return true, 0
}

func clientAddress(r *http.Request, proxies []netip.Prefix) string {
	s, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		s = r.RemoteAddr
	}
	remote, err := netip.ParseAddr(s)
	if err != nil {
		return "unknown"
	}
	remote = remote.Unmap()
	trusted := func(addr netip.Addr) bool {
		for _, p := range proxies {
			if p.Contains(addr) {
				return true
			}
		}
		return false
	}
	if !trusted(remote) {
		return remote.String()
	}
	parts := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	if len(parts) > 12 {
		return remote.String()
	}
	for i := len(parts) - 1; i >= 0; i-- {
		addr, e := netip.ParseAddr(strings.TrimSpace(parts[i]))
		if e != nil {
			return remote.String()
		}
		addr = addr.Unmap()
		if !trusted(addr) {
			return addr.String()
		}
	}
	return remote.String()
}
