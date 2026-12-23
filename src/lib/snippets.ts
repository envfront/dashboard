// Receiver-side verification snippets shown on the webhooks page.
export const nodeVerifySnippet = `import { createHmac, timingSafeEqual } from 'node:crypto'

// Express/Fastify/etc.: use the RAW request body, not re-serialized JSON.
export function verifyEnvfront(header: string, rawBody: string, secret: string, toleranceSec = 300): boolean {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]))
  const t = Number(parts.t)
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false
  const expected = createHmac('sha256', secret).update(\`\${t}.\${rawBody}\`).digest('hex')
  const got = String(parts.v1 ?? '')
  return got.length === expected.length && timingSafeEqual(Buffer.from(got, 'hex'), Buffer.from(expected, 'hex'))
}

// app.post('/hooks/envfront', express.raw({ type: '*/*' }), (req, res) => {
//   if (!verifyEnvfront(req.header('X-Envfront-Signature') ?? '', req.body.toString(), process.env.ENVFRONT_WEBHOOK_SECRET!)) return res.sendStatus(401)
//   const evt = JSON.parse(req.body.toString())   // evt.event === 'release.published'
//   res.sendStatus(204)
// })`

export const goVerifySnippet = `import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"math"
	"strconv"
	"strings"
	"time"
)

func verifyEnvfront(header string, body []byte, secret string) bool {
	var t int64
	var v1 string
	for _, p := range strings.Split(header, ",") {
		k, v, _ := strings.Cut(strings.TrimSpace(p), "=")
		switch k {
		case "t":
			t, _ = strconv.ParseInt(v, 10, 64)
		case "v1":
			v1 = v
		}
	}
	if t == 0 || math.Abs(float64(time.Now().Unix()-t)) > 300 {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strconv.FormatInt(t, 10) + "."))
	mac.Write(body)
	want := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(want), []byte(v1))
}

// http.HandleFunc("/hooks/envfront", func(w http.ResponseWriter, r *http.Request) {
// 	body, _ := io.ReadAll(r.Body)
// 	if !verifyEnvfront(r.Header.Get("X-Envfront-Signature"), body, os.Getenv("ENVFRONT_WEBHOOK_SECRET")) {
// 		w.WriteHeader(401); return
// 	}
// 	w.WriteHeader(204)
// })`

export const pythonVerifySnippet = `import hashlib, hmac, time

def verify_envfront(raw_body: bytes, header: str, secret: str, tolerance: int = 300) -> bool:
    parts = dict(kv.split("=", 1) for kv in header.split(",") if "=" in kv)
    try:
        t = int(parts["t"])
    except (KeyError, ValueError):
        return False
    if abs(time.time() - t) > tolerance:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts.get("v1", ""))

# Flask: verify_envfront(request.get_data(), request.headers.get("X-Envfront-Signature", ""), os.environ["ENVFRONT_WEBHOOK_SECRET"])`

export function publicKeysSnippet(keys: string[]): string {
  return `publicKeys: [${keys.map((k) => `'${k}'`).join(', ')}]`
}
