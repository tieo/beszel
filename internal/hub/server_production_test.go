//go:build testing && !development

package hub_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestServicesPageRevision(t *testing.T) {
	hub, handler := firstUserTestMux(t)
	defer hub.Cleanup()
	get := func(path string) *httptest.ResponseRecorder {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		return response
	}

	page := get("/system/example?tab=services")
	require.Equal(t, http.StatusOK, page.Code)
	require.Equal(t, "no-cache", page.Header().Get("Cache-Control"))
	records := get("/api/collections/systemd_services/records?fields=id")
	revision := records.Header().Get("X-Beszel-UI")
	require.Regexp(t, "^[a-f0-9]{24}$", revision)
	// Go-only test builds embed an empty placeholder for the Vite output.
	if page.Body.Len() > 0 {
		require.Contains(t, page.Body.String(), `"UI_REVISION":"`+revision+`"`)
	}
}
