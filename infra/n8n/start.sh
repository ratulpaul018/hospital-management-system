#!/bin/sh
# First start only: creates the credentials and imports and publishes the workflows. Later edits in n8n are kept.
set -e
MARK=/home/node/.n8n/.hms-imported
if [ ! -f "$MARK" ]; then
  # n8n creates its database and encryption key on the first server start, and the import needs both.
  n8n start & PID=$!
  until wget -q -O /dev/null http://127.0.0.1:5678/healthz/readiness; do
    kill -0 "$PID" || exit 1
    sleep 2
  done
  sleep 3
  kill -TERM "$PID"; wait "$PID" || true
  node -e '
    const e = process.env, port = Number(e.HMS_SMTP_PORT || 587);
    const creds = [
      { id: "hmsHeaderAuth001", name: "HMS shared secret", type: "httpHeaderAuth", data: { name: "X-HMS-Secret", value: e.HMS_SECRET } },
      { id: "hmsSmtp000000001", name: "HMS email (SMTP)", type: "smtp", data: { user: e.HMS_SMTP_USER || "", password: e.HMS_SMTP_PASSWORD || "", host: e.HMS_SMTP_HOST || "localhost", port, secure: port === 465, disableStartTls: port === 1025 } },
      { id: "hmsSmsToken00001", name: "HMS SMS gateway", type: "httpHeaderAuth", data: { name: "Authorization", value: "Bearer " + (e.HMS_SMS_TOKEN || "NOT-CONFIGURED") } },
    ];
    require("fs").writeFileSync("/tmp/creds.json", JSON.stringify(creds), { mode: 0o600 });
    require("fs").mkdirSync("/tmp/wf", { recursive: true });
    for (const f of require("fs").readdirSync("/workflows").filter(f => f.endsWith(".json"))) {
      let s = require("fs").readFileSync("/workflows/" + f, "utf8");
      s = s.replaceAll("clinic-sender@example.invalid", e.HMS_SMTP_FROM || "clinic@example.invalid");
      s = s.replaceAll("https://sms-gateway.example.invalid/send", e.HMS_SMS_URL || "https://sms-gateway.example.invalid/send");
      require("fs").writeFileSync("/tmp/wf/" + f, s);
    }'
  n8n import:credentials --input=/tmp/creds.json
  rm -f /tmp/creds.json
  n8n import:workflow --separate --input=/tmp/wf
  for f in /tmp/wf/*.json; do
    n8n publish:workflow --id="$(node -p "require('$f').id")"
  done
  rm -rf /tmp/wf
  touch "$MARK"
fi
exec n8n start
