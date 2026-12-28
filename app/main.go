// Cymadune: web arayüzünü exe içine gömer ve kendi penceresinde açar.
package main

import (
	"embed"
	"flag"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sync/atomic"
	"time"
)

//go:embed web
var files embed.FS

func main() {
	addr := flag.String("addr", "127.0.0.1:47801", "yerel adres")
	noOpen := flag.Bool("no-open", false, "pencere açma, yalnızca sunucuyu çalıştır")
	flag.Parse()

	// Sabit kapı, ayarların (ses, ekolayzır) açılışlar arasında korunmasını sağlar.
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		if running(*addr) {
			openWindow("http://" + *addr)
			return
		}
		if listener, err = net.Listen("tcp", "127.0.0.1:0"); err != nil {
			log.Fatal(err)
		}
	}
	web, err := fs.Sub(files, "web")
	if err != nil {
		log.Fatal(err)
	}

	var windows atomic.Int32
	var seen atomic.Bool
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServerFS(web))
	mux.HandleFunc("/ping", func(w http.ResponseWriter, _ *http.Request) { io.WriteString(w, "cymadune") })
	// Açık her pencere bu bağlantıyı tutar; hepsi kapanınca program da kapanır.
	mux.HandleFunc("/alive", func(w http.ResponseWriter, r *http.Request) {
		windows.Add(1)
		defer windows.Add(-1)
		seen.Store(true)
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, ": bagli\n\n")
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		<-r.Context().Done()
	})

	if !*noOpen {
		go watch(&windows, &seen)
		openWindow("http://" + listener.Addr().String())
	}
	log.Fatal(http.Serve(listener, mux))
}

func watch(windows *atomic.Int32, seen *atomic.Bool) {
	started, lastOpen := time.Now(), time.Now()
	for range time.Tick(time.Second) {
		if windows.Load() > 0 {
			lastOpen = time.Now()
			continue
		}
		if seen.Load() && time.Since(lastOpen) > 5*time.Second || !seen.Load() && time.Since(started) > 2*time.Minute {
			os.Exit(0)
		}
	}
}

func running(addr string) bool {
	client := http.Client{Timeout: time.Second}
	res, err := client.Get("http://" + addr + "/ping")
	if err != nil {
		return false
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(res.Body, 32))
	return string(body) == "cymadune"
}

// openWindow, Edge veya Chrome'u adres çubuğu olmayan uygulama penceresiyle açar.
func openWindow(url string) {
	for _, root := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LocalAppData")} {
		for _, rel := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			path := filepath.Join(root, rel)
			if _, err := os.Stat(path); root != "" && err == nil {
				if exec.Command(path, "--app="+url, "--window-size=1440,900").Start() == nil {
					return
				}
			}
		}
	}
	// İkisi de yoksa varsayılan tarayıcı.
	_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}
